// engine/publicErrors.js — what a user is told when something fails, and what the team is told.
//
// The rule: the full error always goes to the server log; the browser gets plain language. Users never see the
// names of the services behind CleverCut, billing instructions for them, or internal wording and identifiers.
//
//   providerError()  how engine/claude.js and engine/magnific.js describe a provider failure (kind, status, type…)
//   classify(err)    what kind of failure an error is, looking through wrapped errors (err.cause)
//   sendError()      every route's catch block: logs the whole error chain, answers with the user's copy
//   responseGuard()  safety net on res.json: any error text a route still sends raw is checked and replaced
//
// The text checks are shared with the browser (src/utils/brandSafeText.js), so both sides agree on what may show.

const {
  leakKind,
  looksInternal,
  GENERIC_ERROR,
  SERVICE_UNAVAILABLE,
} = require("../src/utils/brandSafeText.js");

const AREA_MESSAGES = {
  script: {
    unavailable: "Something went wrong on our side while writing your ad. This should not have happened. Our team has been told and is fixing it. Your work is saved, so please try again in a little while.",
    timeout: "Writing your ad is taking longer than it should. Please try again in a moment.",
    failed: "Something went wrong while writing your ad. Please try again in a moment, or contact support if it keeps happening.",
  },
  video: {
    unavailable: "Something went wrong on our side while making your video. This should not have happened. Our team has been told and is fixing it. Your script is saved, so please try again in a little while.",
    timeout: "Video rendering is taking longer than it should. Your script is saved. Please try again in a moment.",
    failed: "Something went wrong while rendering your video. Your script is saved. Please try again in a moment, or contact support if it keeps happening.",
  },
  general: {
    unavailable: SERVICE_UNAVAILABLE,
    timeout: "This is taking longer than it should. Please try again in a moment.",
    failed: GENERIC_ERROR,
  },
};

const OUTAGE_KINDS = new Set(["credits", "quota", "rate_limit", "overloaded", "auth", "config", "network"]);

/**
 * The kind of a provider failure, from its HTTP status, error type and message.
 * credits | quota | rate_limit | overloaded | auth | provider_error | malformed | client
 */
function classifyProviderFailure({ httpStatus, type, message } = {}) {
  const t = String(type || "").toLowerCase();
  const m = String(message || "");
  if (/credit balance|credit limit|insufficient (?:credit|funds|balance)|not enough (?:credit|balance|funds)|out of credits|no (?:more )?credits|credits? (?:exhausted|depleted|remaining|ran out|have run out)|run out of credits|payment required|billing|purchase credits|top.?up/i.test(m) || httpStatus === 402 || t === "billing_error") return "credits";
  if (/quota|usage limit|spend(?:ing)? limit|monthly limit|plan limit/i.test(m)) return "quota";
  if (httpStatus === 429 || t === "rate_limit_error" || /rate.?limit|too many requests/i.test(m)) return "rate_limit";
  if (httpStatus === 529 || t === "overloaded_error" || /overloaded/i.test(m)) return "overloaded";
  if (httpStatus === 401 || httpStatus === 403 || t === "authentication_error" || t === "permission_error" || /invalid (?:x-)?api.?key|unauthori[sz]ed/i.test(m)) return "auth";
  if (httpStatus >= 500) return "provider_error";
  if (httpStatus >= 400) return "client";
  return "provider_error";
}

/**
 * An Error describing a provider failure. `message` is for the log (it may name the vendor); users never see it.
 * fields: { provider: 'script'|'video', kind, httpStatus, type, providerMessage, requestId, operation, cause }
 */
function providerError(message, fields = {}) {
  const { cause, ...rest } = fields;
  const err = new Error(message, cause ? { cause } : undefined);
  err.name = "ProviderError";
  err.isProviderError = true;
  Object.assign(err, rest);
  return err;
}

/** Wrapped errors, outermost first (err, err.cause, err.cause.cause …). */
function chainOf(err) {
  const out = [];
  let cur = err;
  while (cur && out.length < 8 && !out.includes(cur)) {
    out.push(cur);
    cur = cur.cause;
  }
  return out;
}

/** What kind of failure `err` is: { kind, provider, source } — source is the error that decided it. */
function classify(err) {
  const chain = chainOf(err);
  const provided = chain.find((e) => e && e.isProviderError && e.kind);
  if (provided) return { kind: provided.kind, provider: provided.provider || null, source: provided };
  const config = chain.find((e) => e && e.configMissing);
  if (config) return { kind: "config", provider: /MAGNIFIC/i.test(config.configMissing) ? "video" : "script", source: config };
  for (const e of chain) {
    if (!e) continue;
    const text = `${e.name || ""} ${e.code || ""} ${e.message || ""} ${e.cause && e.cause.code ? e.cause.code : ""}`;
    if (/TimeoutError|aborted due to timeout|ETIMEDOUT|timed out/i.test(text)) return { kind: "timeout", provider: null, source: e };
    if (/fetch failed|ECONN\w+|ENOTFOUND|EAI_AGAIN|socket hang up|EHOSTUNREACH/i.test(text)) return { kind: "network", provider: null, source: e };
    if (/credit balance|insufficient credit|out of credits|payment required/i.test(text)) return { kind: "credits", provider: null, source: e };
    if (/rate.?limit|too many requests/i.test(text)) return { kind: "rate_limit", provider: null, source: e };
    if (/quota|usage limit/i.test(text)) return { kind: "quota", provider: null, source: e };
  }
  const status = Number(err && (err.status || err.statusCode));
  if (status >= 400 && status < 500) return { kind: "client", provider: null, source: err };
  return { kind: "internal", provider: null, source: err };
}

