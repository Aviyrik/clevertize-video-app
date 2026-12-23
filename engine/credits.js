// Credits: what a user pays with. A credit buys a video; scripts and edits are free.
//
// The balance is never stored: it is the sum of a history that is only ever added to (engine/db.js, credit_ledger).
//   signup    the free credits, once per user, once their email is verified
//   purchase  a credit pack (payments; the payment id is the reference, so one payment can only count once)
//   grant     given by the team (scripts/credits.js)
//   promo     from an invite code: 2 credits, for one person, once (codes are made on the admin page, never kept in the repo)
//   hold      taken when a render starts
//   refund    the same amount back, once, if that render fails or never starts
// A hold is "settled" when its video arrives or it is refunded. sweep() settles the ones nobody is watching, so a
// user who closes the page still gets their credits back.
//
// Changed on the admin page (engine/settings.js); the environment variables are only the starting values.
//   CREDITS_ENABLED    "true" turns credits on (the default); "false" turns them off and nothing is charged
//   FREE_CREDITS       credits a new user starts with (default 0: they add an invite code or take a plan)
//   VIDEO_CREDIT_COST  credits per video (default 1). One number is the price for each 30 seconds or part of it; or
//                      set a price per length: "15:3,20:4,30:6"
// The team list (UNLIMITED_VIDEO_EMAILS, engine/renderLimit.js) is not charged.
const crypto = require("crypto");
const db = require("./db");
const settings = require("./settings");
const { isUnlimited } = require("./renderLimit");

const SCENE_SECONDS = 5;
const NEVER_STARTED_MS = 15 * 60 * 1000; // a hold with no render after this long: the start failed or was cut off
const GIVE_UP_MS = 24 * 60 * 60 * 1000; // a render with no video after this long is not coming
const SWEEP_MIN_AGE_MS = 2 * 60 * 1000;

const isEnabled = () => !String(settings.value("CREDITS_ENABLED") ?? "").trim() || settings.isOn("CREDITS_ENABLED");
const wholeNumber = (v, fallback) => (/^\d{1,6}$/.test(String(v ?? "").trim()) ? Number(String(v).trim()) : fallback);
const freeCredits = () => wholeNumber(settings.value("FREE_CREDITS"), 0);

/** [{ seconds, credits }], shortest first. */
function prices() {
  const raw = String(settings.value("VIDEO_CREDIT_COST") ?? "").trim();
  if (/^\d+\s*:\s*\d+(\s*,\s*\d+\s*:\s*\d+)*$/.test(raw)) {
    const list = raw.split(",").map((p) => p.split(":").map(Number)).map(([seconds, credits]) => ({ seconds, credits }));
    if (list.every((p) => p.seconds > 0 && p.credits > 0)) return list.sort((a, b) => a.seconds - b.seconds);
  }
  return [{ seconds: 30, credits: Math.max(1, wholeNumber(raw, 1)) }];
}

/** Priced from the scenes actually sent to be rendered, never from a length the browser claims. */
function costOf(sceneCount) {
  const seconds = sceneCount * SCENE_SECONDS;
  const list = prices();
  const fit = list.find((p) => seconds <= p.seconds);
  if (fit) return fit.credits;
  const longest = list[list.length - 1];
  return Math.ceil(seconds / longest.seconds) * longest.credits;
}

async function grantFreeCredits(user) {
  const amount = freeCredits();
  if (amount > 0 && user.emailVerified) await db.addCredits({ userId: user.id, kind: "signup", amount, ref: user.id, note: "Free credits" });
}

/** What the app shows a user. */
async function summary(user) {
  if (!isEnabled()) return { enabled: false };
  if (isUnlimited(user)) return { enabled: true, unlimited: true, prices: prices() };
  await grantFreeCredits(user);
  return { enabled: true, unlimited: false, balance: await db.getCreditBalance(user.id), prices: prices(), history: await db.getCreditHistory(user.id) };
}

