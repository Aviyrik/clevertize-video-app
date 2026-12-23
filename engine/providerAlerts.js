// engine/providerAlerts.js — make provider problems loud, so the team hears before a user reports it.
//
// Every problem with an outside service (the script writer or the video renderer) is reported here by the client
// that called it (engine/claude.js, engine/magnific.js), whatever the caller then does with the error. Each report:
//   1. is logged in full, with an "[ALERT]" tag, the provider's own words, HTTP status, error type and request id;
//   2. updates the provider's health (GET /api/health shows "unavailable" and answers 503 while it lasts);
//   3. is kept for the admin page (Overview), with the users it happened to, until the service answers again;
//   4. emails the admins at once. PROVIDER_ALERT_REPEAT_THRESHOLD (default 1) makes problems that usually pass wait
//      for that many in PROVIDER_ALERT_WINDOW_MINUTES; credits, quota and access problems never wait. One email per
//      provider and kind per PROVIDER_ALERT_COOLDOWN_MINUTES, so an outage doesn't flood the inbox.
// The team's copy names the vendor and says what to do (e.g. top up credits). Users never see any of it.

const { currentUserEmail } = require("./requestContext");

const PROVIDERS = {
  script: { label: "Script and creative generation", vendor: "Anthropic (Claude API)", console: "https://console.anthropic.com/settings/billing" },
  video: { label: "Video rendering", vendor: "Magnific (Freepik) Flows API", console: "https://www.magnific.com" },
};

// Kinds that need a person: they won't clear on their own
const URGENT = new Set(["credits", "quota", "auth", "config"]);
// Kinds that make the service unavailable to users while they last
const OUTAGE = new Set(["credits", "quota", "auth", "config", "rate_limit", "overloaded"]);

const WHAT_TO_DO = {
  credits: "The account is out of credits. Top up or raise the balance in the provider's billing settings.",
  quota: "A usage or spend limit was reached. Raise the limit in the provider's console, or wait for it to reset.",
  auth: "The API key was refused. Check that the key in the server environment is valid and has access.",
  config: "The service isn't configured on the server (missing key or setting). Set it in the server environment.",
  rate_limit: "Requests are being rate-limited. If it persists, ask the provider for a higher limit or reduce load.",
  overloaded: "The provider reports it is overloaded. Usually passes; check the provider's status page if it persists.",
  timeout: "Requests are timing out. Check the provider's status page and our server's network.",
  network: "The provider can't be reached (network/DNS). Check the provider's status page and our server's network.",
  malformed: "The provider sent an answer we couldn't read. Check the raw response in the server log.",
  provider_error: "The provider returned a server error. Check the provider's status page.",
  render_failed: "Renders are failing at the provider. Check the run's raw status in the server log (bad input, content filter, provider fault).",
};

const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);
const settings = () => ({
  cooldownMs: num(process.env.PROVIDER_ALERT_COOLDOWN_MINUTES, 30) * 60 * 1000,
  windowMs: num(process.env.PROVIDER_ALERT_WINDOW_MINUTES, 10) * 60 * 1000,
  repeatThreshold: num(process.env.PROVIDER_ALERT_REPEAT_THRESHOLD, 1),
  healthMs: num(process.env.PROVIDER_HEALTH_WINDOW_MINUTES, 15) * 60 * 1000,
});

/**
 * Who gets alert emails: PROVIDER_ALERT_EMAIL_TO; else, in production only, the main admins (ADMIN_EMAILS), or the
 * feedback inbox when there are none. Admins added on the admin page get them too. "off" turns email alerts off. Development machines and test runs only log, unless the variable
 * is set.
 */
function alertRecipient() {
  const explicit = String(process.env.PROVIDER_ALERT_EMAIL_TO || "").trim();
  if (/^off$/i.test(explicit)) return "";
  if (explicit) return explicit;
  if (process.env.NODE_ENV !== "production") return "";
  return String(process.env.ADMIN_EMAILS || "").trim() || String(process.env.FEEDBACK_EMAIL_TO || "").trim() || "viki@clevertize.com";
}

/** Every address to write to: the list above, plus the admins added on the page (unless an address was set by hand). */
async function alertRecipients() {
  const list = alertRecipient().split(",");
  if (!String(process.env.PROVIDER_ALERT_EMAIL_TO || "").trim()) list.push(...(await db().listAddedAdmins().catch(() => [])).map((a) => a.email));
  return [...new Set(list.map((e) => String(e || "").trim().toLowerCase()).filter(Boolean))];
}
const db = () => require("./db");

let state = freshState();
function freshState() {
  return { recent: new Map(), lastEmailAt: new Map(), health: { script: null, video: null }, mayBeOpen: { script: true, video: true }, emails: [], saving: Promise.resolve() };
}

/**
 * Report a provider problem. Never throws. Returns { emailed: Promise|null } (the promise is for tests).
 * issue: { provider: 'script'|'video', kind, httpStatus, type, message, requestId, operation, raw }
 */
