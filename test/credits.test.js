// Credits (engine/credits.js): nobody spends what they don't have, nobody is charged for a video they didn't get, and
// nothing counts twice. Runs on the file store; set TEST_DATABASE_URL to an empty local database to run it on Postgres.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "credits-"));
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || "";
process.env.ANTHROPIC_API_KEY = "test";
process.env.MAGNIFIC_API_KEY = "test";
process.env.FESTIVAL_LIVE = "off";
process.env.TOTAL_DAILY_VIDEO_LIMIT = "1000";
process.env.DAILY_VIDEO_LIMIT = "1000";
process.env.UNLIMITED_VIDEO_EMAILS = "boss@team.example";
process.env.CREDITS_ENABLED = "true";
process.env.FREE_CREDITS = "2";
process.env.VIDEO_CREDIT_COST = "1";

const provider = { started: 0, failStart: false, status: {} };
const realFetch = global.fetch;
global.fetch = async (url, opts = {}) => {
  const u = String(url);
  const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json" } });
  if (u.includes("/flows/runs/")) return json(provider.status[u.split("/flows/runs/")[1]] || { status: "RUNNING" });
  if (/\/flows\/[^/]+\/run$/.test(u)) return provider.failStart ? json({ message: "bad input" }, 400) : json({ id: `run_${++provider.started}` });
  if (u.includes("api.magnific.com/")) return json({ inputs: ["scenes", "character 1", "character 2", "setting"].map((label) => ({ id: label.replace(/ /g, "_"), label })) });
  return realFetch(url, opts);
};

const { app } = require("../server");
const db = require("../engine/db");
const credits = require("../engine/credits");
const magnific = require("../engine/magnific");
const { userFacingMessage, leakKind } = require("../src/utils/brandSafeText");

let base, server;
test.before(async () => {
  await db.createCreditsTable();
  await new Promise((r) => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); });
});
test.after(() => { server.close(); if (process.env.TEST_DATABASE_URL) setTimeout(() => process.exit(), 100); });

