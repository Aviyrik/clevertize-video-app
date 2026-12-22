// The admin page's API (/admin in the browser). Only for the people in ADMIN_EMAILS, with a verified email; to
// everyone else, signed in or not, these addresses don't exist.
//
//   ADMIN_EMAILS         comma-separated emails that may open the admin page (none by default)
//   VIDEO_COST_RUPEES    what one video costs you, for the estimate on the Overview (default 400)
const crypto = require("crypto");
const express = require("express");
const db = require("./db");
const credits = require("./credits");
const { dailyLimit, totalDailyLimit, startOfDayIST } = require("./renderLimit");
const publicErrors = require("./publicErrors");
const emailService = require("./email");

const DAY_MS = 24 * 60 * 60 * 1000;
const STUCK_MS = 60 * 60 * 1000; // a render still going after an hour needs a look

function isAdmin(user) {
  const email = String((user && user.email) || "").trim().toLowerCase();
  return Boolean(email && user.emailVerified && String(process.env.ADMIN_EMAILS || "").split(",").map((e) => e.trim().toLowerCase()).includes(email));
}

function stateOf(run, now) {
  if (run.status === "FAILED") return "failed";
  if (run.hasVideo) return "ready";
  return now - Date.parse(run.createdAt) > STUCK_MS ? "stuck" : "making";
}

const bad = (message, status = 400) => Object.assign(new Error(message), { status, forAdmin: true });
const MAX_INVITES = 50; // people per send: this is for inviting people you know, not for mailing lists
const text = (v, max) => String(v == null ? "" : v).trim().slice(0, max);

async function runsWithState() {
  const now = Date.now();
  return (await db.adminVideoRuns()).map((r) => ({ ...r, state: stateOf(r, now) }));
}

async function accountsWithVideos() {
  const [accounts, runs] = await Promise.all([db.adminAccounts(), runsWithState()]);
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
        ...a, isAdmin: isAdmin(a), videos: mine.filter((r) => r.state === "ready").length, failed: mine.filter((r) => r.state === "failed").length,
        failedThisWeek, stuck, hasIssue: failedThisWeek > 0 || stuck > 0, lastVideoAt: mine.length ? mine[0].createdAt : null,
      };
    }),
  };
}

function createAdminRouter({ authRequired }) {
  const router = express.Router();
  router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    // signed out: the page needs to know to show its sign-in form
    return authRequired(req, res, next);
  });
  router.use((req, res, next) => (isAdmin(req.user) ? next() : res.status(404).json({ error: "Not found.", code: "NOT_ADMIN" })));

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
    if (!(await db.hasSoftLaunchTables())) throw bad("Run the setup on the Overview first.", 409);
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
    const cost = Number(process.env.VIDEO_COST_RUPEES) > 0 ? Number(process.env.VIDEO_COST_RUPEES) : 400;
    const paid = (r) => r.state !== "failed";
    return {
      admin: { email: req.user.email },
      accounts: { total: accounts.length, thisWeek: count(accounts, (a) => a.createdAt >= weekAgo), verified: count(accounts, (a) => a.emailVerified), signedIn: count(accounts, (a) => a.lastSignIn), blocked: count(accounts, (a) => a.blocked), withIssues: count(accounts, (a) => a.hasIssue) },
      videos: { today: count(runs, (r) => paid(r) && r.createdAt >= today), thisWeek: count(runs, (r) => paid(r) && r.createdAt >= weekAgo), total: count(runs, paid), failedThisWeek: count(runs, (r) => r.state === "failed" && r.createdAt >= weekAgo), making: count(runs, (r) => r.state === "making"), stuck: count(runs, (r) => r.state === "stuck") },
      cost: { perVideo: cost, thisWeek: cost * count(runs, (r) => paid(r) && r.createdAt >= weekAgo), total: cost * count(runs, paid) },
      creditsLeft: accounts.reduce((n, a) => n + Math.max(0, a.credits), 0),
      settings: { setupDone: await db.hasSoftLaunchTables(), creditsOn: credits.isEnabled(), dailyLimit: dailyLimit(), totalDailyLimit: totalDailyLimit(), freeCredits: credits.freeCredits() },
      days: Array.from({ length: 14 }, (_, i) => {
        const from = new Date(Date.parse(today) - (13 - i) * DAY_MS).toISOString();
        const to = new Date(Date.parse(from) + DAY_MS).toISOString();
        return { day: from, videos: count(runs, (r) => paid(r) && r.createdAt >= from && r.createdAt < to) };
      }),
    };
  }));

  router.post("/setup", route(async (req) => {
    await db.createCreditsTable();
    await did(req, "Ran the one-time setup");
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
        [code] = await credits.createCodes({ credits: b.credits, expires: text(b.expires, 10), note: "Invite", sentTo: p.to || p.name });
      } catch (e) {
        throw e.badInput ? bad(e.message) : e;
      }
      const link = `${base}/?invite=${encodeURIComponent(code)}`;
      const invite = { ...p, code, link, sent: false };
      if (byEmail) {
        const r = await emailService.sendInviteEmail({ to: p.to, name: p.name, message: message.replace(/\{name\}/g, p.name || "there"), link, code, credits: Number(b.credits), replyTo: req.user.email });
        invite.sent = r.success;
        if (!r.success) console.error(`[admin] invite email not sent (${code}): ${r.error}`);
      }
      invites.push(invite);
    }
    const sent = invites.filter((i) => i.sent).length;
    await did(req, byEmail ? `Emailed ${sent} of ${invites.length} invites` : `Made ${invites.length === 1 ? "an invite" : `${invites.length} invites`} to share`, invites.length === 1 ? invites[0].to || invites[0].name : "", `${b.credits} ${Number(b.credits) === 1 ? "credit" : "credits"} each`);
    return { invites };
  }));

  router.post("/accounts/:id/block", route(async (req) => {
    await needsSetup();
    const a = await accountOf(req.params.id);
    if (isAdmin(a)) throw bad("An admin account can't be blocked. Take it off the admin list first.");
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
      made = await credits.createCodes({ howMany: b.howMany, credits: b.credits, maxUses: b.maxUses, expires: text(b.expires, 10), note: text(b.note, 200), wanted: text(b.code, 60) });
    } catch (e) {
      throw e.badInput ? bad(e.message) : e;
    }
    await did(req, `Made ${made.length} ${made.length === 1 ? "code" : "codes"}`, made.length === 1 ? made[0] : "", `${b.credits} per use, ${b.maxUses || 1} ${Number(b.maxUses || 1) === 1 ? "use" : "uses"} each${b.note ? `. ${text(b.note, 200)}` : ""}`);
    return { codes: made };
  }));
  router.post("/codes/:code/active", route(async (req) => {
    await needsSetup();
    const active = Boolean(req.body && req.body.active);
    if (!(await db.setPromoCodeActive(credits.normalizeCode(req.params.code), active))) throw bad("That code no longer exists.", 404);
    await did(req, active ? "Activated a code" : "Stopped a code", credits.normalizeCode(req.params.code));
    return { ok: true };
  }));

  router.get("/log", route(async () => ((await db.hasSoftLaunchTables()) ? { log: await db.listAdminLog() } : { log: [], setupNeeded: true })));
  router.get("/feedback", route(async () => ({ feedback: await db.adminFeedback() })));
  router.use((req, res) => res.status(404).json({ error: "Not found." }));
  return router;
}

module.exports = { createAdminRouter, isAdmin };
