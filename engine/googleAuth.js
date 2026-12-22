// engine/googleAuth.js — "Continue with Google" (OpenID Connect, authorization-code flow with PKCE).
// Server-side only: GOOGLE_CLIENT_SECRET is read here and sent only to Google's token endpoint; nothing in this file
// is imported by the browser code. The routes are in server.js (/api/auth/google and /api/auth/google/callback).
//
// The callback ends in an ordinary session (db.createSession) handed to the studio through a one-time ticket: the
// session token never appears in a URL.

const crypto = require("crypto");

const AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const ISSUERS = ["https://accounts.google.com", "accounts.google.com"];
const CALLBACK_PATH = "/api/auth/google/callback"; // registered in Google Cloud: never change it here alone
const STATE_COOKIE = "cc_google_state";
const STATE_TTL_MS = 10 * 60 * 1000; // time allowed on Google's screens
const TICKET_TTL_MS = 2 * 60 * 1000; // time for the studio to collect its session after the redirect

const clientId = () => String(process.env.GOOGLE_CLIENT_ID || "").trim();
const clientSecret = () => String(process.env.GOOGLE_CLIENT_SECRET || "").trim();
const isConfigured = () => Boolean(clientId() && clientSecret());

const b64url = (buf) => Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const random = (bytes = 32) => b64url(crypto.randomBytes(bytes));

// state → { verifier, expiresAt } (one sign-in attempt) and ticket → { token, expiresAt } (one finished sign-in)
const pendingStates = new Map();
const loginTickets = new Map();
function sweep(map) {
  const now = Date.now();
  for (const [k, v] of map) if (v.expiresAt <= now) map.delete(k);
}

// Where the browser goes afterwards: one of these pages, never an address from the request
const RETURN_PATHS = { admin: "/admin" };
const returnPath = (from) => (Object.hasOwn(RETURN_PATHS, String(from)) ? RETURN_PATHS[from] : "/");

/** Start a sign-in: the URL to send the browser to, and the state to bind to it (also set as a cookie). */
function startSignIn(redirectUri, returnTo) {
  sweep(pendingStates);
  const state = random(32);
  const verifier = random(48);
  const challenge = b64url(crypto.createHash("sha256").update(verifier).digest());
  pendingStates.set(state, { verifier, returnTo: returnPath(returnTo), expiresAt: Date.now() + STATE_TTL_MS });
  const params = new URLSearchParams({
    client_id: clientId(),
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    prompt: "select_account",
  });
  return { url: `${AUTH_ENDPOINT}?${params}`, state };
}

/** The PKCE verifier for a state this server issued (single use), or null. */
function takeState(state) {
  sweep(pendingStates);
  const rec = state ? pendingStates.get(state) : null;
  if (!rec) return null;
  pendingStates.delete(state);
  return rec;
}

function decodeJwtPayload(jwt) {
  const parts = String(jwt || "").split(".");
  if (parts.length !== 3) throw new Error("Google returned an unreadable ID token.");
  return JSON.parse(Buffer.from(parts[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
}

/**
 * Exchange the code for tokens at Google's token endpoint and read the ID token.
 * The ID token comes straight from Google over TLS on this server-to-server call, so (OpenID Connect Core 3.1.3.7)
 * its claims are checked rather than its signature: issuer, audience (our client id), expiry, and a verified email.
 * Returns { email, name, picture, sub }.
 */
async function exchangeCode({ code, redirectUri, verifier }, { fetchImpl = global.fetch } = {}) {
  const res = await fetchImpl(TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({
      code,
      client_id: clientId(),
      client_secret: clientSecret(),
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
      code_verifier: verifier,
    }).toString(),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.id_token) {
    throw Object.assign(new Error(`Google token exchange failed (${res.status}${data.error ? `: ${data.error}` : ""})`), { code: "TOKEN_EXCHANGE_FAILED" });
  }
  const claims = decodeJwtPayload(data.id_token);
  if (!ISSUERS.includes(claims.iss)) throw Object.assign(new Error("ID token from an unexpected issuer."), { code: "BAD_TOKEN" });
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.includes(clientId())) throw Object.assign(new Error("ID token for another app."), { code: "BAD_TOKEN" });
  if (!claims.exp || claims.exp * 1000 < Date.now() - 60 * 1000) throw Object.assign(new Error("ID token has expired."), { code: "BAD_TOKEN" });
  const email = String(claims.email || "").trim().toLowerCase();
  if (!email) throw Object.assign(new Error("Google did not share an email address."), { code: "NO_EMAIL" });
  if (claims.email_verified !== true && claims.email_verified !== "true") {
    throw Object.assign(new Error("This Google account's email address isn't verified."), { code: "EMAIL_NOT_VERIFIED" });
  }
  return { email, name: String(claims.name || claims.given_name || "").trim(), picture: String(claims.picture || "").trim() || null, sub: String(claims.sub || "") };
}

/** Hand a finished sign-in's session to the studio: a one-time ticket, good for two minutes. */
function issueTicket(sessionToken) {
  sweep(loginTickets);
  const ticket = random(32);
  loginTickets.set(ticket, { token: sessionToken, expiresAt: Date.now() + TICKET_TTL_MS });
  return ticket;
}
function redeemTicket(ticket) {
  sweep(loginTickets);
  const rec = ticket ? loginTickets.get(ticket) : null;
  if (!rec) return null;
  loginTickets.delete(ticket);
  return rec.token;
}

// The state cookie: binds the attempt to this browser (so nobody can complete a sign-in started elsewhere)
function readCookie(req, name) {
  const raw = String((req.headers && req.headers.cookie) || "");
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return "";
}
function stateCookie(state, secure) {
  return `${STATE_COOKIE}=${encodeURIComponent(state)}; Path=/api/auth/google; HttpOnly; SameSite=Lax; Max-Age=${STATE_TTL_MS / 1000}${secure ? "; Secure" : ""}`;
}
function clearStateCookie(secure) {
  return `${STATE_COOKIE}=; Path=/api/auth/google; HttpOnly; SameSite=Lax; Max-Age=0${secure ? "; Secure" : ""}`;
}

// What the sign-in screen says when Google sign-in didn't finish (the code travels in ?google_error=…)
const ERROR_MESSAGES = {
  cancelled: "Google sign-in was cancelled. You can try again, or sign in with your email and password.",
  unavailable: "Google sign-in isn't available right now. Please sign in with your email and password.",
  expired: "That Google sign-in took too long or was already used. Please try again.",
  unverified: "Your Google account's email address isn't verified with Google, so we can't sign you in with it.",
  blocked: "This account has been blocked. Please contact support if you think this is a mistake.",
  failed: "We couldn't sign you in with Google. Please try again, or sign in with your email and password.",
};

function resetForTests() {
  pendingStates.clear();
  loginTickets.clear();
}

module.exports = {
  CALLBACK_PATH, STATE_COOKIE, ERROR_MESSAGES,
  isConfigured, returnPath, startSignIn, takeState, exchangeCode, issueTicket, redeemTicket,
  readCookie, stateCookie, clearStateCookie, decodeJwtPayload, resetForTests,
};
