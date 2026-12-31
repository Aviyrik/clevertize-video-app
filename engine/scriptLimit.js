// How much AI writing one person can use in a day. Scripts are free for them but not for us, so there is a ceiling far
// above normal use: an ad in Director Mode takes about ten steps. Changed on the admin page (engine/settings.js):
//   DAILY_SCRIPT_LIMIT   AI steps per person per day (default 150; empty: no limit)
// The team list has no limit. A step that failed on our side isn't counted. Counts are in this server's memory.
const settings = require("./settings");
const { isUnlimited, startOfDayIST } = require("./renderLimit");

const DEFAULT_LIMIT = 150;
let day = "";
const used = new Map(); // userId -> steps today

function dailyScripts() {
  const v = settings.value("DAILY_SCRIPT_LIMIT");
  if (v === undefined) return DEFAULT_LIMIT;
  const raw = String(v).trim();
  if (!raw) return null;
  return /^\d{1,6}$/.test(raw) ? Number(raw) : DEFAULT_LIMIT;
}

async function middleware(req, res, next) {
  await settings.load();
  const limit = dailyScripts();
  if (limit === null || isUnlimited(req.user)) return next();
  const today = startOfDayIST();
  if (day !== today) { used.clear(); day = today; }
  const id = req.user.id;
  const n = used.get(id) || 0;
  if (n >= limit) {
    res.locals.publicErrorChecked = true;
    return res.status(429).json({ code: "DAILY_SCRIPT_LIMIT", error: "You've reached today's limit for writing scripts. Your work is saved, and you can carry on after midnight (India time)." });
  }
  used.set(id, n + 1);
  res.on("finish", () => { if (res.statusCode >= 500 && day === today) used.set(id, Math.max(0, (used.get(id) || 1) - 1)); });
  return next();
}

module.exports = { middleware, dailyScripts, DEFAULT_LIMIT, resetForTests: () => used.clear() };
