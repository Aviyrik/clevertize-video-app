// Legacy: finished videos used to be copied into a Supabase Storage bucket with public links ("videos" by default,
// SUPABASE_VIDEO_BUCKET). Nothing writes there any more: since the R2 change every copy goes to the private bucket in
// engine/videoStorage.js, served through short-lived signed links. What is left here only recognises the links that
// older projects saved, so those projects can still play and download their video until the old bucket is cleared.
// The old bucket is never written to, listed or made public from this app.

function config() {
  return {
    url: String(process.env.SUPABASE_URL || "").trim().replace(/\/+$/, ""),
    bucket: String(process.env.SUPABASE_VIDEO_BUCKET || "videos").trim(),
  };
}

function publicPrefix() {
  const c = config();
  return c.url ? `${c.url}/storage/v1/object/public/${encodeURIComponent(c.bucket)}/` : null;
}

// True for a link an older project saved for its copy in the old bucket, false for anything else
function isStoredUrl(url) {
  const prefix = publicPrefix();
  return Boolean(prefix && typeof url === "string" && url.startsWith(prefix));
}

function storageHost() {
  try { return new URL(config().url).hostname.toLowerCase(); } catch { return null; }
}

module.exports = { isStoredUrl, storageHost };