function reportProviderIssue(issue) {
  try {
    const provider = PROVIDERS[issue.provider] ? issue.provider : "script";
    const kind = issue.kind || "provider_error";
    const now = Date.now();
    const { cooldownMs, windowMs, repeatThreshold } = settings();
    const key = `${provider}:${kind}`;
    const times = (state.recent.get(key) || []).filter((t) => now - t < windowMs);
    times.push(now);
    state.recent.set(key, times);
    if (OUTAGE.has(kind)) state.health[provider] = { kind, at: now };

    const info = PROVIDERS[provider];
    const line = [
      `[ALERT] ${info.label} problem: ${kind}`,
      `provider=${info.vendor}`,
      issue.operation ? `operation=${issue.operation}` : "",
      issue.httpStatus ? `http=${issue.httpStatus}` : "",
      issue.type ? `type=${issue.type}` : "",
      issue.requestId ? `request_id=${issue.requestId}` : "",
      `count_last_${Math.round(windowMs / 60000)}min=${times.length}`,
      `message=${JSON.stringify(String(issue.message || "").slice(0, 2000))}`,
    ].filter(Boolean).join(" | ");
    (URGENT.has(kind) || OUTAGE.has(kind) ? console.error : console.warn)(line);
    if (issue.raw !== undefined) console.error(`[ALERT] ${info.label} raw response:`, typeof issue.raw === "string" ? issue.raw.slice(0, 4000) : JSON.stringify(issue.raw).slice(0, 4000));

    state.mayBeOpen[provider] = true;
    const email = currentUserEmail();
    inOrder("save a problem for the admin page", () => db().recordServiceAlert({ provider, kind, message: String(issue.message || ""), email }));

    const due = URGENT.has(kind) || times.length >= repeatThreshold;
    const last = state.lastEmailAt.get(key) || 0;
    if (!due || now - last < cooldownMs) return { emailed: null };
    if (!alertRecipient()) return { emailed: null };
    state.lastEmailAt.set(key, now);
    return { emailed: emailTeam({ provider, kind, count: times.length, windowMs, issue, user: email, at: now }) };
  } catch (err) {
    console.error("[ALERT] could not report a provider problem:", err && err.message);
    return { emailed: null };
  }
}

// Saved one after another, so a problem and its fix are never written the wrong way round. Never throws.
function inOrder(what, fn) {
  state.saving = state.saving.then(fn).catch((e) => console.error(`[ALERT] could not ${what}: ${e.message}`));
  return state.saving;
}

async function emailTeam({ provider, kind, count, windowMs, issue, user, at }) {
  const info = PROVIDERS[provider];
  const subject = `[CleverCut alert] ${info.label}: ${kind.replace(/_/g, " ")} (${info.vendor.split(" ")[0]})`;
  const rows = [
    ["When", new Date(at).toISOString()],
    ["Service", `${info.label} — ${info.vendor}`],
    ["Problem", kind],
    ["Happened to", user || "Not a signed-in user"],
    ["What to do", WHAT_TO_DO[kind] || WHAT_TO_DO.provider_error],
    ["Provider console", info.console],
    ["Operation", issue.operation || "—"],
    ["HTTP status", issue.httpStatus || "—"],
    ["Provider error type", issue.type || "—"],
    ["Provider request id", issue.requestId || "—"],
    [`Seen in the last ${Math.round(windowMs / 60000)} min`, String(count)],
    ["Provider's message", String(issue.message || "—")],
    ["What users see", "A message that something went wrong on our side and the team is fixing it — no vendor name or billing text."],
  ];
  const text = `${subject}\n\n${rows.map(([k, v]) => `${k}: ${v}`).join("\n")}\n\nFull details are in the server log (search for "[ALERT]").\nFurther alerts for this problem are paused for ${Math.round(settings().cooldownMs / 60000)} minutes.`;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const html = `<div style="font-family:system-ui,sans-serif;font-size:14px"><h2 style="margin:0 0 12px">${esc(subject)}</h2><table cellpadding="6" style="border-collapse:collapse">${rows
    .map(([k, v]) => `<tr><td style="color:#555;vertical-align:top;white-space:nowrap">${esc(k)}</td><td style="vertical-align:top">${esc(v)}</td></tr>`)
    .join("")}</table><p style="color:#555">Full details are in the server log (search for "[ALERT]"). Further alerts for this problem are paused for ${Math.round(settings().cooldownMs / 60000)} minutes.</p></div>`;
  try {
    const email = require("./email");
    let last = { success: false, error: "nobody to write to" };
    for (const to of await alertRecipients()) {
      const result = await email.sendEmail({ to, subject, text, html });
      state.emails.push({ to, subject, success: Boolean(result && result.success) });
      if (!result || !result.success) console.error(`[ALERT] alert email to ${to} failed: ${result && result.error}`);
      if (!last.success) last = result || last;
    }
    return last;
  } catch (err) {
    console.error("[ALERT] alert email to the team failed:", err && err.message);
    return { success: false, error: err && err.message };
  }
}

/** For GET /api/health: each provider is "ok", or "unavailable" while an outage-type problem is recent. */
function getProviderHealth() {
  const { healthMs } = settings();
  const now = Date.now();
  const out = {};
  for (const p of Object.keys(PROVIDERS)) {
    const h = state.health[p];
    out[p] = h && now - h.at < healthMs ? "unavailable" : "ok";
  }
  return out;
}

/**
 * The provider has answered normally again: clear its outage state. `working`: it did real work (wrote or started
 * something), so its open problems on the admin page are over. Looking up an old render's status doesn't prove that:
 * it still answers when the account is out of credits.
 */
function markProviderHealthy(provider, { working = false } = {}) {
  if (working && state.mayBeOpen[provider]) {
    state.mayBeOpen[provider] = false;
    inOrder("close a problem on the admin page", () => db().fixServiceAlerts({ provider, by: "Working again by itself" }));
  }
  if (state.health[provider]) state.health[provider] = null;
}

function resetForTests() {
  state = freshState();
}
function sentEmailsForTests() {
  return state.emails.slice();
}

module.exports = {
  PROVIDERS,
  WHAT_TO_DO,
  savedForTests: () => state.saving,
  alertRecipients,
  reportProviderIssue,
  getProviderHealth,
  markProviderHealthy,
  alertRecipient,
  URGENT,
  OUTAGE,
  resetForTests,
  sentEmailsForTests,
};
