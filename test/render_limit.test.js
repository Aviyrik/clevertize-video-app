// Videos per user per day (engine/renderLimit.js): the limit holds even for clicks at the same moment, failed
// renders are given back, users don't affect each other, and only verified team emails go without a limit.
process.env.CREDITS_ENABLED = "false"; // these videos are about something else; credits have their own tests
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "render-limit-"));
process.env.ANTHROPIC_API_KEY = "test";
process.env.MAGNIFIC_API_KEY = "test";
process.env.FESTIVAL_LIVE = "off";
process.env.DAILY_VIDEO_LIMIT = "3";
process.env.UNLIMITED_VIDEO_EMAILS = "boss@team.example, @agency.example";

const provider = { started: 0, failStart: false, runStatus: "RUNNING" };
const realFetch = global.fetch;
global.fetch = async (url, opts = {}) => {
  const u = String(url);
  const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json" } });
  if (u.includes("/flows/runs/")) return json({ status: provider.runStatus });
  if (/\/flows\/[^/]+\/run$/.test(u)) {
    if (provider.failStart) return json({ message: "bad input" }, 400);
    await new Promise((r) => setTimeout(r, 20));
    return json({ id: `run_${++provider.started}` });
  }
  if (u.includes("api.magnific.com/")) return json({ inputs: ["scenes", "character 1", "character 2", "setting"].map((label) => ({ id: label.replace(/ /g, "_"), label })) });
  return realFetch(url, opts);
};

const { app } = require("../server");
const db = require("../engine/db");
const renderLimit = require("../engine/renderLimit");
const { leakKind } = require("../src/utils/brandSafeText");

let base, server;
test.before(() => new Promise((r) => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); }));
test.after(() => server.close());

const newUser = async (email) => { const user = await db.createUser({ email, password: "password123", name: "T" }); return { user, token: await db.createSession(user.id) }; };
const headers = (token) => ({ "content-type": "application/json", authorization: `Bearer ${token}` });
let asked = 0; // a different video each time: the same one twice in a row counts as a double click
const render = async (token) => {
  const res = await realFetch(`${base}/api/run`, { method: "POST", headers: headers(token), body: JSON.stringify({ scenes: ["A shopkeeper opens a box of sweets."], businessName: "Kanti Sweets", productName: `Diwali box ${++asked}` }) });
  return { status: res.status, body: await res.json() };
};

test("three videos a day, then a plain message, and other users are not affected", async () => {
  const a = await newUser("a@limit.example");
  const b = await newUser("b@limit.example");
  for (let i = 0; i < 3; i++) assert.equal((await render(a.token)).status, 200);
  const before = provider.started;
  const over = await render(a.token);
  assert.equal(over.status, 429);
  assert.equal(over.body.code, "DAILY_VIDEO_LIMIT");
  assert.match(over.body.error, /3 videos for today.*after midnight/);
  assert.equal(leakKind(over.body.error), "", "the app shows this text as it is");
  assert.equal(provider.started, before, "nothing was spent");
  assert.equal((await render(b.token)).status, 200);
});

test("ten clicks at the same moment still start only three", async () => {
  const { token } = await newUser("burst@limit.example");
  const results = await Promise.all(Array.from({ length: 10 }, () => render(token)));
  assert.equal(results.filter((r) => r.status === 200).length, 3);
  assert.equal(results.filter((r) => r.status === 429).length, 7);
});

test("a render that fails, or never starts, is not counted", async () => {
  const { token } = await newUser("fail@limit.example");
  provider.failStart = true;
  for (let i = 0; i < 4; i++) assert.notEqual((await render(token)).status, 429);
  provider.failStart = false;
  const runs = [];
  for (let i = 0; i < 3; i++) runs.push((await render(token)).body.runId);
  assert.equal((await render(token)).status, 429);
  provider.runStatus = "FAILED";
  await realFetch(`${base}/api/status/${runs[0]}`, { headers: headers(token) });
  provider.runStatus = "RUNNING";
  assert.equal((await render(token)).status, 200);
  assert.equal((await render(token)).status, 429);
});

test("the team has no limit, but only with a verified email", async () => {
  assert.equal(renderLimit.isUnlimited({ email: "Boss@Team.example", emailVerified: true }), true);
  assert.equal(renderLimit.isUnlimited({ email: "anyone@agency.example", emailVerified: true }), true);
  assert.equal(renderLimit.isUnlimited({ email: "boss@team.example", emailVerified: false }), false);
  assert.equal(renderLimit.isUnlimited({ email: "x@notagency.example", emailVerified: true }), false);
  assert.equal(renderLimit.isUnlimited({ email: "x@agency.example.evil.com", emailVerified: true }), false);
});

test("the day starts at midnight in India; yesterday's videos don't count", async () => {
  assert.equal(renderLimit.startOfDayIST(Date.parse("2026-12-22T18:29:59Z")), "2026-12-21T18:30:00.000Z");
  assert.equal(renderLimit.startOfDayIST(Date.parse("2026-12-22T18:30:00Z")), "2026-12-22T18:30:00.000Z");
  const { user, token } = await newUser("yesterday@limit.example");
  for (let i = 0; i < 3; i++) await render(token);
  const file = path.join(process.env.DATA_DIR, "video_runs.json");
  const runs = JSON.parse(fs.readFileSync(file, "utf8"));
  for (const r of runs) if (r.userId === user.id) r.createdAt = new Date(Date.parse(renderLimit.startOfDayIST()) - 1000).toISOString();
  fs.writeFileSync(file, JSON.stringify(runs));
  assert.equal((await render(token)).status, 200);
});

test("the whole app stops at its own limit, even with many users at once; the team can still work", async () => {
  const used = await db.countVideoRunsSince(null, renderLimit.startOfDayIST());
  process.env.TOTAL_DAILY_VIDEO_LIMIT = String(used + 2);
  try {
    const people = await Promise.all(["t1", "t2", "t3", "t4", "t5"].map((n) => newUser(`${n}@limit.example`)));
    const results = await Promise.all(people.map((p) => render(p.token)));
    assert.equal(results.filter((r) => r.status === 200).length, 2);
    const refused = results.find((r) => r.status !== 200);
    assert.deepEqual([refused.status, refused.body.code], [503, "TOTAL_VIDEO_LIMIT"]);
    assert.equal(leakKind(refused.body.error), "");
    (await renderLimit.reserve({ id: "boss", email: "boss@team.example", emailVerified: true }, db.countVideoRunsSince))();
  } finally { delete process.env.TOTAL_DAILY_VIDEO_LIMIT; }
});

test("no limit until one is set: nothing is counted and nobody is refused", async () => {
  const { user, token } = await newUser("free@limit.example");
  delete process.env.DAILY_VIDEO_LIMIT;
  try {
    assert.deepEqual([renderLimit.dailyLimit(), renderLimit.totalDailyLimit()], [null, null]);
    for (let i = 0; i < 5; i++) assert.equal((await render(token)).status, 200);
    (await renderLimit.reserve(user, () => { throw new Error("counted"); }))();
  } finally { process.env.DAILY_VIDEO_LIMIT = "3"; }
});

test("the setting: 0 pauses rendering, nonsense falls back to 3", async () => {
  const { token } = await newUser("setting@limit.example");
  try {
    process.env.DAILY_VIDEO_LIMIT = "0";
    assert.match((await render(token)).body.error, /paused/);
    process.env.DAILY_VIDEO_LIMIT = "lots";
    assert.equal(renderLimit.dailyLimit(), 3);
  } finally { process.env.DAILY_VIDEO_LIMIT = "3"; }
});
