// How many videos one user may make per day. Rendering is what costs money, so only renders count: scripts and
// edits don't, and neither does a render that failed. The day starts at midnight India time.
//
// These are changed on the admin page (engine/settings.js); the environment variables are only the starting values.
//
//   DAILY_VIDEO_LIMIT       videos per user per day (not set: no limit; 0 pauses rendering for everyone not on the team)
//   TOTAL_DAILY_VIDEO_LIMIT videos per day for the whole app, so one busy day can't run up the bill (not set: no limit)
//   UNLIMITED_VIDEO_EMAILS  the team, who have no limit: comma-separated emails, or @domain.com for a whole company.
//                           The email must be verified, so nobody gets in by typing a team address at signup.
const settings = require("./settings");

// used only when a limit was set to something that isn't a number: a typing mistake must not mean "no limit"
const DEFAULT_LIMIT = 3;
const DEFAULT_TOTAL_LIMIT = 50;
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** A whole number, or null for no limit. */
const setting = (name, fallback) => {
  const raw = String(settings.value(name) ?? "").trim();
  if (!raw) return null;
  return /^\d{1,6}$/.test(raw) ? Number(raw) : fallback;
};
const dailyLimit = () => setting("DAILY_VIDEO_LIMIT", DEFAULT_LIMIT);
const totalDailyLimit = () => setting("TOTAL_DAILY_VIDEO_LIMIT", DEFAULT_TOTAL_LIMIT);

function isUnlimited(user) {
  const email = String((user && user.email) || "").trim().toLowerCase();
  if (!email || !user.emailVerified) return false;
  const domain = email.slice(email.lastIndexOf("@"));
  return String(settings.value("UNLIMITED_VIDEO_EMAILS") || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
    .some((e) => (e.startsWith("@") ? e === domain : e === email));
}

/** The moment today began in India, as an ISO time. */
function startOfDayIST(now = Date.now()) {
  return new Date(Math.floor((now + IST_OFFSET_MS) / DAY_MS) * DAY_MS - IST_OFFSET_MS).toISOString();
}

// Renders being started right now. Without these, several clicks at once would all be counted before any is saved.
// In this process only: running more than one server would need this in the database.
const starting = new Map(); // userId -> count
let startingInAll = 0;

function limitError(limit) {
  const message = limit === 0
    ? "New videos are paused right now. Your script is saved. Please try again later."
    : `You've used your ${limit} ${limit === 1 ? "video" : "videos"} for today. Your script is saved, and you can make more after midnight (India time).`;
  return Object.assign(new Error(message), { status: 429, code: "DAILY_VIDEO_LIMIT", userMessage: message, limit });
}

function totalLimitError() {
  const message = "CleverCut has made all its videos for today. Your script is saved. Please try again after midnight (India time).";
  return Object.assign(new Error(message), { status: 503, code: "TOTAL_VIDEO_LIMIT", userMessage: message });
}

/**
 * Take one of the user's videos for today, or throw. Returns release(), to call once the run is saved or has
 * failed to start. countSince(userId, sinceISO) → the user's renders since then, or everyone's for null, failed ones
 * left out.
 */
async function reserve(user, countSince) {
  if (settings.isOn("VIDEOS_PAUSED")) throw limitError(0); // the team too: this is the stop button
  if (isUnlimited(user)) return () => {};
  const limit = dailyLimit();
  const total = totalDailyLimit();
  if (limit === null && total === null) return () => {};
  const ahead = starting.get(user.id) || 0;
  const aheadInAll = startingInAll;
  starting.set(user.id, ahead + 1);
  startingInAll += 1;
  let held = true;
  const release = () => {
    if (!held) return;
    held = false;
    startingInAll -= 1;
    const left = (starting.get(user.id) || 1) - 1;
    if (left > 0) starting.set(user.id, left);
    else starting.delete(user.id);
  };
  try {
    if (limit !== null && (await countSince(user.id, startOfDayIST())) + ahead >= limit) throw limitError(limit);
    if (total !== null && (await countSince(null, startOfDayIST())) + aheadInAll >= total) {
      console.warn(`[run] the whole app is at its daily limit (${total}): nobody can make a video until midnight India time`);
      throw totalLimitError();
    }
    return release;
  } catch (e) {
    release();
    throw e;
  }
}

module.exports = { reserve, dailyLimit, totalDailyLimit, isUnlimited, startOfDayIST };
