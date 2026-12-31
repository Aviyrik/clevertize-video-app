// Settings the main admins change on the admin page, without touching the server. A setting saved there wins; one that
// was never saved comes from the environment variable of the same name, and then from the default where it is used.
// Secrets (API keys, passwords) are never here: they stay in the server's environment.
const db = require("./db");

const NAMES = ["DAILY_VIDEO_LIMIT", "TOTAL_DAILY_VIDEO_LIMIT", "UNLIMITED_VIDEO_EMAILS", "VIDEOS_PAUSED", "CREDITS_ENABLED", "FREE_CREDITS", "VIDEO_CREDIT_COST", "VIDEO_COST_RUPEES", "DAILY_SCRIPT_LIMIT"];
const TTL_MS = 15 * 1000; // another server instance, or a change made in the database, is picked up within this

let saved = {};
let loadedAt = 0;
let loading = null;

/** Make sure the saved settings are in memory. Throws if they can't be read: guessing could give videos away. */
async function load({ fresh = false } = {}) {
  if (!fresh && Date.now() - loadedAt < TTL_MS) return;
  if (!loading) {
    loading = db.getAppSettings()
      .then((s) => { saved = s; loadedAt = Date.now(); })
      .finally(() => { loading = null; });
  }
  await loading;
}

/** The setting as text, or undefined when it was set nowhere. */
const value = (name) => (saved[name] !== undefined ? saved[name] : process.env[name]);
const isOn = (name) => String(value(name) || "").trim().toLowerCase() === "true";

async function save(changes) {
  await db.saveAppSettings(Object.fromEntries(Object.entries(changes).filter(([k]) => NAMES.includes(k)).map(([k, v]) => [k, String(v)])));
  await load({ fresh: true });
}

/** Express: every API request sees the current settings. */
const middleware = async (req, res, next) => {
  try { await load(); next(); } catch (e) { next(e); }
};

module.exports = { load, value, isOn, save, middleware, NAMES };
