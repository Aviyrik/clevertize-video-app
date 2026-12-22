// "Continue with Google" on the browser side. The browser only ever visits /api/auth/google; the client secret and
// the token exchange stay on the server (engine/googleAuth.js). Google's answer comes back to the studio as
//   /?google_ticket=…  a finished sign-in, traded once for the session (/api/auth/google/exchange), or
//   /?google_error=…   cancelled or failed: shown as a message on the sign-in screen.

import { isAdminPath } from './appRoutes.js';

export const GOOGLE_SIGN_IN_URL = '/api/auth/google';

export const GOOGLE_SIGN_IN_ERRORS = {
  cancelled: 'Google sign-in was cancelled. You can try again, or sign in with your email and password.',
  unavailable: "Google sign-in isn't available right now. Please sign in with your email and password.",
  expired: 'That Google sign-in took too long or was already used. Please try again.',
  unverified: "Your Google account's email address isn't verified with Google, so we can't sign you in with it.",
  blocked: 'This account has been blocked. Please contact support if you think this is a mistake.',
  failed: "We couldn't sign you in with Google. Please try again, or sign in with your email and password.",
};

export function googleSignInErrorMessage(code) {
  return GOOGLE_SIGN_IN_ERRORS[code] || GOOGLE_SIGN_IN_ERRORS.failed;
}

export function startGoogleSignIn(from = '') {
  if (from === 'admin') window.location.assign(`${GOOGLE_SIGN_IN_URL}?from=admin`); // comes back to /admin
  else window.location.assign(GOOGLE_SIGN_IN_URL);
}

/**
 * Read (once, before the studio renders) what Google sign-in sent back, and take it out of the address bar.
 * The ticket replaces the session in this browser only once the server accepts it (App.jsx).
 */
export function readGoogleReturn(page = '/') {
  if (typeof window === 'undefined') return { ticket: '', error: '' };
  // the studio's code loads on /admin too: each page reads only its own answer, since a ticket works once
  if (isAdminPath(window.location.pathname) !== (page === '/admin')) return { ticket: '', error: '' };
  let params;
  try {
    params = new URLSearchParams(window.location.search);
  } catch {
    return { ticket: '', error: '' };
  }
  const ticket = params.get('google_ticket') || '';
  const error = params.get('google_error') || '';
  if (ticket || error) {
    try {
      window.history.replaceState({}, document.title, page);
    } catch {}
  }
  return { ticket, error };
}