/** Take the credits for a render, or throw. Returns the hold's id, or null when nothing is charged. */
async function hold(user, sceneCount) {
  if (!isEnabled() || isUnlimited(user)) return null;
  await grantFreeCredits(user);
  const cost = costOf(sceneCount);
  const id = `hold_${crypto.randomBytes(12).toString("hex")}`;
  const { ok, balance } = await db.holdCredits({ userId: user.id, amount: cost, ref: id, note: `${sceneCount * SCENE_SECONDS}s video` });
  if (ok) return id;
  // src/utils/brandSafeText.js lets exactly this sentence through its filter: keep the two in step
  const message = `This video needs ${cost} CleverCut ${cost === 1 ? "credit" : "credits"} and you have ${balance}. Your script is saved. Have an invite code? Add it on the Credits page.`;
  throw Object.assign(new Error(message), { status: 402, code: "NOT_ENOUGH_CREDITS", userMessage: message, cost, balance });
}

const PROMO_MESSAGES = {
  unknown: "That code isn't right. Check it and try again.",
  already_used: "You've already used this code.",
  expired: "This code has expired.",
  used_up: "This code has already been used.",
};
const promoError = (status, code, message) => Object.assign(new Error(message), { status, code, userMessage: message });

// Codes are short enough to type, so guessing is slowed down: a few tries, then a wait
const TRIES = 5;
const TRIES_WINDOW_MS = 10 * 60 * 1000;
const wrongTries = new Map(); // userId -> times of recent wrong codes

const normalizeCode = (code) => String(code || "").trim().toUpperCase().replace(/\s+/g, "");

/** Use a promo code: { credits, balance }, or throws an error with a userMessage. */
async function redeem(user, rawCode) {
  if (!isEnabled()) throw promoError(404, "CREDITS_OFF", "Codes can't be used right now.");
  if (isUnlimited(user)) throw promoError(400, "PROMO_NOT_NEEDED", "Your team account has no limit, so you don't need a code.");
  if (!user.emailVerified) throw promoError(403, "EMAIL_NOT_VERIFIED", "Verify your email first, then add your code.");
  const recent = (wrongTries.get(user.id) || []).filter((t) => Date.now() - t < TRIES_WINDOW_MS);
  if (recent.length >= TRIES) throw promoError(429, "PROMO_TOO_MANY_TRIES", "Too many wrong codes. Please wait 10 minutes and try again.");
  const code = normalizeCode(rawCode);
  const r = /^[A-Z0-9-]{4,40}$/.test(code) ? await db.redeemPromoCode(user.id, code) : { problem: "unknown" };
  if (r.problem) {
    if (r.problem === "unknown") wrongTries.set(user.id, [...recent, Date.now()]);
    throw promoError(r.problem === "unknown" ? 404 : 409, `PROMO_${r.problem.toUpperCase()}`, PROMO_MESSAGES[r.problem]);
  }
  wrongTries.delete(user.id);
  await grantFreeCredits(user);
  return { credits: r.credits, balance: await db.getCreditBalance(user.id) };
}

// no 0/O, 1/I/L: people type these from a message or a poster
const randomCode = () => `CLEVER-${Array.from({ length: 6 }, () => "ABCDEFGHJKMNPQRSTUVWXYZ23456789"[crypto.randomInt(31)]).join("")}`;

// Every invite code is the same: 2 videos for one guest. Once that person has added it, nobody can use it again.
const INVITE_CREDITS = 2;
const INVITE_USES = 1;

/**
 * Make invite codes: `howMany` of them, each worth 2 videos to one person, until the end of the day `expires` (YYYY-MM-DD, India time; optional). `wanted` picks the wording of a single code. Returns the codes;
 * throws an error with badInput for a value that can't be used.
 */