const newUser = async (name, { verified = true } = {}) => {
  const user = await db.createUser({ email: `${name}@credits.example`, password: "password123", name });
  if (verified) await verify(user.id);
  return { user, token: await db.createSession(user.id) };
};
async function verify(id) {
  if (process.env.TEST_DATABASE_URL) {
    const { Client } = require("pg");
    const c = new Client({ connectionString: process.env.TEST_DATABASE_URL });
    await c.connect();
    await c.query("UPDATE users SET email_verified = TRUE WHERE id = $1", [id]);
    return c.end();
  }
  const file = path.join(process.env.DATA_DIR, "users.json");
  const users = JSON.parse(fs.readFileSync(file, "utf8"));
  users.find((u) => u.id === id).emailVerified = true;
  fs.writeFileSync(file, JSON.stringify(users));
}
const api = async (method, p, token, body) => {
  const res = await realFetch(base + p, { method, headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: res.status, body: await res.json() };
};
let asked = 0; // a different video each time: the same one twice in a row counts as a double click
const render = (token, scenes = 4) => api("POST", "/api/run", token, { scenes: Array.from({ length: scenes }, (_, i) => `A shopkeeper opens box ${i + 1} of sweets.`), businessName: "Kanti Sweets", brief: `Video ${++asked}`, productName: "Diwali box" });
const balance = async (token) => (await api("GET", "/api/credits", token)).body.balance;

test("free credits come once, a video costs one, and running out stops the render with a clear message", async () => {
  const { token } = await newUser("basic");
  assert.equal(await balance(token), 2);
  assert.equal(await balance(token), 2, "looking again adds nothing");
  assert.equal((await render(token)).status, 200);
  assert.equal((await render(token)).status, 200);
  const before = provider.started;
  const over = await render(token);
  assert.equal(over.status, 402);
  assert.equal(over.body.code, "NOT_ENOUGH_CREDITS");
  assert.equal(over.body.error, "This video needs 1 CleverCut credit and you have 0. Your script is saved. Have an invite code? Add it on the Credits page.");
  assert.equal(userFacingMessage(over.body.error), over.body.error, "the app shows it as it is");
  assert.equal(provider.started, before, "nothing was spent");
  const { history } = (await api("GET", "/api/credits", token)).body;
  assert.deepEqual(history.map((h) => h.amount).sort(), [-1, -1, 2]);
});

test("the message filter still hides a provider's credit problems", () => {
  assert.equal(leakKind("Your credit balance is too low"), "outage");
  assert.equal(leakKind("This video needs 1 CleverCut credit and you have 0. Your script is saved. HTTP 402 credit balance"), "outage");
});

test("ten clicks at the same moment can't spend more than the balance", async () => {
  const { token } = await newUser("burst");
  const results = await Promise.all(Array.from({ length: 10 }, () => render(token)));
  assert.equal(results.filter((r) => r.status === 200).length, 2);
  assert.equal(await balance(token), 0);
});

test("a render that doesn't start, or fails, gives the credit back once", async () => {
  const { token } = await newUser("refund");
  provider.failStart = true;
  assert.notEqual((await render(token)).status, 200);
  provider.failStart = false;
  assert.equal(await balance(token), 2);
  const { runId } = (await render(token)).body;
  assert.equal(await balance(token), 1);
  provider.status[runId] = { status: "FAILED" };
  await Promise.all([1, 2, 3].map(() => api("GET", `/api/status/${runId}`, token)));
  assert.equal(await balance(token), 2);
});

test("a delivered video stays paid, whatever is reported later", async () => {
  const { token } = await newUser("delivered");
  const { runId } = (await render(token)).body;
  provider.status[runId] = { status: "COMPLETED", video: `https://cdn.example.com/${runId}.mp4` };
  await api("GET", `/api/status/${runId}`, token);
  provider.status[runId] = { status: "FAILED" };
  await api("GET", `/api/status/${runId}`, token);
  assert.equal(await balance(token), 1);
});

test("the sweep settles renders nobody is watching", async () => {
  const { user, token } = await newUser("sweep");
  await db.addCredits({ userId: user.id, kind: "grant", amount: 2, ref: "sweep-grant" });
  const [failed, arrived, slow] = [(await render(token)).body.runId, (await render(token)).body.runId, (await render(token)).body.runId];
  await credits.hold(await db.getUserBySessionToken(token), 4); // the server stopped before this one started
  assert.equal(await balance(token), 0);
  provider.status[failed] = { status: "FAILED" };
  provider.status[arrived] = { status: "COMPLETED", video: `https://cdn.example.com/${arrived}.mp4` };
  const at = (minutes) => credits.sweep(magnific.runStatus, Date.now() + minutes * 60 * 1000);
  await at(5);
  assert.equal(await balance(token), 1, "the failed one came back");
  assert.equal((await db.getVideoRun(arrived)).videoUrl, `https://cdn.example.com/${arrived}.mp4`);
  await at(20);
  assert.equal(await balance(token), 2, "the one that never started came back");
  await at(25 * 60);
  assert.equal(await balance(token), 3, "a render with no video after a day came back");
  await at(26 * 60);
  assert.equal(await balance(token), 3);
  assert.equal((await db.getVideoRun(slow)).status, "FAILED");
});

test("a purchase counts once however often it is reported", async () => {
  const { user, token } = await newUser("buyer");
  const buy = () => db.addCredits({ userId: user.id, kind: "purchase", amount: 10, ref: "pay_1" });
  const added = await Promise.all([buy(), buy(), buy()]);
  assert.equal(added.filter(Boolean).length, 1);
  assert.equal(await balance(token), 12);
});

test("no free credits before the email is verified; the team is never charged", async () => {
  const { token } = await newUser("unverified", { verified: false });
  assert.equal(await balance(token), 0);
  assert.equal((await render(token)).status, 402);
  const boss = { id: "boss", email: "boss@team.example", emailVerified: true };
  assert.equal(await credits.hold(boss, 4), null);
  assert.equal((await credits.summary(boss)).unlimited, true);
});

const redeem = (token, code) => api("POST", "/api/credits/redeem", token, { code });

test("a promo code: any casing, once per person, and never past its limit", async () => {
  await db.createPromoCode({ code: "SHOPS-2027", credits: 3, maxUses: 2 });
  const people = await Promise.all(["p1", "p2", "p3"].map((n) => newUser(n)));
  const first = await redeem(people[0].token, " shops-2027 ");
  assert.deepEqual([first.status, first.body.credits, first.body.balance], [200, 3, 5]);
  assert.equal(await balance(people[0].token), 5, "with the free credits");
  const again = await redeem(people[0].token, "SHOPS-2027");
  assert.deepEqual([again.status, again.body.code], [409, "PROMO_ALREADY_USED"]);
  assert.equal(await balance(people[0].token), 5);
  const rest = await Promise.all(people.slice(1).map((p) => redeem(p.token, "SHOPS-2027")));
  assert.deepEqual(rest.map((r) => r.status).sort(), [200, 409], "one place left, two people at once");
  assert.equal(rest.find((r) => r.status === 409).body.code, "PROMO_USED_UP");
  await db.deleteUser(people[0].user.id);
  assert.equal((await db.listPromoCodes()).find((c) => c.code === "SHOPS-2027").used, 2, "deleting an account doesn't free a place");
});

test("one person can add many different single-use codes; each works for one person only", async () => {
  const { spawnSync } = require("child_process");
  const env = { ...process.env, DATABASE_URL: process.env.TEST_DATABASE_URL || "" };
  const out = spawnSync(process.execPath, [path.join(__dirname, "../scripts/credits.js"), "code", "batch", "100", "--note", "Soft launch"], { env, encoding: "utf8" });
  assert.equal(out.status, 0, out.stderr);
  const list = out.stdout.match(/^CLEVER-[A-Z0-9]{6}$/gm);
  assert.equal(new Set(list).size, 100);
  const a = await newUser("collector");
  const b = await newUser("latecomer");
  for (const code of list.slice(0, 7)) assert.equal((await redeem(a.token, code)).status, 200);
  assert.equal(await balance(a.token), 16);
  assert.equal((await redeem(b.token, list[0])).body.code, "PROMO_USED_UP");
  assert.equal((await redeem(b.token, list[7])).status, 200);
});

test("the same person clicking many times gets a code's credits once", async () => {
  await db.createPromoCode({ code: "CLICKS-1", credits: 4, maxUses: 100 });
  const { token } = await newUser("clicks");
  const results = await Promise.all(Array.from({ length: 6 }, () => redeem(token, "CLICKS-1")));
  assert.equal(results.filter((r) => r.status === 200).length, 1);
  assert.equal(await balance(token), 6);
});

test("expired, stopped and unknown codes give nothing; the messages reach the user; guessing is slowed down", async () => {
  await db.createPromoCode({ code: "OLD-CODE", credits: 3, maxUses: 5, expiresAt: new Date(Date.now() - 1000).toISOString() });
  await db.createPromoCode({ code: "STOPPED-1", credits: 3, maxUses: 5 });
  await db.createPromoCode({ code: "REAL-ONE", credits: 3, maxUses: 5 });
  await db.setPromoCodeActive("STOPPED-1", false);
  const { token } = await newUser("guesser");
  const answers = [await redeem(token, "OLD-CODE"), await redeem(token, "STOPPED-1"), await redeem(token, "NOPE-1"), await redeem(token, "'; DROP--"), await redeem(token, ""), await redeem(token, "NOPE-2")];
  assert.deepEqual(answers.map((a) => a.body.code), ["PROMO_EXPIRED", ...Array(5).fill("PROMO_UNKNOWN")]);
  const blocked = await redeem(token, "REAL-ONE");
  assert.equal(blocked.status, 429);
  for (const a of [...answers, blocked]) assert.equal(userFacingMessage(a.body.error), a.body.error);
  assert.equal(await balance(token), 2);
});

test("a code needs a verified email", async () => {
  await db.createPromoCode({ code: "VERIFY-ME", credits: 3, maxUses: 5 });
  const { token } = await newUser("notyet", { verified: false });
  assert.equal((await redeem(token, "VERIFY-ME")).status, 403);
});

test("prices follow the scenes really rendered", () => {
  try {
    assert.deepEqual([3, 4, 6, 7, 13].map(credits.costOf), [1, 1, 1, 2, 3]);
    process.env.VIDEO_CREDIT_COST = "15:3, 20:4, 30:6";
    assert.deepEqual([1, 3, 4, 5, 6, 12].map(credits.costOf), [3, 3, 4, 6, 6, 12]);
    for (const bad of ["free", "0", "15:0", "-1"]) { process.env.VIDEO_CREDIT_COST = bad; assert.equal(credits.costOf(4), 1, bad); }
  } finally { process.env.VIDEO_CREDIT_COST = "1"; }
});

test("while credits are off, nothing is charged", async () => {
  const { user, token } = await newUser("off");
  process.env.CREDITS_ENABLED = "false";
  try {
    assert.deepEqual((await api("GET", "/api/credits", token)).body, { enabled: false });
    for (let i = 0; i < 3; i++) assert.equal((await render(token)).status, 200);
  } finally { process.env.CREDITS_ENABLED = "true"; }
  assert.equal(await db.getCreditBalance(user.id), 0);
});

test("deleting the account deletes its credit history", async () => {
  const { user } = await newUser("leaver");
  await db.addCredits({ userId: user.id, kind: "grant", amount: 5, ref: "leaver-grant" });
  await db.deleteUser(user.id);
  assert.equal(await db.getCreditBalance(user.id), 0);
});

test("with nothing set, credits are on and a new account starts with 0: no video until a code is added", async () => {
  const saved = [process.env.CREDITS_ENABLED, process.env.FREE_CREDITS];
  delete process.env.CREDITS_ENABLED;
  delete process.env.FREE_CREDITS;
  try {
    const { token } = await newUser("fresh");
    const mine = (await api("GET", "/api/credits", token)).body;
    assert.deepEqual([mine.enabled, mine.balance, mine.history], [true, 0, []]);
    const before = provider.started;
    const refused = await render(token);
    assert.deepEqual([refused.status, refused.body.code], [402, "NOT_ENOUGH_CREDITS"]);
    assert.equal(provider.started, before, "nothing was spent");
    const [code] = await credits.createCodes({});
    assert.equal((await api("POST", "/api/credits/redeem", token, { code })).body.balance, 2);
    assert.equal((await render(token)).status, 200);
    assert.equal(await balance(token), 1);
    assert.equal((await render(token)).status, 200);
    assert.equal(await balance(token), 0, "2 videos, then nothing is left");
    assert.equal((await render(token)).status, 402);
    assert.equal((await api("POST", "/api/credits/redeem", token, { code })).body.code, "PROMO_ALREADY_USED");
  } finally { [process.env.CREDITS_ENABLED, process.env.FREE_CREDITS] = saved; }
});
