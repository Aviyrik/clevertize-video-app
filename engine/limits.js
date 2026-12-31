// Limits on how often something may be tried, kept in this server's memory: a restart starts the counts again.
//
//   take(key, max, windowMs)  counts one try; { ok } or { ok: false, retryAfter } (seconds)
//   clientAddress(req)        who is asking, as the hosting service in front of the server saw it
//   tooMany(res, seconds)     the answer when a limit is reached
const MAX_KEYS = 20000; // a flood of made-up emails must not fill the memory
const tries = new Map(); // key -> { times, windowMs }

function sweep(now) {
  for (const [k, t] of tries) if (!t.times.length || now - t.times[t.times.length - 1] > t.windowMs) tries.delete(k);
  for (const k of tries.keys()) { if (tries.size <= MAX_KEYS) break; tries.delete(k); } // oldest first
}

function take(key, max, windowMs, now = Date.now()) {
  if (tries.size > MAX_KEYS) sweep(now);
  const times = ((tries.get(key) || {}).times || []).filter((t) => now - t < windowMs);
  const ok = times.length < max;
  if (ok) times.push(now);
  tries.set(key, { times, windowMs });
  return ok ? { ok } : { ok, retryAfter: Math.max(1, Math.ceil((times[0] + windowMs - now) / 1000)) };
}
const forget = (key) => tries.delete(key);
const resetForTests = () => tries.clear();

// The live app sits behind Cloudflare, which writes this header itself. Without a header (a local run) there is no
// telling one visitor from another, so limits per visitor are skipped and only the limits per email count.
const clientAddress = (req) => String(req.headers["cf-connecting-ip"] || String(req.headers["x-forwarded-for"] || "").split(",")[0] || "").trim().slice(0, 64);

function waitWords(seconds) {
  if (seconds < 90) return "a minute";
  return `${Math.ceil(seconds / 60)} minutes`;
}
function tooMany(res, retryAfter, what = "Too many tries") {
  res.set("Retry-After", String(retryAfter));
  res.locals.publicErrorChecked = true;
  return res.status(429).json({ success: false, code: "TOO_MANY_TRIES", error: `${what}. Please wait ${waitWords(retryAfter)} and try again.`, retryAfter });
}

const MINUTE = 60 * 1000;
/** Express: at most `max` requests per visitor to this kind of page. */
const perVisitor = (name, max, windowMs = 60 * MINUTE) => (req, res, next) => {
  const who = clientAddress(req);
  if (!who) return next();
  const t = take(`${name}:ip:${who}`, max, windowMs);
  return t.ok ? next() : tooMany(res, t.retryAfter);
};

module.exports = { take, forget, clientAddress, tooMany, perVisitor, resetForTests, MINUTE, MAX_KEYS, size: () => tries.size };
