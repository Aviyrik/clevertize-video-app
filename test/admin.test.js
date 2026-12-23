// The admin page's API (engine/admin.js): invisible to everyone but the listed admins, right numbers, blocks that
// hold at every way in, and invite codes. Set TEST_DATABASE_URL to an empty local database to run it on Postgres.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "admin-"));
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || "";
process.env.ANTHROPIC_API_KEY = "test";
process.env.MAGNIFIC_API_KEY = "test";
process.env.FESTIVAL_LIVE = "off";
process.env.ADMIN_EMAILS = "Owner@admin.example, unverified@admin.example";
process.env.CREDITS_ENABLED = "true";
process.env.FREE_CREDITS = "0";
process.env.VIDEO_COST_RUPEES = "400";
process.env.EMAIL_VERIFICATION_REQUIRED = "false";
const PG = process.env.TEST_DATABASE_URL;

const { app } = require("../server");
const db = require("../engine/db");
let base, server, owner;
const sql = async (q, args) => { const { Client } = require("pg"); const c = new Client({ connectionString: PG }); await c.connect(); await c.query(q, args); await c.end(); };
const editFile = (name, fn) => { const f = path.join(process.env.DATA_DIR, name); const v = JSON.parse(fs.readFileSync(f, "utf8")); fn(v); fs.writeFileSync(f, JSON.stringify(v)); };
const newUser = async (email, verified = true) => {
  const user = await db.createUser({ email, password: "password123", name: email.split("@")[0] });
  if (verified) await (PG ? sql("UPDATE users SET email_verified = TRUE WHERE id = $1", [user.id]) : editFile("users.json", (l) => { l.find((u) => u.id === user.id).emailVerified = true; }));
  return { user, token: await db.createSession(user.id) };
};
const age = (runId, ms) => { const at = new Date(Date.now() - ms).toISOString(); return PG ? sql("UPDATE video_runs SET created_at = $2 WHERE run_id = $1", [runId, at]) : editFile("video_runs.json", (l) => { l.find((r) => r.runId === runId).createdAt = at; }); };
const call = async (method, p, token, body) => {
  const res = await fetch(base + p, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const asOwner = (method, p, body) => call(method, `/api/admin${p}`, owner.token, body);

// The page's address needs the built app; make a minimal one if it hasn't been built (as in routing_404.test.js)
const DIST_INDEX = path.join(__dirname, "..", "dist", "index.html");
let createdDist = false;
test.before(async () => {
  if (!fs.existsSync(DIST_INDEX)) {
    fs.mkdirSync(path.dirname(DIST_INDEX), { recursive: true });
    fs.writeFileSync(DIST_INDEX, '<!doctype html><html><body><div id="root"></div></body></html>');
    createdDist = true;
  }
  await new Promise((r) => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); });
  owner = await newUser("owner@admin.example");
});
test.after(() => { server.close(); if (createdDist) fs.unlinkSync(DIST_INDEX); if (PG) setTimeout(() => process.exit(), 100); });

test("only a listed admin with a verified email gets in; everyone else is told nothing is here", async () => {
  const other = await newUser("someone@shop.example");
  const unverified = await newUser("unverified@admin.example", false);
  const paths = [["GET", "/overview"], ["GET", "/accounts"], ["GET", "/videos"], ["GET", "/codes"], ["GET", "/feedback"], ["GET", "/log"], ["POST", "/codes"], ["POST", "/setup"], ["GET", "/settings"], ["POST", "/settings"], ["GET", "/admins"], ["POST", "/admins"], ["POST", "/admins/remove"], ["POST", "/invites"], ["POST", `/accounts/${other.user.id}/codes/CLEVER-1`], ["POST", `/accounts/${owner.user.id}/block`], ["POST", `/accounts/${other.user.id}/credits`]];
  for (const [m, p] of paths) {
    const body = m === "POST" ? { howMany: 1, credits: 1, amount: 5 } : undefined;
    assert.equal((await call(m, `/api/admin${p}`, null, body)).status, 401, p);
    assert.equal((await call(m, `/api/admin${p}`, other.token, body)).status, 404, p);
    assert.equal((await call(m, `/api/admin${p}`, unverified.token, body)).status, 404, p);
  }
  // the Admin link inside the app: each person is told about themselves only
  assert.equal((await call("GET", "/api/auth/access", null)).status, 401);
  for (const [who, admin] of [[owner, true], [other, false], [unverified, false]]) assert.deepEqual((await call("GET", "/api/auth/access", who.token)).body, { admin });
  assert.equal((await asOwner("GET", "/overview")).status, 200);
  const list = process.env.ADMIN_EMAILS;
  process.env.ADMIN_EMAILS = "";
  assert.equal((await asOwner("GET", "/overview")).status, 404, "no list, no admins");
  process.env.ADMIN_EMAILS = list;
});

