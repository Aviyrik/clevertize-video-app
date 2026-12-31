// The admin page's API (/admin in the browser). Only for admins, with a verified email; to everyone else, signed in
// or not, these addresses don't exist. Main admins are listed in ADMIN_EMAILS. They can add other admins on the page,
// who can do everything except change who is an admin.
//
//   ADMIN_EMAILS         the main admins, comma-separated (none by default); they can't be removed on the page
//   VIDEO_COST_RUPEES    what one video costs you, for the estimate on the Overview (default 400)
const crypto = require("crypto");
const express = require("express");
const { PROVIDERS, WHAT_TO_DO } = require("./providerAlerts");
const db = require("./db");
const credits = require("./credits");
const settings = require("./settings");
const scriptLimit = require("./scriptLimit");
const { dailyLimit, totalDailyLimit, startOfDayIST } = require("./renderLimit");
const publicErrors = require("./publicErrors");
const emailService = require("./email");

const DAY_MS = 24 * 60 * 60 * 1000;
const STUCK_MS = 60 * 60 * 1000; // a render still going after an hour needs a look

const mainAdmins = () => String(process.env.ADMIN_EMAILS || "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
const emailOf = (user) => String((user && user.email) || "").trim().toLowerCase();
const isMainAdmin = (user) => Boolean(user && user.emailVerified && mainAdmins().includes(emailOf(user)));
/** added: the emails added on the page. Without any main admin nobody is one: emptying ADMIN_EMAILS shuts the page. */
const isAdmin = (user, added = []) => Boolean(user && user.emailVerified && mainAdmins().length && (isMainAdmin(user) || added.includes(emailOf(user))));
const addedEmails = async () => (await db.listAddedAdmins()).map((a) => a.email);
const hasAccess = async (user) => isMainAdmin(user) || isAdmin(user, await addedEmails());

function stateOf(run, now) {
  if (run.status === "FAILED") return "failed";
  if (run.hasVideo) return "ready";
  return now - Date.parse(run.createdAt) > STUCK_MS ? "stuck" : "making";
}

const bad = (message, status = 400) => Object.assign(new Error(message), { status, forAdmin: true });
const MAX_INVITES = 50; // people per send: this is for inviting people you know, not for mailing lists
const costPerVideo = () => (Number(settings.value("VIDEO_COST_RUPEES")) > 0 ? Number(settings.value("VIDEO_COST_RUPEES")) : 400);
const text = (v, max) => String(v == null ? "" : v).trim().slice(0, max);

async function runsWithState() {
  const now = Date.now();
  return (await db.adminVideoRuns()).map((r) => ({ ...r, state: stateOf(r, now) }));
}

async function accountsWithVideos() {
  const [accounts, runs, added] = await Promise.all([db.adminAccounts(), runsWithState(), addedEmails()]);
  const weekAgo = new Date(Date.now() - 7 * DAY_MS).toISOString();
  const byUser = new Map();
  for (const r of runs) {
    if (!byUser.has(r.userId)) byUser.set(r.userId, []);
    byUser.get(r.userId).push(r);
  }
  return {
    runs,
    accounts: accounts.map((a) => {
      const mine = byUser.get(a.id) || [];
      const failedThisWeek = mine.filter((r) => r.state === "failed" && r.createdAt >= weekAgo).length;
      const stuck = mine.filter((r) => r.state === "stuck").length;
      return {
        ...a, isAdmin: isAdmin(a, added), videos: mine.filter((r) => r.state === "ready").length, failed: mine.filter((r) => r.state === "failed").length,
        failedThisWeek, stuck, hasIssue: failedThisWeek > 0 || stuck > 0, lastVideoAt: mine.length ? mine[0].createdAt : null,
      };
    }),
  };
}

function createAdminRouter({ authRequired }) {
  const router = express.Router();
  router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    return authRequired(req, res, next);
  });
  router.use(async (req, res, next) => {
    try {
      if (await hasAccess(req.user)) return next();
      res.status(404).json({ error: "Not found.", code: "NOT_ADMIN" });
    } catch (e) {
      publicErrors.sendError(res, e, { area: "general" });
    }
  });

  const route = (fn) => async (req, res) => {
    try {
      res.json(await fn(req));
    } catch (e) {
      if (e.forAdmin) {
        res.locals.publicErrorChecked = true; // written here, for the admin
        return res.status(e.status).json({ error: e.message });
      }
      publicErrors.sendError(res, e, { area: "general" });
    }
  };
  // Every change goes into the log people can read on the page. If it can't be written the change has still happened,
  // so say so in the server log rather than telling the admin it failed.
  const did = async (req, action, target = "", detail = "") => {
    console.log(`[admin] ${req.user.email}: ${action} ${target} ${detail}`.trim());
    await db.addAdminLog({ by: req.user.email, action, target, detail }).catch((e) => console.error("[admin] action not logged:", e.message));
  };
  const needsSetup = async () => {
    if (!(await db.hasSoftLaunchTables())) throw bad("The database is not ready yet. See the Overview.", 409);
  };
  const accountOf = async (id) => {
    const a = (await db.adminAccounts()).find((x) => x.id === id);
    if (!a) throw bad("That account no longer exists.", 404);
    return a;
  };

  router.get("/overview", route(async (req) => {
    const { accounts, runs } = await accountsWithVideos();
    const today = startOfDayIST();
    const weekAgo = new Date(Date.now() - 7 * DAY_MS).toISOString();
    const count = (list, test) => list.filter(test).length;
    const cost = costPerVideo();
    const paid = (r) => r.state !== "failed";
    return {
      admin: { email: req.user.email, main: isMainAdmin(req.user) },
      accounts: { total: accounts.length, thisWeek: count(accounts, (a) => a.createdAt >= weekAgo), verified: count(accounts, (a) => a.emailVerified), signedIn: count(accounts, (a) => a.lastSignIn), blocked: count(accounts, (a) => a.blocked), withIssues: count(accounts, (a) => a.hasIssue) },
      videos: { today: count(runs, (r) => paid(r) && r.createdAt >= today), thisWeek: count(runs, (r) => paid(r) && r.createdAt >= weekAgo), total: count(runs, paid), failedThisWeek: count(runs, (r) => r.state === "failed" && r.createdAt >= weekAgo), making: count(runs, (r) => r.state === "making"), stuck: count(runs, (r) => r.state === "stuck") },
      cost: { perVideo: cost, thisWeek: cost * count(runs, (r) => paid(r) && r.createdAt >= weekAgo), total: cost * count(runs, paid) },
      creditsLeft: accounts.reduce((n, a) => n + Math.max(0, a.credits), 0),
      settings: { setupDone: await db.hasSoftLaunchTables(), creditsOn: credits.isEnabled(), paused: settings.isOn("VIDEOS_PAUSED"), dailyLimit: dailyLimit(), totalDailyLimit: totalDailyLimit(), freeCredits: credits.freeCredits() },
      days: Array.from({ length: 14 }, (_, i) => {
        const from = new Date(Date.parse(today) - (13 - i) * DAY_MS).toISOString();
        const to = new Date(Date.parse(from) + DAY_MS).toISOString();
        return { day: from, videos: count(runs, (r) => paid(r) && r.createdAt >= from && r.createdAt < to) };
      }),
    };
  }));

  router.post("/setup", route(async (req) => {
    await db.createCreditsTable();
    await did(req, "Prepared the database");
    return { ok: true };
  }));

  router.get("/accounts", route(async () => {
    const { accounts } = await accountsWithVideos();
    const uses = (await db.hasSoftLaunchTables()) ? await db.adminCodeUses() : [];
    return { accounts: accounts.map((a) => ({ ...a, codes: uses.filter((u) => u.userId === a.id).map(({ code, credits: worth, off, at }) => ({ code, credits: worth, off, at })) })) };
  }));

  // One code on one account, on or off. (Stopping a code, below, is about new people using it.)
  router.post("/accounts/:id/codes/:code", route(async (req) => {
    await needsSetup();
    const a = await accountOf(req.params.id);
    const code = credits.normalizeCode(req.params.code);
    const on = Boolean(req.body && req.body.on);
    const r = await db.setCodeOnAccount(a.id, code, on);
    if (r.problem) throw bad("That account hasn't used that code.", 404);
    if (r.changed) await did(req, on ? "Switched a code on" : "Switched a code off", a.email, `${code}, ${r.amount} ${r.amount === 1 ? "credit" : "credits"} ${on ? "given back" : "taken back"}`);
    return { ok: true, amount: r.amount };
  }));

  // Invite people. Everyone gets their own code for one use. "email" sends it from here; "link" only makes the code
  // and its link, for the admin to send on WhatsApp or anywhere else.
  router.post("/invites", route(async (req) => {
    await needsSetup();
    const b = req.body || {};
    const byEmail = b.channel === "email";
    const message = text(b.message, 1500);
    const people = (Array.isArray(b.people) ? b.people : []).map((p) => ({ name: text(p && p.name, 80), to: text(p && p.to, 160) }));
    if (!people.length || people.length > MAX_INVITES) throw bad(`Invite from 1 to ${MAX_INVITES} people at a time.`);
    if (byEmail) {
      const wrong = people.filter((p) => !emailService.isValidEmail(p.to));
      if (wrong.length) throw bad(`Check ${wrong.length === 1 ? "this address" : "these addresses"}: ${wrong.map((p) => p.to || "(empty)").join(", ")}`);
      const all = people.map((p) => p.to.toLowerCase());
      if (new Set(all).size !== all.length) throw bad("The same address is in the list twice.");
      if (!message) throw bad("Write a short message first.");
    }
    const base = emailService.getAppBaseUrl(req);
    const invites = [];
    for (const p of people) {
      let code;
      try {
        [code] = await credits.createCodes({ expires: text(b.expires, 10), note: "Invite", sentTo: p.to || p.name });
      } catch (e) {
        throw e.badInput ? bad(e.message) : e;
      }
      const link = `${base}/?invite=${encodeURIComponent(code)}`;
      const invite = { ...p, code, link, sent: false };
      if (byEmail) {
        const r = await emailService.sendInviteEmail({ to: p.to, name: p.name, message: message.replace(/\{name\}/g, p.name || "there"), link, code, credits: credits.INVITE_CREDITS, replyTo: req.user.email });
        invite.sent = r.success;
        if (!r.success) console.error(`[admin] invite email not sent (${code}): ${r.error}`);
      }
      invites.push(invite);
    }
    const sent = invites.filter((i) => i.sent).length;
    await did(req, byEmail ? `Emailed ${sent} of ${invites.length} invites` : `Made ${invites.length === 1 ? "an invite" : `${invites.length} invites`} to share`, invites.length === 1 ? invites[0].to || invites[0].name : "", `${credits.INVITE_CREDITS} videos each`);
    return { invites };
  }));

  router.post("/accounts/:id/block", route(async (req) => {
    await needsSetup();
    const a = await accountOf(req.params.id);
    if (mainAdmins().includes(a.email.toLowerCase()) || (await addedEmails()).includes(a.email.toLowerCase())) throw bad("An admin account can't be blocked. Remove their admin access first.");
    const reason = text(req.body && req.body.reason, 300);
    await db.blockAccount(a.id, { reason, by: req.user.email });
    await did(req, "Blocked", a.email, reason);
    return { ok: true };
  }));
  router.post("/accounts/:id/unblock", route(async (req) => {
    await needsSetup();
    const a = await accountOf(req.params.id);
    await db.unblockAccount(a.id);
    await did(req, "Unblocked", a.email);
    return { ok: true };
  }));
  router.post("/accounts/:id/credits", route(async (req) => {
    await needsSetup();
    const a = await accountOf(req.params.id);
    const amount = Number(req.body && req.body.amount);
    if (!Number.isInteger(amount) || amount < 1 || amount > 1000) throw bad("Credits must be a whole number from 1 to 1000.");
    await db.addCredits({ userId: a.id, kind: "grant", amount, ref: crypto.randomUUID(), note: text(req.body.note, 200) });
    await did(req, `Gave ${amount} ${amount === 1 ? "credit" : "credits"}`, a.email, text(req.body.note, 200));
    return { ok: true, credits: await db.getCreditBalance(a.id) };
  }));

  router.get("/videos", route(async () => {
    const [runs, accounts] = await Promise.all([runsWithState(), db.adminAccounts()]);
    const emails = new Map(accounts.map((a) => [a.id, a.email]));
    return { videos: runs.slice(0, 500).map((r) => ({ runId: r.runId, email: emails.get(r.userId) || "", state: r.state, createdAt: r.createdAt })) };
  }));

  router.get("/codes", route(async () => {
    if (!(await db.hasSoftLaunchTables())) return { codes: [], setupNeeded: true };
    const [codes, uses, accounts] = await Promise.all([db.listPromoCodes(), db.adminCodeUses(), db.adminAccounts()]);
    const emails = new Map(accounts.map((a) => [a.id, a.email]));
    return { codes: codes.map((c) => ({ ...c, usedBy: uses.filter((u) => u.code === c.code).map((u) => ({ email: emails.get(u.userId) || "", at: u.at })) })).reverse() };
  }));
  router.post("/codes", route(async (req) => {
    await needsSetup();
    const b = req.body || {};
    let made;
    try {
      made = await credits.createCodes({ howMany: b.howMany, expires: text(b.expires, 10), note: text(b.note, 200), wanted: text(b.code, 60) });
    } catch (e) {
      throw e.badInput ? bad(e.message) : e;
    }
    await did(req, `Made ${made.length} ${made.length === 1 ? "code" : "codes"}`, made.length === 1 ? made[0] : "", `${credits.INVITE_CREDITS} videos each, for one person${b.note ? `. ${text(b.note, 200)}` : ""}`);
    return { codes: made };
  }));
  router.post("/codes/:code/active", route(async (req) => {
    await needsSetup();
    const active = Boolean(req.body && req.body.active);
    if (!(await db.setPromoCodeActive(credits.normalizeCode(req.params.code), active))) throw bad("That code no longer exists.", 404);
    await did(req, active ? "Activated a code" : "Stopped a code", credits.normalizeCode(req.params.code));
    return { ok: true };
  }));

  // Who is an admin. Everyone here can see the list; only a main admin can change it.
  router.get("/admins", route(async (req) => {
    const accounts = new Map((await db.adminAccounts()).map((a) => [a.email.toLowerCase(), a]));
    const ready = (email) => (!accounts.has(email) ? "no_account" : accounts.get(email).emailVerified ? "ready" : "unverified");
    const main = mainAdmins();
    return {
      canChange: isMainAdmin(req.user), setupNeeded: !(await db.hasSoftLaunchTables()),
      admins: [...main.map((email) => ({ email, main: true, addedBy: "", at: null, state: ready(email) })),
        ...(await db.listAddedAdmins()).filter((a) => !main.includes(a.email)).map((a) => ({ ...a, main: false, state: ready(a.email) }))],
    };
  }));
  const mainOnly = (req) => {
    if (!isMainAdmin(req.user)) throw bad("Only a main admin can change who has admin access.", 403);
  };
  router.post("/admins", route(async (req) => {
    mainOnly(req);
    await needsSetup();
    const email = text(req.body && req.body.email, 200).toLowerCase();
    if (!emailService.isValidEmail(email)) throw bad("Enter a full email address.");
    if (mainAdmins().includes(email) || !(await db.addAdmin(email, req.user.email))) throw bad(`${email} is already an admin.`);
    await did(req, "Gave admin access", email);
    return { ok: true };
  }));
  router.post("/admins/remove", route(async (req) => {
    mainOnly(req);
    await needsSetup();
    const email = text(req.body && req.body.email, 200).toLowerCase();
    if (mainAdmins().includes(email)) throw bad("A main admin can only be removed in the server settings (ADMIN_EMAILS).");
    if (!(await db.removeAdmin(email))) throw bad(`${email} is not an admin.`, 404);
    await did(req, "Removed admin access", email);
    return { ok: true };
  }));

  // The app's settings. Everyone here can see them; only a main admin can change them, since they decide what it costs.
  const LENGTHS = [15, 20, 30]; // seconds, as in the studio
  const currentSettings = () => ({
    videosPaused: settings.isOn("VIDEOS_PAUSED"), dailyLimit: dailyLimit(), totalDailyLimit: totalDailyLimit(), dailyScripts: scriptLimit.dailyScripts(),
    creditsOn: credits.isEnabled(), freeCredits: credits.freeCredits(),
    prices: Object.fromEntries(LENGTHS.map((s) => [s, credits.costOf(s / 5)])),
    costPerVideo: costPerVideo(), unlimitedEmails: String(settings.value("UNLIMITED_VIDEO_EMAILS") || "").split(",").map((e) => e.trim()).filter(Boolean),
  });
  router.get("/settings", route(async (req) => ({ canChange: isMainAdmin(req.user), setupNeeded: !(await db.hasSoftLaunchTables()), settings: currentSettings() })));
  router.post("/settings", route(async (req) => {
    if (!isMainAdmin(req.user)) throw bad("Only a main admin can change the settings.", 403);
    await needsSetup();
    const b = req.body || {};
    const whole = (v, min, max, what) => {
      if (!/^\d+$/.test(String(v ?? "").trim()) || Number(v) < min || Number(v) > max) throw bad(`${what} must be a whole number from ${min} to ${max}.`);
      return Number(v);
    };
    const orNone = (v, max, what) => (v === null || v === "" ? "" : whole(v, 0, max, what)); // empty: no limit
    const yesNo = (v, what) => { if (typeof v !== "boolean") throw bad(`${what} must be on or off.`); return v; };
    const team = (Array.isArray(b.unlimitedEmails) ? b.unlimitedEmails : []).map((e) => text(e, 200).toLowerCase()).filter(Boolean);
    const wrong = team.filter((e) => !emailService.isValidEmail(e) && !/^@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(e));
    if (wrong.length) throw bad(`Check these in the no-limit list: ${wrong.join(", ")}`);
    const prices = LENGTHS.map((s) => [s, whole((b.prices || {})[s], 1, 100, `Credits for a ${s} second video`)]);
    const before = currentSettings();
    await settings.save({
      VIDEOS_PAUSED: yesNo(b.videosPaused, "Pausing videos"),
      DAILY_VIDEO_LIMIT: orNone(b.dailyLimit, 1000, "Videos per person"),
      TOTAL_DAILY_VIDEO_LIMIT: orNone(b.totalDailyLimit, 100000, "Videos for the whole app"),
      // left as it is by a page opened before this setting existed
      ...(b.dailyScripts === undefined ? {} : { DAILY_SCRIPT_LIMIT: orNone(b.dailyScripts, 100000, "Script steps per person") }),
      CREDITS_ENABLED: yesNo(b.creditsOn, "Credits"),
      FREE_CREDITS: whole(b.freeCredits, 0, 1000, "Free credits"),
      VIDEO_CREDIT_COST: prices.map((p) => p.join(":")).join(","),
      VIDEO_COST_RUPEES: whole(b.costPerVideo, 1, 100000, "Cost per video"),
      UNLIMITED_VIDEO_EMAILS: [...new Set(team)].join(","),
    });
    const after = currentSettings();
    const show = (v) => (v === null ? "no limit" : typeof v === "boolean" ? (v ? "on" : "off") : Array.isArray(v) ? v.join(", ") || "nobody" : typeof v === "object" ? Object.values(v).join("/") : String(v));
    const names = { videosPaused: "pause", dailyLimit: "videos per person", totalDailyLimit: "videos for the app", dailyScripts: "script steps per person", creditsOn: "credits", freeCredits: "free credits", prices: "credits for 15/20/30 seconds", costPerVideo: "cost per video", unlimitedEmails: "no-limit list" };
    const changed = Object.keys(names).filter((k) => show(before[k]) !== show(after[k])).map((k) => `${names[k]}: ${show(before[k])} → ${show(after[k])}`);
    if (changed.length) await did(req, "Changed settings", "", changed.join("; "));
    return { settings: after };
  }));

  router.get("/log", route(async () => ((await db.hasSoftLaunchTables()) ? { log: await db.listAdminLog() } : { log: [], setupNeeded: true })));
  // Problems with the script writer or the video maker (engine/providerAlerts.js). Named here, never to users.
  router.get("/alerts", route(async () => ({
    alerts: (await db.listServiceAlerts()).map((a) => ({ ...a, name: a.provider === "script" ? "Claude" : "Magnific", service: PROVIDERS[a.provider].label, vendor: PROVIDERS[a.provider].vendor, link: PROVIDERS[a.provider].console, whatToDo: WHAT_TO_DO[a.kind] || WHAT_TO_DO.provider_error })),
  })));
  router.post("/alerts/:id/fixed", route(async (req) => {
    if (await db.fixServiceAlerts({ id: req.params.id, by: req.user.email })) await did(req, "Marked a service problem as fixed", "", req.params.id);
    return { ok: true };
  }));
  router.get("/feedback", route(async () => ({ feedback: await db.adminFeedback() })));
  router.use((req, res) => res.status(404).json({ error: "Not found." }));
  return router;
}

module.exports = { createAdminRouter, isAdmin, hasAccess };
