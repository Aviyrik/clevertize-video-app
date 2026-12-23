/**
 * What a visitor started on the landing page: { kind: 'brief' | 'url' | 'script', text }.
 * Kept in this browser while they sign up (which can include a trip to Google or to their inbox and back), then
 * opened in the studio once (App.jsx). It is never sent anywhere from the landing page itself.
 */
const KEY = 'clevercut_landing_start';
const KINDS = ['brief', 'url', 'script'];
const KEEP_MS = 24 * 60 * 60 * 1000;
const MAX_TEXT = 20000;

export function keepLandingStart(kind, text) {
  if (!KINDS.includes(kind)) return false;
  try {
    localStorage.setItem(KEY, JSON.stringify({ kind, text: String(text || '').trim().slice(0, MAX_TEXT), at: Date.now() }));
    return true;
  } catch {
    return false;
  }
}

export function waitingLandingStart() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!saved || !KINDS.includes(saved.kind) || typeof saved.text !== 'string' || !saved.text) return null;
    if (!(Date.now() - saved.at < KEEP_MS)) {
      forgetLandingStart();
      return null;
    }
    return { kind: saved.kind, text: saved.text };
  } catch {
    return null;
  }
}

export function forgetLandingStart() {
  try { localStorage.removeItem(KEY); } catch {}
}

// "myshop.in/sale" -> "https://myshop.in/sale"; '' when it isn't a website address
export function cleanWebsiteLink(value) {
  const raw = String(value || '').trim();
  if (!raw || /\s/.test(raw)) return '';
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (!/^https?:$/.test(url.protocol) || url.username || !/^[^.]+(\.[^.]+)+$/.test(url.hostname)) return '';
    return url.href;
  } catch {
    return '';
  }
}