test("a service problem reaches the admin page with its cause, and closes itself when the service works again", { skip: Boolean(PG) }, async () => {
  const alerts = require("../engine/providerAlerts");
  alerts.reportProviderIssue({ provider: "script", kind: "credits", message: "Your credit balance is too low" });
  alerts.reportProviderIssue({ provider: "video", kind: "network", message: "fetch failed" });
  await new Promise((r) => setTimeout(r, 200));
  let list = (await asOwner("GET", "/alerts")).body.alerts;
  const credits = list.find((a) => a.provider === "script");
  assert.equal(credits.kind, "credits");
  assert.match(credits.message, /balance is too low/);
  assert.match(credits.link, /^https:/);
  assert.ok(credits.whatToDo);
  assert.equal(credits.fixedAt || null, null);
  alerts.markProviderHealthy("script", { working: true });
  await new Promise((r) => setTimeout(r, 200));
  assert.equal((await asOwner("POST", `/alerts/${list.find((a) => a.provider === "video").id}/fixed`)).status, 200);
  list = (await asOwner("GET", "/alerts")).body.alerts;
  assert.ok(list.every((a) => a.fixedAt), "one closed by itself, one by the admin");
  const other = await newUser("nosy@shop.example");
  assert.equal((await call("GET", "/api/admin/alerts", other.token)).status, 404);
});

test("before the setup the numbers still show; the setup button makes the tables", { skip: !PG }, async () => {
  assert.equal((await asOwner("GET", "/overview")).body.settings.setupDone, false);
  assert.equal((await asOwner("GET", "/accounts")).status, 200);
  assert.equal((await asOwner("GET", "/codes")).body.setupNeeded, true);
  assert.equal((await asOwner("POST", "/codes", { howMany: 1, credits: 1 })).status, 409);
  assert.equal((await asOwner("POST", "/setup")).status, 200);
  assert.equal((await asOwner("POST", "/setup")).status, 200, "pressing it again is harmless");
  assert.equal((await asOwner("GET", "/overview")).body.settings.setupDone, true);
});

test("accounts and overview count videos, failures and stuck renders", async () => {
  const { user } = await newUser("busy@shop.example");
  for (const n of [1, 2, 3, 4, 5]) await db.saveVideoRun(`adm_${n}`, user.id, { status: "PENDING" });
  await db.updateVideoRun("adm_1", { status: "COMPLETED", videoUrl: "https://cdn.example.com/1.mp4" });
  await db.updateVideoRun("adm_2", { status: "FAILED" });
  await age("adm_3", 2 * 60 * 60 * 1000);
  await db.updateVideoRun("adm_5", { status: "FAILED" });
  await age("adm_5", 9 * 24 * 60 * 60 * 1000);
  const a = (await asOwner("GET", "/accounts")).body.accounts.find((x) => x.id === user.id);
  assert.deepEqual([a.videos, a.failed, a.failedThisWeek, a.stuck, a.hasIssue], [1, 2, 1, 1, true]);
  assert.equal(JSON.stringify(a).includes("password"), false);
  const o = (await asOwner("GET", "/overview")).body;
  assert.deepEqual([o.videos.total, o.videos.failedThisWeek, o.videos.stuck, o.videos.making, o.cost.total], [3, 1, 1, 1, 1200]);
  assert.equal(o.accounts.withIssues, 1);
  const videos = (await asOwner("GET", "/videos")).body.videos;
  assert.deepEqual(videos.filter((v) => v.email === "busy@shop.example").map((v) => v.state).sort(), ["failed", "failed", "making", "ready", "stuck"]);
  assert.equal(JSON.stringify(videos).includes("cdn.example.com"), false, "no links to people's videos");
});

