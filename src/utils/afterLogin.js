/** Where to go after logging in, when someone pressed "Log in" on a page they couldn't open. This tab only. */
const KEY = 'clevercut_after_login';
const isOwnPath = (p) => typeof p === 'string' && /^\/(?![/\\])/.test(p) && p.length < 300;

export function loginThenReturn() {
  try { sessionStorage.setItem(KEY, window.location.pathname); } catch { /* they land on the start screen */ }
  window.location.assign('/login');
}
export function hasReturnPath() {
  try { return isOwnPath(sessionStorage.getItem(KEY)); } catch { return false; }
}
export function takeReturnPath() {
  try {
    const p = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    return isOwnPath(p) ? p : '';
  } catch { return ''; }
}
