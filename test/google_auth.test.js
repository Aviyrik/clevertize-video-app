// Continue with Google: a real sign-in through the real routes, with Google's token endpoint mocked.
// The rules under test: the callback is exactly /api/auth/google/callback; the secret stays on the server; an email
// that already has an account links to it (same id, its data intact) — never a second account; Google users aren't
// blocked by email verification; a Google user without a password gets sensible password flows; cancelling at
// Google returns to sign-in with a message; and email + password sign-in is unchanged.
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "clevercut-google-"));
process.env.GOOGLE_CLIENT_ID = "test-client-id.apps.googleusercontent.com";
process.env.GOOGLE_CLIENT_SECRET = "test-secret-DO-NOT-LEAK-7f3a";
process.env.APP_BASE_URL = "https://clevercut.test";
process.env.RESEND_API_KEY = "re_test_google";

// Google's token endpoint: answers with an ID token for whatever claims a test sets
let claims = null;
let tokenStatus = 200;
const tokenRequests = [];
const realFetch = global.fetch;
const b64url = (o) => Buffer.from(JSON.stringify(o)).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
global.fetch = async (url, opts = {}) => {
  if (String(url) === "https://oauth2.googleapis.com/token") {
    tokenRequests.push(Object.fromEntries(new URLSearchParams(opts.body)));
    if (tokenStatus !== 200) return new Response(JSON.stringify({ error: "invalid_grant" }), { status: tokenStatus, headers: { "content-type": "application/json" } });
    const idToken = `${b64url({ alg: "RS256" })}.${b64url(claims)}.sig`;
    return new Response(JSON.stringify({ access_token: "ya29.test", id_token: idToken, token_type: "Bearer" }), { status: 200, headers: { "content-type": "application/json" } });
  }
  return realFetch(url, opts);
};
const googleClaims = (email, extra = {}) => ({
  iss: "https://accounts.google.com", aud: process.env.GOOGLE_CLIENT_ID, sub: `g_${email}`, email, email_verified: true,
  name: "Asha Kulkarni", picture: "https://lh3.googleusercontent.com/a/test", exp: Math.floor(Date.now() / 1000) + 3600, ...extra,
});

const email = require("../engine/email");
const googleAuth = require("../engine/googleAuth");
const { app } = require("../server");
const db = require("../engine/db");

const sentEmails = [];
email.setCustomResendClient({ emails: { send: async (p) => { sentEmails.push(p); return { data: { id: `em_${sentEmails.length}` } }; } } });

let base, server;
test.before(async () => { await new Promise((r) => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); }); });
test.after(() => { email.resetCustomResendClient(); if (server) server.close(); });
test.beforeEach(() => { claims = null; tokenStatus = 200; tokenRequests.length = 0; delete process.env.EMAIL_VERIFICATION_REQUIRED; });