test("a blocked account is signed out and can't come back until unblocked", async () => {
  const { user, token } = await newUser("trouble@shop.example");
  assert.equal((await asOwner("POST", `/accounts/${user.id}/block`, { reason: "Spam" })).status, 200);
  assert.equal((await call("GET", "/api/auth/me", token)).status, 401);
  const login = () => call("POST", "/api/auth/login", null, { email: "trouble@shop.example", password: "password123" });
  const refused = await login();
  assert.deepEqual([refused.status, refused.body.code], [403, "ACCOUNT_BLOCKED"]);
  assert.match(refused.body.error, /has been blocked/);
  await assert.rejects(db.createSession(user.id), { code: "ACCOUNT_BLOCKED" }, "Google, email links and password resets use the same door");
  assert.equal((await asOwner("GET", "/accounts")).body.accounts.find((a) => a.id === user.id).blocked.why, "Spam");
  assert.equal((await asOwner("POST", `/accounts/${user.id}/unblock`)).status, 200);
  assert.equal((await login()).status, 200);
  assert.equal((await asOwner("POST", `/accounts/${owner.user.id}/block`)).status, 400, "an admin can't lock themselves out");
  assert.equal((await asOwner("POST", "/accounts/nobody/block")).status, 404);
});

test("codes are made, used, stopped and activated from the page", async () => {
  const made = await asOwner("POST", "/codes", { howMany: 100, credits: 50, maxUses: 9, note: "Soft launch" });
  assert.equal(new Set(made.body.codes).size, 100);
  const [first, second] = made.body.codes;
  const { token } = await newUser("tester@shop.example");
  const use = (code) => call("POST", "/api/credits/redeem", token, { code });
  assert.equal((await use(first)).body.balance, 2, "always 2 videos, whatever was asked for");
  assert.equal((await asOwner("POST", `/codes/${second}/active`, { active: false })).status, 200);
  assert.equal((await use(second)).status, 404);
  assert.equal((await asOwner("POST", `/codes/${second}/active`, { active: true })).status, 200);
  assert.equal((await use(second)).body.balance, 4);
  const { codes } = (await asOwner("GET", "/codes")).body;
  assert.equal(codes.length, 100);
  assert.ok(codes.every((c) => c.credits === 2 && c.maxUses === 1));
  const late = await newUser("late@shop.example");
  assert.equal((await call("POST", "/api/credits/redeem", late.token, { code: first })).body.code, "PROMO_USED_UP");
  assert.deepEqual(codes.find((c) => c.code === first).usedBy.map((u) => u.email), ["tester@shop.example"]);
  for (const wrong of [{ howMany: 0, credits: 1 }, { howMany: 5000, credits: 1 }, { howMany: "lots" }, { howMany: 1, credits: 1, expires: "2020-01-01" }, { howMany: 1, credits: 1, expires: "soon" }]) {
    const r = await asOwner("POST", "/codes", wrong);
    assert.equal(r.status, 400, JSON.stringify(wrong));
    assert.match(r.body.error, /must be/);
  }
  assert.equal((await asOwner("POST", "/codes/NOPE-123/active", { active: false })).status, 404);
});

