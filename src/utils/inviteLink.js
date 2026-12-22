/**
 * Invite links: /?invite=CODE. The code is kept in this browser while the person signs up (which can include a trip
 * to Google or to their inbox and back) and is added to their account once they are signed in (App.jsx).
 */
const KEY = 'clevercut_invite';
const CODE = /^[A-Z0-9-]{4,40}$/;

export function keepInviteFromLink() {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('invite')) return;
    const code = String(url.searchParams.get('invite')).trim().toUpperCase();
    if (CODE.test(code)) localStorage.setItem(KEY, code);
    url.searchParams.delete('invite');
    window.history.replaceState({}, document.title, `${url.pathname}${url.search}${url.hash}`);
  } catch { /* storage blocked: the code is also in the message, to type in */ }
}

export function waitingInvite() {
  try {
    const code = localStorage.getItem(KEY) || '';
    return CODE.test(code) ? code : '';
  } catch {
    return '';
  }
}

export function forgetInvite() {
  try { localStorage.removeItem(KEY); } catch {}
}