const get = (p, headers = {}) => realFetch(base + p, { redirect: "manual", headers });
const post = async (p, body, token) => {
  const r = await realFetch(base + p, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const authed = async (p, token) => { const r = await realFetch(base + p, { headers: { authorization: `Bearer ${token}` } }); return { status: r.status, body: await r.json().catch(() => ({})) }; };

// One whole "Continue with Google": start → Google (mocked) → callback → ticket → session
async function startSignIn() {
  const r = await get("/api/auth/google");
  assert.equal(r.status, 302);
  const location = new URL(r.headers.get("location"));
  const cookie = (r.headers.get("set-cookie") || "").split(";")[0];
  return { location, cookie, state: location.searchParams.get("state") };
}
async function signInWithGoogle(googleEmail, extraClaims = {}) {
  const { cookie, state } = await startSignIn();
  claims = googleClaims(googleEmail, extraClaims);
  const cb = await get(`/api/auth/google/callback?code=auth-code-123&state=${encodeURIComponent(state)}`, { cookie });
  assert.equal(cb.status, 302);
  const back = new URL(cb.headers.get("location"), base);
  const ticket = back.searchParams.get("google_ticket");
  if (!ticket) return { error: back.searchParams.get("google_error"), back };
  const ex = await post("/api/auth/google/exchange", { ticket });
  return { ticket, exchange: ex, token: ex.body.token, user: ex.body.user };
}
const usersWithEmail = (e) => JSON.parse(fs.readFileSync(path.join(process.env.DATA_DIR, "users.json"), "utf8")).filter((u) => u.email.toLowerCase() === e.toLowerCase());

test("start: to Google with our client id, the exact callback, PKCE and a state bound to the browser — never the secret", async () => {
  const { location, cookie, state } = await startSignIn();
  assert.equal(location.origin + location.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
  assert.equal(location.searchParams.get("client_id"), process.env.GOOGLE_CLIENT_ID);
  assert.equal(location.searchParams.get("redirect_uri"), "https://clevercut.test/api/auth/google/callback");
  assert.equal(location.searchParams.get("response_type"), "code");
  assert.equal(location.searchParams.get("scope"), "openid email profile");
  assert.equal(location.searchParams.get("code_challenge_method"), "S256");
  assert.ok(location.searchParams.get("code_challenge"));
  assert.ok(state && state.length >= 40);
  assert.ok(!location.href.includes(process.env.GOOGLE_CLIENT_SECRET), "the secret never goes to the browser");
  assert.ok(cookie.startsWith(`cc_google_state=${encodeURIComponent(state)}`));
  const setCookie = (await get("/api/auth/google")).headers.get("set-cookie");
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /SameSite=Lax/);
  assert.match(setCookie, /Path=\/api\/auth\/google/);
});

test("a Google account with no CleverCut account: a new, verified account with no password, and an ordinary session", async () => {
  const r = await signInWithGoogle("new.person@gmail.com");
  assert.equal(r.exchange.status, 200, JSON.stringify(r.exchange.body));
  assert.equal(r.user.email, "new.person@gmail.com");
  assert.equal(r.user.name, "Asha Kulkarni");
  assert.equal(r.user.emailVerified, true);
  assert.equal(r.user.avatar, "https://lh3.googleusercontent.com/a/test");
  const me = await authed("/api/auth/me", r.token);
  assert.equal(me.status, 200, "the session works like any other");
  assert.equal(me.body.user.id, r.user.id);
  const stored = usersWithEmail("new.person@gmail.com");
  assert.equal(stored.length, 1);
  assert.equal(stored[0].passwordHash, "", "no password");
  // the code exchange happened on the server, with the secret and the PKCE verifier for the challenge we sent
  const req = tokenRequests[0];
  assert.equal(req.client_secret, process.env.GOOGLE_CLIENT_SECRET);
  assert.equal(req.redirect_uri, "https://clevercut.test/api/auth/google/callback");
  assert.equal(req.grant_type, "authorization_code");
  assert.ok(req.code_verifier && req.code_verifier.length >= 43);
});

test("started on the admin page it comes back there, and a listed admin is in without a verification email; nowhere else is allowed", async () => {
  const from = async (value, email) => {
    const r = await get(`/api/auth/google?from=${encodeURIComponent(value)}`);
    const state = new URL(r.headers.get("location")).searchParams.get("state");
    claims = googleClaims(email);
    const cb = await get(`/api/auth/google/callback?code=auth-code-123&state=${encodeURIComponent(state)}`, { cookie: r.headers.get("set-cookie").split(";")[0] });
    return cb.headers.get("location");
  };
  process.env.ADMIN_EMAILS = "chief@clevercut.test";
  try {
    for (const [email, status] of [["chief@clevercut.test", 200], ["colleague@clevercut.test", 404]]) {
      const back = await from("admin", email);
      assert.match(back, /^\/admin\?google_ticket=/);
      const { token } = (await post("/api/auth/google/exchange", { ticket: new URL(back, base).searchParams.get("google_ticket") })).body;
      assert.equal((await authed("/api/admin/overview", token)).status, status, email);
    }
    for (const bad of ["https://evil.example", "//evil.example", "/studio", "constructor", "__proto__", ""]) assert.match(await from(bad, "chief@clevercut.test"), /^\/\?google_ticket=/, bad);
    // typing an admin's address into the sign-up form is not enough: Google or the emailed link has to prove it
    await db.createUser({ email: "second@clevercut.test", password: "Password123!", name: "Pretender" });
    process.env.ADMIN_EMAILS = "chief@clevercut.test,second@clevercut.test";
    const pretender = await post("/api/auth/login", { email: "second@clevercut.test", password: "Password123!" });
    if (pretender.body.token) assert.equal((await authed("/api/admin/overview", pretender.body.token)).status, 404);
  } finally { delete process.env.ADMIN_EMAILS; }
});

test("signing in twice finds the same account — no duplicate (email case doesn't matter)", async () => {
  const first = await signInWithGoogle("twice@gmail.com");
  const second = await signInWithGoogle("Twice@Gmail.com");
  assert.equal(second.user.id, first.user.id);
  assert.equal(usersWithEmail("twice@gmail.com").length, 1);
  assert.notEqual(second.token, first.token, "each sign-in is its own session");
});

test("an email that already has a (verified) password account: linked to it, projects and businesses intact, password still works", async () => {
  const u = await db.createUser({ email: "owner@shop.in", password: "Password123!", name: "Shop Owner" });
  const verifiedUser = { ...u };
  const users = JSON.parse(fs.readFileSync(path.join(process.env.DATA_DIR, "users.json"), "utf8"));
  users.find((x) => x.id === u.id).emailVerified = true;
  fs.writeFileSync(path.join(process.env.DATA_DIR, "users.json"), JSON.stringify(users));
  const biz = await db.saveBusiness({ businessName: "Owner Sweets", businessType: "Sweets, Bakery & Restaurant", town: "Pune" }, u.id);
  await db.saveProject({ id: "proj_owner_1", title: "Diwali film", businessName: "Owner Sweets", brief: "Diwali boxes", videoUrl: "https://cdn.example.com/v.mp4" }, u.id);

  const r = await signInWithGoogle("OWNER@shop.in");
  assert.equal(r.exchange.status, 200);
  assert.equal(r.user.id, verifiedUser.id, "the existing account, not a new one");
  assert.equal(usersWithEmail("owner@shop.in").length, 1);
  const me = await authed("/api/auth/me", r.token);
  assert.deepEqual(me.body.businesses.map((b) => b.id), [biz.id]);
  assert.equal(me.body.projects.length, 1);
  assert.equal(me.body.projects[0].id, "proj_owner_1");
  assert.equal(me.body.projects[0].videoUrl, "https://cdn.example.com/v.mp4");
  assert.equal(r.user.name, "Shop Owner", "the profile isn't overwritten");
  // and email + password still signs in to the same account
  const login = await post("/api/auth/login", { email: "owner@shop.in", password: "Password123!" });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.id, u.id);
});

test("an existing account whose email was never verified: same account and data, now verified; its unproven password is removed", async () => {
  const u = await db.createUser({ email: "unverified@shop.in", password: "Password123!", name: "Maybe Owner" });
  const oldSession = await db.createSession(u.id);
  await db.saveBusiness({ businessName: "Kept Business" }, u.id);
  const r = await signInWithGoogle("unverified@shop.in");
  assert.equal(r.user.id, u.id);
  assert.equal(r.user.emailVerified, true);
  const me = await authed("/api/auth/me", r.token);
  assert.equal(me.body.businesses[0].businessName, "Kept Business");
  assert.equal((await authed("/api/auth/me", oldSession)).status, 401, "sessions made with the unproven password are signed out");
  const login = await post("/api/auth/login", { email: "unverified@shop.in", password: "Password123!" });
  assert.equal(login.status, 401);
  assert.match(login.body.error, /signs in with Google/);
});

test("Google users are not blocked by the email verification requirement", async () => {
  process.env.EMAIL_VERIFICATION_REQUIRED = "true";
  const r = await signInWithGoogle("verified.by.google@gmail.com");
  assert.equal(r.exchange.status, 200);
  assert.equal((await authed("/api/auth/me", r.token)).status, 200);
});

test("cancelling or denying at Google returns to sign-in with a message; nothing is created", async () => {
  const before = JSON.parse(fs.readFileSync(path.join(process.env.DATA_DIR, "users.json"), "utf8")).length;
  const { cookie, state } = await startSignIn();
  const denied = await get(`/api/auth/google/callback?error=access_denied&state=${state}`, { cookie });
  assert.equal(denied.status, 302);
  assert.equal(denied.headers.get("location"), "/?google_error=cancelled");
  assert.match(denied.headers.get("set-cookie"), /cc_google_state=;.*Max-Age=0/, "the state cookie is cleared");
  const other = await get("/api/auth/google/callback?error=server_error");
  assert.equal(other.headers.get("location"), "/?google_error=failed");
  assert.equal(tokenRequests.length, 0);
  assert.equal(JSON.parse(fs.readFileSync(path.join(process.env.DATA_DIR, "users.json"), "utf8")).length, before);
  assert.match(googleAuth.ERROR_MESSAGES.cancelled, /cancelled/);
});

test("a callback that isn't this browser's sign-in, or is replayed, is refused", async () => {
  const { cookie, state } = await startSignIn();
  claims = googleClaims("replay@gmail.com");
  assert.equal((await get(`/api/auth/google/callback?code=c&state=${state}`)).headers.get("location"), "/?google_error=expired", "no state cookie");
  assert.equal((await get(`/api/auth/google/callback?code=c&state=forged`, { cookie })).headers.get("location"), "/?google_error=expired", "state doesn't match the cookie");
  assert.equal((await get(`/api/auth/google/callback?state=${state}`, { cookie })).headers.get("location"), "/?google_error=expired", "no code");
  const ok = await get(`/api/auth/google/callback?code=c&state=${state}`, { cookie });
  assert.match(ok.headers.get("location"), /google_ticket=/);
  assert.equal((await get(`/api/auth/google/callback?code=c&state=${state}`, { cookie })).headers.get("location"), "/?google_error=expired", "a state works once");
});

test("the ticket works once, and only a real one", async () => {
  const r = await signInWithGoogle("ticket@gmail.com");
  assert.equal(r.exchange.status, 200);
  const again = await post("/api/auth/google/exchange", { ticket: r.ticket });
  assert.equal(again.status, 400);
  assert.equal(again.body.code, "TICKET_INVALID");
  assert.equal((await post("/api/auth/google/exchange", { ticket: "made-up" })).status, 400);
  assert.equal((await post("/api/auth/google/exchange", {})).status, 400);
});

test("Google answers that can't be trusted are refused", async () => {
  assert.equal((await signInWithGoogle("notverified@gmail.com", { email_verified: false })).error, "unverified");
  assert.equal((await signInWithGoogle("otherapp@gmail.com", { aud: "someone-else.apps.googleusercontent.com" })).error, "failed");
  assert.equal((await signInWithGoogle("fake@gmail.com", { iss: "https://evil.example" })).error, "failed");
  assert.equal((await signInWithGoogle("old@gmail.com", { exp: Math.floor(Date.now() / 1000) - 3600 })).error, "failed");
  tokenStatus = 400;
  assert.equal((await signInWithGoogle("badcode@gmail.com")).error, "failed");
  for (const e of ["notverified@gmail.com", "otherapp@gmail.com", "fake@gmail.com", "old@gmail.com", "badcode@gmail.com"]) assert.equal(usersWithEmail(e).length, 0);
});

test("not configured: the button returns to sign-in saying Google isn't available", async () => {
  const id = process.env.GOOGLE_CLIENT_ID;
  delete process.env.GOOGLE_CLIENT_ID;
  try {
    const r = await get("/api/auth/google");
    assert.equal(r.status, 302);
    assert.equal(r.headers.get("location"), "/?google_error=unavailable");
  } finally {
    process.env.GOOGLE_CLIENT_ID = id;
  }
});

test("a Google user and passwords: login explains, change-password explains, forgot-password lets them set one", async () => {
  const g = await signInWithGoogle("nopass@gmail.com");
  // password login: a clear answer, not a crash
  const login = await post("/api/auth/login", { email: "nopass@gmail.com", password: "anything123" });
  assert.equal(login.status, 401);
  assert.match(login.body.error, /This account signs in with Google\. Use "Continue with Google", or choose "Forgot password\?" to set a password\./);
  // change password while signed in: explains how to add one
  const change = await post("/api/auth/change-password", { currentPassword: "x", newPassword: "NewPassword1!" }, g.token);
  assert.equal(change.status, 400);
  assert.equal(change.body.code, "NO_PASSWORD");
  assert.match(change.body.error, /signs in with Google and has no password yet/);
  // forgot password: the usual answer, and an email that offers to set a password
  sentEmails.length = 0;
  const forgot = await post("/api/auth/forgot-password", { email: "nopass@gmail.com" });
  assert.equal(forgot.status, 200);
  assert.equal(sentEmails.length, 1);
  assert.equal(sentEmails[0].subject, "Set a password for your CleverCut account");
  assert.match(sentEmails[0].text, /signs in with Google, so it has no password yet/);
  const token = new URL(sentEmails[0].text.match(/https:\/\/clevercut\.test\/reset-password\?token=\S+/)[0]).searchParams.get("token");
  const reset = await post("/api/auth/reset-password", { token, password: "MyNewPassword1!" });
  assert.equal(reset.status, 200, JSON.stringify(reset.body));
  assert.equal(reset.body.user.id, g.user.id);
  // now both work, on the same account
  const pw = await post("/api/auth/login", { email: "nopass@gmail.com", password: "MyNewPassword1!" });
  assert.equal(pw.status, 200);
  assert.equal(pw.body.user.id, g.user.id);
  const again = await signInWithGoogle("nopass@gmail.com");
  assert.equal(again.user.id, g.user.id);
  // a password account still gets the usual reset email
  sentEmails.length = 0;
  await db.createUser({ email: "haspass@shop.in", password: "Password123!" });
  await post("/api/auth/forgot-password", { email: "haspass@shop.in" });
  assert.equal(sentEmails[0].subject, "Reset your CleverCut password");
});

test("email and password sign-in is unchanged", async () => {
  await db.createUser({ email: "plain@shop.in", password: "Password123!", name: "Plain" });
  assert.equal((await post("/api/auth/login", { email: "plain@shop.in", password: "wrong-one" })).body.error, "Incorrect password. Please try again.");
  assert.equal((await post("/api/auth/login", { email: "nobody@shop.in", password: "x" })).body.error, "No account found with this email.");
  const ok = await post("/api/auth/login", { email: "plain@shop.in", password: "Password123!" });
  assert.equal(ok.status, 200);
  assert.ok(ok.body.token);
});

test("the browser code never holds the secret or exchanges the code, and the buttons are real", () => {
  const read = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
  const src = ["src/App.jsx", "src/utils/googleSignIn.js", "src/components/v2/AuthModal.jsx", "src/components/v2/AuthScreen.jsx"].map(read).join("\n");
  assert.ok(!/GOOGLE_CLIENT_SECRET|client_secret|oauth2\.googleapis\.com/.test(src));
  assert.ok(!/coming soon|googleNotice/i.test(src), "no placeholder left");
  assert.ok(read("src/utils/googleSignIn.js").includes("window.location.assign(GOOGLE_SIGN_IN_URL)"));
  for (const f of ["src/components/v2/AuthModal.jsx", "src/components/v2/AuthScreen.jsx"]) assert.ok(read(f).includes("startGoogleSignIn()"), f);
  const appSrc = read("src/App.jsx");
  assert.ok(appSrc.includes("fetch('/api/auth/google/exchange'") && appSrc.includes("googleSignInErrorMessage(GOOGLE_RETURN.error)"));
  assert.equal(googleAuth.CALLBACK_PATH, "/api/auth/google/callback");
  assert.ok(read("server.js").includes("app.get(googleAuth.CALLBACK_PATH"));
});