test("credits can be given to an account, within reason", async () => {
  const { user, token } = await newUser("lucky@shop.example");
  assert.equal((await asOwner("POST", `/accounts/${user.id}/credits`, { amount: 5, note: "Sorry about the failed video" })).body.credits, 5);
  for (const amount of [0, -3, 1.5, 99999, "x"]) assert.equal((await asOwner("POST", `/accounts/${user.id}/credits`, { amount })).status, 400);
  assert.equal((await call("GET", "/api/credits", token)).body.history[0].note, "Sorry about the failed video");
});

test("a code on someone's account can be switched off and on; credits already spent stay spent", async () => {
  const { user, token } = await newUser("switch@shop.example");
  const [code] = (await asOwner("POST", "/codes", { howMany: 1 })).body.codes;
  const flip = (on) => asOwner("POST", `/accounts/${user.id}/codes/${code}`, { on });
  const balance = () => db.getCreditBalance(user.id);
  assert.equal((await flip(false)).status, 404, "not used yet");
  await call("POST", "/api/credits/redeem", token, { code });
  assert.equal((await db.holdCredits({ userId: user.id, amount: 1, ref: "switch-hold" })).ok, true);
  assert.equal((await flip(false)).body.amount, 1, "2 given, 1 spent");
  assert.equal(await balance(), 0);
  await Promise.all([flip(false), flip(false)]);
  assert.equal(await balance(), 0, "off twice takes nothing more");
  assert.deepEqual((await asOwner("GET", "/accounts")).body.accounts.find((a) => a.id === user.id).codes.map((c) => [c.code, c.credits, c.off]), [[code, 2, true]]);
  assert.equal((await call("POST", "/api/credits/redeem", token, { code })).body.code, "PROMO_ALREADY_USED", "it can't be added again to get round it");
  await Promise.all([flip(true), flip(true), flip(true)]);
  assert.equal(await balance(), 1, "exactly what was taken comes back, once");
  await flip(false); await flip(true); await flip(false);
  assert.equal(await balance(), 0);
});