async function createCodes({ howMany = 1, expires = "", note = "", wanted = "", sentTo = "" }) {
  const refuse = (message) => { throw Object.assign(new Error(message), { badInput: true }); };
  const count = (v, max, what) => {
    const n = Number(v);
    return Number.isInteger(n) && n >= 1 && n <= max ? n : refuse(`${what} must be a whole number from 1 to ${max}.`);
  };
  const total = count(howMany, 1000, "The number of codes");
  const entry = { credits: INVITE_CREDITS, maxUses: INVITE_USES, expiresAt: null, note, sentTo };
  if (expires) {
    const end = /^\d{4}-\d{2}-\d{2}$/.test(expires) ? new Date(`${expires}T23:59:59+05:30`) : new Date(NaN);
    if (Number.isNaN(end.getTime()) || end < new Date()) refuse("The end date must be today or later, like 2027-01-31.");
    entry.expiresAt = end.toISOString();
  }
  if (wanted) {
    const code = normalizeCode(wanted);
    if (total !== 1) refuse("Choose your own wording for one code at a time.");
    if (!/^[A-Z0-9-]{6,40}$/.test(code)) refuse("A code is 6 to 40 letters, numbers or dashes.");
    if (!(await db.createPromoCode({ ...entry, code }))) refuse(`${code} already exists.`);
    return [code];
  }
  const made = [];
  while (made.length < total) {
    const code = randomCode();
    if (await db.createPromoCode({ ...entry, code })) made.push(code);
  }
  return made;
}

// These never throw: the render's outcome matters more to the caller, and sweep() tries again.
const quietly = (what, fn) => async (...args) => {
  if (!isEnabled() || !args[0]) return false;
  try {
    return await fn(...args);
  } catch (e) {
    console.error(`[credits] could not ${what} ${args[0]}: ${e.message}`);
    return false;
  }
};
const attachRun = quietly("link the render to", (holdId, runId) => db.linkCreditHold(holdId, runId));
const refundHold = quietly("refund", (holdId, why) => db.refundCreditHold({ ref: holdId }, why));
const refundRun = quietly("refund render", (runId, why) => db.refundCreditHold({ runId }, why));
const settleRun = quietly("settle render", (runId) => db.settleCreditHold(runId));

/** Settle holds nobody is watching. runStatus(runId) → { failed, videoUrl }. Returns what it did. */
async function sweep(runStatus, now = Date.now()) {
  const done = { refunded: 0, settled: 0 };
  await settings.load();
  if (!isEnabled()) return done;
  for (const h of await db.getOpenCreditHolds(new Date(now - SWEEP_MIN_AGE_MS).toISOString())) {
    const age = now - Date.parse(h.createdAt);
    if (!h.runId) {
      if (age > NEVER_STARTED_MS && (await refundHold(h.ref, "The video did not start"))) done.refunded++;
      continue;
    }
    let s = {};
    try {
      s = await runStatus(h.runId);
    } catch (e) {
      console.warn(`[credits] could not check render ${h.runId}: ${e.message}`);
    }
    if (s.videoUrl && !s.failed) {
      await db.updateVideoRun(h.runId, { videoUrl: s.videoUrl, status: s.status });
      if (await settleRun(h.runId)) done.settled++;
    } else if (s.failed || age > GIVE_UP_MS) {
      await db.updateVideoRun(h.runId, { status: "FAILED" });
      if (await refundRun(h.runId, "The video could not be made")) done.refunded++;
    }
  }
  if (done.refunded || done.settled) console.log(`[credits] sweep: ${done.refunded} refunded, ${done.settled} settled`);
  return done;
}

/** Check for unwatched renders every few minutes, one check at a time. */
function startSweeping(runStatus, everyMs = 5 * 60 * 1000) {
  let busy = false;
  const timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try { await sweep(runStatus); } catch (e) { console.error("[credits] sweep failed:", e.message); } finally { busy = false; }
  }, everyMs);
  timer.unref();
  return timer;
}

module.exports = { INVITE_CREDITS, isEnabled, prices, costOf, summary, hold, redeem, normalizeCode, createCodes, freeCredits, attachRun, refundHold, refundRun, settleRun, sweep, startSweeping };