function areaFor(provider, area) {
  if (area && AREA_MESSAGES[area]) return area;
  if (provider && AREA_MESSAGES[provider]) return provider;
  return "general";
}

/**
 * The user's copy for `err`: { status, code, error }.
 * - provider outages (credits, quota, rate limit, overload, access, configuration, unreachable) → 503, "temporarily unavailable"
 * - timeouts → 504; unreadable provider answers and other provider failures → 502
 * - a 4xx error thrown for the user (validation, ownership, conflicts) keeps its words, if they are plain
 * - anything else → 500 with a generic message
 * defaultStatus: for routes whose errors are the user's own (signup, login, saving a profile…), the 4xx status an
 * error without one gets — its words are still shown only if they are plain.
 */
function publicMessage(err, { area, defaultStatus } = {}) {
  const { kind, provider } = classify(err);
  const copy = AREA_MESSAGES[areaFor(provider, area)];
  if (OUTAGE_KINDS.has(kind)) return { status: 503, code: "SERVICE_UNAVAILABLE", error: copy.unavailable };
  if (kind === "timeout") return { status: 504, code: "SERVICE_TIMEOUT", error: copy.timeout };
  if (kind === "malformed" || kind === "provider_error" || kind === "render_failed") return { status: 502, code: "SERVICE_ERROR", error: copy.failed };
  const status = Number(err && (err.status || err.statusCode)) || (defaultStatus >= 400 && defaultStatus < 500 ? defaultStatus : 0);
  if (status >= 400 && status < 500) {
    const message = err && typeof err.message === "string" ? err.message : "";
    if (message && !looksInternal(message)) {
      return { status, code: (err && typeof err.code === "string" && /^[A-Z][A-Z0-9_]+$/.test(err.code) && err.code) || undefined, error: message };
    }
    return { status, code: undefined, error: copy.failed };
  }
  return { status: 500, code: "SERVER_ERROR", error: copy.failed };
}

/** The whole error, for the server log: every wrapped error with its provider details, then the root stack. */
function describeForLog(err) {
  const chain = chainOf(err);
  const parts = chain.map((e, i) => {
    if (!e || typeof e !== "object") return `${i ? "caused by: " : ""}${String(e)}`;
    const extra = ["provider", "kind", "httpStatus", "type", "requestId", "operation", "code", "status", "configMissing"]
      .filter((k) => e[k] !== undefined && e[k] !== null && e[k] !== "")
      .map((k) => `${k}=${e[k]}`)
      .join(" ");
    return `${i ? "caused by: " : ""}${e.name || "Error"}: ${e.message}${extra ? ` [${extra}]` : ""}`;
  });
  const root = chain[chain.length - 1];
  const stack = root && root.stack ? `\n${String(root.stack).split("\n").slice(1, 8).join("\n")}` : "";
  return parts.join("\n  ") + stack;
}

/**
 * Answer a failed request: log the full error with the route and user, then send the user's copy.
 * opts: { area: 'script'|'video'|'general', defaultStatus, fallback: the user's copy for an unexpected failure,
 *         extra: fields to add to the JSON body }
 */
function sendError(res, err, opts = {}) {
  const req = res.req || {};
  const pub = publicMessage(err, opts);
  if (opts.fallback && pub.code === "SERVER_ERROR") pub.error = opts.fallback;
  const who = req.user && req.user.id ? ` user=${req.user.id}` : "";
  console.error(`[request-error] ${req.method || ""} ${req.originalUrl || ""}${who} -> ${pub.status} ${pub.code || ""}\n  ${describeForLog(err)}`);
  if (res.locals) res.locals.publicErrorChecked = true;
  if (res.headersSent) return res;
  return res.status(pub.status).json({ error: pub.error, ...(pub.code ? { code: pub.code } : {}), ...(opts.extra || {}) });
}

// Fields that carry error text to the browser. "message" only on error responses: on success it can be content.
const ALWAYS_CHECKED = ["error", "reason", "details", "detail"];

/**
 * Safety net: before any JSON response leaves, error text in it that names a service, gives billing instructions or
 * carries internal wording is replaced with plain language (the original is logged). Catches routes that still send
 * exception text directly, and any added later.
 */
function responseGuard() {
  return (req, res, next) => {
    const json = res.json.bind(res);
    res.json = (body) => {
      try {
        if (body && typeof body === "object" && !Array.isArray(body) && !(res.locals && res.locals.publicErrorChecked)) {
          const fields = res.statusCode >= 400 ? [...ALWAYS_CHECKED, "message"] : ALWAYS_CHECKED;
          let cleaned = null;
          for (const f of fields) {
            const v = body[f];
            if (typeof v !== "string" || !v) continue;
            const leak = leakKind(v);
            if (!leak) continue;
            cleaned = cleaned || { ...body };
            cleaned[f] = leak === "outage" ? SERVICE_UNAVAILABLE : GENERIC_ERROR;
            console.error(`[response-guard] ${req.method} ${req.originalUrl} ${res.statusCode}: "${f}" carried internal text; replaced for the user. Original: ${JSON.stringify(v).slice(0, 2000)}`);
          }
          if (cleaned) body = cleaned;
        }
      } catch (e) {
        console.error("[response-guard] check failed:", e && e.message);
      }
      return json(body);
    };
    next();
  };
}

module.exports = {
  AREA_MESSAGES,
  classifyProviderFailure,
  providerError,
  classify,
  publicMessage,
  describeForLog,
  sendError,
  responseGuard,
};