test("invites: everyone gets their own code; emails go out with it; a failed email is reported", async () => {
  const email = require("../engine/email");
  const outbox = [];
  email.setCustomResendClient({ emails: { send: async (m) => { if (m.to.startsWith("bounce")) return { error: { message: "rejected" } }; outbox.push(m); return { data: { id: "x" } }; } } });
  try {
    const r = await asOwner("POST", "/invites", { channel: "email", credits: 2, message: "Hi {name}, try <b>this</b>", people: [{ name: "Asha", to: "asha@friends.example" }, { to: "bounce@friends.example" }] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const [asha, bounced] = r.body.invites;
    assert.deepEqual([asha.sent, bounced.sent], [true, false]);
    assert.notEqual(asha.code, bounced.code);
    assert.match(asha.link, new RegExp(`/\\?invite=${asha.code}$`));
    assert.equal(outbox.length, 1);
    assert.equal(outbox[0].replyTo, "owner@admin.example");
    assert.ok(outbox[0].html.includes(asha.code) && outbox[0].html.includes(asha.link) && outbox[0].html.includes("Hi Asha, try &lt;b&gt;this"), "the message is text, not HTML");
    const { token } = await newUser("asha@friends.example");
    assert.equal((await call("POST", "/api/credits/redeem", token, { code: asha.code })).body.balance, 2);
    const row = (await asOwner("GET", "/codes")).body.codes.find((c) => c.code === asha.code);
    assert.deepEqual([row.sentTo, row.usedBy[0].email], ["asha@friends.example", "asha@friends.example"]);
    const before = (await asOwner("GET", "/codes")).body.codes.length;
    for (const people of [[], [{ to: "not an email" }], [{ to: "a@b.example" }, { to: "A@b.example" }], Array.from({ length: 51 }, (_, i) => ({ to: `p${i}@b.example` }))]) {
      assert.equal((await asOwner("POST", "/invites", { channel: "email", credits: 1, message: "Hi", people })).status, 400);
    }
    assert.equal((await asOwner("GET", "/codes")).body.codes.length, before, "a refused list makes no codes");
    assert.equal(outbox.length, 1);
    const link = await asOwner("POST", "/invites", { channel: "link", credits: 1, people: [{ name: "Ravi", to: "+919876543210" }] });
    assert.equal(link.body.invites[0].sent, false);
    assert.equal(outbox.length, 1, "making a link sends nothing");
  } finally { email.resetCustomResendClient(); }
});

test("main admins can add and remove admins; added admins can do the rest, but not that", async () => {
  const helper = await newUser("helper@admin.example");
  const asHelper = (method, p, body) => call(method, `/api/admin${p}`, helper.token, body);
  assert.equal((await asHelper("GET", "/overview")).status, 404);
  assert.equal((await asOwner("POST", "/admins", { email: " Helper@Admin.example " })).status, 200);
  assert.equal((await asOwner("POST", "/admins", { email: "helper@admin.example" })).status, 400, "already one");
  assert.equal((await asOwner("POST", "/admins", { email: "helper" })).status, 400);
  assert.equal((await asOwner("POST", "/admins", { email: "later@admin.example" })).status, 200, "before they have an account");
  assert.equal((await asHelper("GET", "/overview")).body.admin.main, false);
  assert.equal((await asHelper("POST", "/codes", { howMany: 1, credits: 1 })).status, 200);
  assert.equal((await asHelper("POST", "/admins", { email: "friend@admin.example" })).status, 403);
  assert.equal((await asHelper("POST", "/admins/remove", { email: "owner@admin.example" })).status, 403);
  assert.equal((await asHelper("POST", `/accounts/${owner.user.id}/block`)).status, 400);
  assert.equal((await asOwner("POST", `/accounts/${helper.user.id}/block`)).status, 400, "remove access first");
  const later = await newUser("later@admin.example", false);
  assert.equal((await call("GET", "/api/admin/overview", later.token)).status, 404, "not until the email is verified");
  const { admins, canChange } = (await asOwner("GET", "/admins")).body;
  assert.equal(canChange, true);
  assert.deepEqual(admins.map((a) => [a.email, a.main, a.state]), [["owner@admin.example", true, "ready"], ["unverified@admin.example", true, "unverified"], ["helper@admin.example", false, "ready"], ["later@admin.example", false, "unverified"]]);
  assert.equal((await asOwner("POST", "/admins/remove", { email: "owner@admin.example" })).status, 400);
  const list = process.env.ADMIN_EMAILS;
  process.env.ADMIN_EMAILS = "";
  assert.equal((await asHelper("GET", "/overview")).status, 404, "emptying ADMIN_EMAILS shuts the page for everyone");
  process.env.ADMIN_EMAILS = list;
  assert.equal((await asOwner("POST", "/admins/remove", { email: "helper@admin.example" })).status, 200);
  assert.equal((await asHelper("GET", "/overview")).status, 404, "at once, without signing out");
  assert.equal((await asOwner("POST", `/accounts/${helper.user.id}/block`)).status, 200);
});

test("settings are changed on the page and work at once", async () => {
  const get = async () => (await asOwner("GET", "/settings")).body.settings;
  const start = await get();
  assert.deepEqual([start.dailyLimit, start.totalDailyLimit, start.creditsOn, start.freeCredits, start.prices], [null, null, true, 0, { 15: 1, 20: 1, 30: 1 }]);
  const save = (part, as = owner.token) => call("POST", "/api/admin/settings", as, { ...start, ...part });
  const { token } = await newUser("setter@shop.example");
  const summary = async () => (await call("GET", "/api/credits", token)).body;
  try {
    assert.equal((await save({ freeCredits: 7, prices: { 15: 2, 20: 3, 30: 4 }, dailyLimit: "5" })).status, 200);
    assert.equal((await summary()).balance, 7);
    assert.deepEqual((await summary()).prices, [{ seconds: 15, credits: 2 }, { seconds: 20, credits: 3 }, { seconds: 30, credits: 4 }]);
    assert.equal((await get()).dailyLimit, 5);
    assert.deepEqual(await db.getAppSettings().then((s) => [s.FREE_CREDITS, s.DAILY_VIDEO_LIMIT]), ["7", "5"], "saved, so a restart keeps them");

    await save({ videosPaused: true });
    const paused = await call("POST", "/api/run", token, { scenes: ["A shop."], businessName: "X", productName: "Y" });
    assert.equal(paused.status, 429);
    assert.match(paused.body.error, /paused/);

    await save({ unlimitedEmails: ["setter@shop.example", "@team.example"] });
    assert.equal((await summary()).unlimited, true);
    await save({ creditsOn: false });
    assert.deepEqual(await summary(), { enabled: false });

    const before = await get();
    for (const wrong of [{ dailyLimit: -1 }, { dailyLimit: "lots" }, { totalDailyLimit: 1.5 }, { freeCredits: "many" }, { prices: { 15: 0, 20: 1, 30: 1 } }, { prices: {} }, { creditsOn: "yes" }, { unlimitedEmails: ["everyone"] }, { unlimitedEmails: ["@"] }]) {
      assert.equal((await save(wrong)).status, 400, JSON.stringify(wrong));
    }
    assert.deepEqual(await get(), before, "a refused change changes nothing");

    const helper = await newUser("viewer@admin.example");
    await asOwner("POST", "/admins", { email: "viewer@admin.example" });
    assert.equal((await call("GET", "/api/admin/settings", helper.token)).body.canChange, false);
    assert.equal((await save({ dailyLimit: 999 }, helper.token)).status, 403);
  } finally { assert.equal((await save({})).status, 200); }
  assert.deepEqual(await get(), start);
  assert.match((await asOwner("GET", "/log")).body.log.map((l) => l.detail).join("\n"), /videos per person: no limit → 5/);
});

test("every change is in the log, with who did it", async () => {
  const { log } = (await asOwner("GET", "/log")).body;
  for (const [action, target] of [["Blocked", "trouble@shop.example"], ["Unblocked", "trouble@shop.example"], ["Made 100 codes", ""], ["Gave admin access", "helper@admin.example"], ["Removed admin access", "helper@admin.example"], ["Gave 5 credits", "lucky@shop.example"]]) {
    assert.ok(log.some((l) => l.action === action && l.target === target && l.by === "owner@admin.example"), action);
  }
  assert.equal(log.find((l) => l.action === "Blocked" && l.target === "trouble@shop.example").detail, "Spam");
  assert.equal(log.filter((l) => /a code$/.test(l.action)).length, 2);
});

test("from outside, the page's address looks like any address that doesn't exist", async () => {
  const routes = require("../src/utils/appRoutes.js");
  assert.equal(routes.isAdminPath("/admin/"), true);
  assert.equal(routes.isKnownAppPath("/admin"), false);
  const seen = async (p) => {
    const res = await fetch(`${base}${p}`);
    const headers = Object.fromEntries([...res.headers].filter(([k]) => k !== "date"));
    return { status: res.status, headers, body: await res.text() };
  };
  const page = await seen("/admin");
  assert.equal(page.status, 404);
  assert.equal(page.headers["x-robots-tag"], "noindex");
  assert.deepEqual(page, await seen("/no-such-page"));
  const src = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
  assert.ok(!/type="password"/.test(src("src/admin/AdminApp.jsx") + src("src/admin/AdminGate.jsx")), "no sign-in form of its own");
  assert.ok(src("src/admin/AdminGate.jsx").includes("NotFoundScreen"));
});

test("the Credits page exists only while credits are on", async () => {
  const status = async () => (await fetch(`${base}/credits`)).status;
  assert.equal(await status(), 200);
  const current = (await asOwner("GET", "/settings")).body.settings;
  await asOwner("POST", "/settings", { ...current, creditsOn: false });
  try { assert.equal(await status(), 404); } finally { await asOwner("POST", "/settings", current); }
});
