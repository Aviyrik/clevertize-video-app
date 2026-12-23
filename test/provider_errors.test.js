// Provider failures, end to end: the real routes, with the script provider and the video provider mocked at the
// network layer. For each case — credits exhausted (both providers), a rate limit, a network timeout, a malformed
// answer — the user must get plain language (no vendor, no billing instructions, no internal wording), the server log
// must carry the real cause, and the team must be alerted.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "clevercut-provider-errors-"));
process.env.ANTHROPIC_API_KEY = "test-key";
process.env.MAGNIFIC_API_KEY = "test-key";
process.env.FESTIVAL_LIVE = "off";
process.env.RESEND_API_KEY = "re_test_alerts";
process.env.PROVIDER_ALERT_EMAIL_TO = "alerts@clevercut.test";
process.env.PROVIDER_ALERT_REPEAT_THRESHOLD = "3";

// ---- the providers, as each scenario needs them ----
let scenario = { script: "ok", video: "ok", status: "ok" };
let scriptCalls = 0;
const realFetch = global.fetch;
const json = (obj, status = 200, headers = {}) => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json", ...headers } });
const UNDERSTANDING = {
  business_understanding: "A family sweet shop in Pune", campaign_objective: "Diwali box orders", target_audience: "Families",
  core_communication: "Fresh sweets, made today", occasion_context: "Diwali", creative_guardrails: { dos: [], donts: [] },
  creative_opportunity: "The first box opened at home", assumptions: [], missing_information: [],
};
global.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u.startsWith("https://api.anthropic.com")) {
    scriptCalls++;
    if (typeof scenario.script === "function") return scenario.script(JSON.parse(opts.body), scriptCalls);
    switch (scenario.script) {
      case "credits":
        return json({ type: "error", error: { type: "invalid_request_error", message: "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits." } }, 400, { "request-id": "req_test_credits_123" });
      case "rate_limit":
        return json({ type: "error", error: { type: "rate_limit_error", message: "Number of request tokens has exceeded your per-minute rate limit" } }, 429, { "request-id": "req_test_rate_456" });
      case "timeout":
        throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
      case "network":
        throw new TypeError("fetch failed", { cause: Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" }) });
      case "malformed":
        return new Response("<html><body><h1>502 Bad Gateway</h1></body></html>", { status: 200, headers: { "content-type": "text/html" } });
      default:
        return json({ content: [{ type: "text", text: JSON.stringify(UNDERSTANDING) }], stop_reason: "end_turn" });
    }
  }
  if (u.includes("api.magnific.com/v1/ai/flows/runs/")) {
    if (scenario.status === "credits") return json({ status: "FAILED", error: { message: "Not enough credits to complete this run" } });
    if (scenario.status === "render_failed") return json({ status: "FAILED", error: "Node 4 failed: input image too small" });
    return json({ status: "IN_PROGRESS" });
  }
  if (u.endsWith("/run")) {
    if (scenario.video === "credits") return json({ message: "Insufficient credits to run this flow. Top up your balance." }, 402, { "x-request-id": "mag_req_789" });
    if (scenario.video === "timeout") throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    if (scenario.video === "malformed") return json({ accepted: true });
    return json({ id: "run_ok_1" });
  }
  if (u.includes("api.magnific.com/v1/ai/flows/")) {
    return json({ inputs: [
      { id: "scenes", label: "Scenes", type: "list", required: true },
      { id: "character_1", label: "Character 1" },
      { id: "character_2", label: "Character 2" },
      { id: "setting", label: "Setting" },
    ] });
  }
  return realFetch(url, opts);
};

const emailService = require("../engine/email");
const alerts = require("../engine/providerAlerts");
const publicErrors = require("../engine/publicErrors");
const { app } = require("../server");
const db = require("../engine/db");

const alertEmails = [];
emailService.setCustomResendClient({ emails: { send: async (p) => { alertEmails.push(p); return { data: { id: `em_${alertEmails.length}` } }; } } });

// ---- capture the server log ----
const logLines = [];
const original = { error: console.error, warn: console.warn, log: console.log };
const capture = (...args) => logLines.push(args.map((a) => (a instanceof Error ? `${a.name}: ${a.message}` : typeof a === "string" ? a : JSON.stringify(a))).join(" "));
const serverLog = () => logLines.join("\n");

let base, server, token, userId;
test.before(async () => {
  await new Promise((r) => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); });
  const user = await db.createUser({ email: "owner@sweets.test", password: "Password123!", name: "Owner" });
  userId = user.id;
  token = await db.createSession(user.id);
});
test.after(() => {
  emailService.resetCustomResendClient();
  if (server) server.close();
});
test.beforeEach(() => {
  scenario = { script: "ok", video: "ok", status: "ok" };
  scriptCalls = 0;
  alerts.resetForTests();
  alertEmails.length = 0;
  logLines.length = 0;
  console.error = capture;
  console.warn = capture;
  console.log = () => {};
});
test.afterEach(() => Object.assign(console, original));

const post = async (p, body) => {
  const r = await realFetch(base + p, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};
const get = async (p) => {
  const r = await realFetch(base + p, { headers: { authorization: `Bearer ${token}` } });
  return { status: r.status, body: await r.json() };
};
const understand = async () => {
  const prev = process.env.NODE_ENV;
  process.env.NODE_ENV = "production"; // production fails closed (no labelled fallback) — the path users hit
  try {
    return await post("/api/creative/ai-understanding", { brief: "Diwali sweet boxes for families", businessName: "Mithai Ghar", businessType: "Sweets", town: "Pune" });
  } finally {
    process.env.NODE_ENV = prev;
  }
};
const render = () => post("/api/run", { scenes: ["A mother opens a box of fresh sweets in a warm kitchen."], character1: "A mother in her 30s", setting: "A warm home kitchen", productName: "Diwali sweet box" });

// Nothing a user reads may name a service, give billing instructions, or carry internal wording
const LEAK = /anthropic|claude|magnific|freepik|credit|billing|purchase|upgrade|quota|rate.?limit|spine|in production|downstream|HTTP \d{3}|req_test|mag_req|_API_KEY|TimeoutError|ECONNRESET|<html|Bad Gateway/i;
function assertPlain(body) {
  assert.ok(!LEAK.test(JSON.stringify(body)), `user-facing body leaks internal text: ${JSON.stringify(body)}`);
}
const A = publicErrors.AREA_MESSAGES;

test("the reported case: script provider out of credits on the Understanding screen", async () => {
  scenario.script = "credits";
  const r = await understand();
  assert.equal(r.status, 503);
  assert.equal(r.body.code, "SERVICE_UNAVAILABLE");
  assert.equal(r.body.error, A.script.unavailable);
  assert.match(r.body.error, /temporarily unavailable.*try again shortly.*contact support/i);
  assertPlain(r.body);
  // the team has the real cause
  const log = serverLog();
  assert.match(log, /\[ALERT\] Script and creative generation problem: credits/);
  assert.match(log, /Your credit balance is too low to access the Anthropic API/);
  assert.match(log, /request_id=req_test_credits_123/);
  assert.match(log, /\[request-error\] POST \/api\/creative\/ai-understanding user=usr_\S+ -> 503 SERVICE_UNAVAILABLE/);
  assert.match(log, /AI Understanding Spine failed in production/, "the wrapped error is logged too");
  assert.match(log, /caused by: ProviderError: Anthropic credits/);
  // …is emailed straight away
  await new Promise((r2) => setImmediate(r2));
  assert.equal(alertEmails.length, 1);
  assert.equal(alertEmails[0].to, "alerts@clevercut.test");
  assert.match(alertEmails[0].subject, /\[CleverCut alert\] Script and creative generation: credits \(Anthropic\)/);
  assert.match(alertEmails[0].text, /Your credit balance is too low/);
  assert.match(alertEmails[0].text, /Top up or raise the balance/);
  assert.match(alertEmails[0].text, /req_test_credits_123/);
  // …and the health check goes red
  const health = await realFetch(base + "/api/health");
  assert.equal(health.status, 503);
  assert.deepEqual(await health.json(), { status: "degraded", services: { script: "unavailable", video: "ok" } });
});

test("repeat failures while out of credits send one alert, not one per user", async () => {
  scenario.script = "credits";
  for (let i = 0; i < 4; i++) assert.equal((await understand()).status, 503);
  await new Promise((r) => setImmediate(r));
  assert.equal(alertEmails.length, 1);
  assert.equal((serverLog().match(/\[ALERT\] Script and creative generation problem: credits/g) || []).length, 4, "every one is still logged");
});

test("the script provider recovers: health clears on the next good answer", async () => {
  scenario.script = "credits";
  await understand();
  scenario.script = "ok";
  const ok = await understand();
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  const health = await realFetch(base + "/api/health");
  assert.equal(health.status, 200);
  assert.deepEqual((await health.json()).services, { script: "ok", video: "ok" });
});

test("video provider out of credits when a render starts", async () => {
  const r = await (scenario.video = "credits", render());
  assert.equal(r.status, 503);
  assert.equal(r.body.code, "SERVICE_UNAVAILABLE");
  assert.equal(r.body.error, A.video.unavailable);
  assert.match(r.body.error, /Your script is saved/);
  assertPlain(r.body);
  const log = serverLog();
  assert.match(log, /\[ALERT\] Video rendering problem: credits/);
  assert.match(log, /Insufficient credits to run this flow/);
  assert.match(log, /http=402/);
  assert.match(log, /request_id=mag_req_789/);
  assert.match(log, /\[request-error\] POST \/api\/run user=usr_\S+ -> 503/);
  await new Promise((r2) => setImmediate(r2));
  assert.equal(alertEmails.length, 1);
  assert.match(alertEmails[0].subject, /Video rendering: credits \(Magnific\)/);
  assert.match(alertEmails[0].text, /Insufficient credits to run this flow/);
  assert.equal((await realFetch(base + "/api/health")).status, 503);
});

test("video provider runs out of credits mid-render: the poll reports a failed run in plain language", async () => {
  await db.saveVideoRun("run_nocredit", userId, { status: "PENDING" });
  scenario.status = "credits";
  const r = await get("/api/status/run_nocredit");
  assert.equal(r.status, 200);
  assert.equal(r.body.failed, true, "the browser stops polling and shows the failure");
  assert.equal(r.body.error, A.video.unavailable);
  assert.equal(r.body.code, "SERVICE_UNAVAILABLE");
  assert.equal(r.body.failure, undefined, "internal fields never leave the server");
  assertPlain(r.body);
  assert.match(serverLog(), /Not enough credits to complete this run/);
  assert.match(serverLog(), /\[render\] run run_nocredit failed/);
  await new Promise((r2) => setImmediate(r2));
  assert.equal(alertEmails.length, 1);
});

test("an ordinary failed render: plain message, provider detail in the log, alert only when it repeats", async () => {
  await db.saveVideoRun("run_bad", userId, { status: "PENDING" });
  scenario.status = "render_failed";
  const r = await get("/api/status/run_bad");
  assert.equal(r.body.failed, true);
  assert.equal(r.body.error, A.video.failed);
  assertPlain(r.body);
  assert.match(serverLog(), /Node 4 failed: input image too small/);
  await new Promise((r2) => setImmediate(r2));
  assert.equal(alertEmails.length, 0, "one failed render is not an outage");
  await get("/api/status/run_bad");
  await get("/api/status/run_bad");
  await new Promise((r2) => setImmediate(r2));
  assert.equal(alertEmails.length, 1, "three in the window is");
  assert.match(alertEmails[0].subject, /render failed/);
});

test("rate limit: plain 'temporarily unavailable'; logged every time; emailed once it repeats", async () => {
  scenario.script = "rate_limit";
  const r = await understand();
  assert.equal(r.status, 503);
  assert.equal(r.body.error, A.script.unavailable);
  assertPlain(r.body);
  assert.match(serverLog(), /\[ALERT\] Script and creative generation problem: rate_limit/);
  assert.match(serverLog(), /per-minute rate limit/);
  assert.match(serverLog(), /http=429/);
  await new Promise((r2) => setImmediate(r2));
  assert.equal(alertEmails.length, 0, "a single rate limit usually passes");
  await understand();
  await understand();
  await new Promise((r2) => setImmediate(r2));
  assert.equal(alertEmails.length, 1, "repeated rate limits alert the team");
  assert.match(alertEmails[0].subject, /rate limit/);
});

test("network timeout: plain 'taking longer than it should'; the timeout is in the log", async () => {
  scenario.script = "timeout";
  const r = await understand();
  assert.equal(r.status, 504);
  assert.equal(r.body.code, "SERVICE_TIMEOUT");
  assert.equal(r.body.error, A.script.timeout);
  assertPlain(r.body);
  assert.match(serverLog(), /TimeoutError: The operation was aborted due to timeout/);
  assert.match(serverLog(), /\[ALERT\] Script and creative generation problem: timeout/);

  scenario.video = "timeout";
  const v = await render();
  assert.equal(v.status, 504);
  assert.equal(v.body.error, A.video.timeout);
  assertPlain(v.body);
});

test("provider unreachable (network error): 'temporarily unavailable', the socket error in the log", async () => {
  scenario.script = "network";
  const r = await understand();
  assert.equal(r.status, 503);
  assert.equal(r.body.error, A.script.unavailable);
  assertPlain(r.body);
  assert.match(serverLog(), /fetch failed \(ECONNRESET\)/);
});

test("malformed provider answers: plain 'something went wrong'; the raw answer in the log", async () => {
  scenario.script = "malformed";
  const r = await understand();
  assert.equal(r.status, 502);
  assert.equal(r.body.code, "SERVICE_ERROR");
  assert.equal(r.body.error, A.script.failed);
  assertPlain(r.body);
  assert.match(serverLog(), /\[ALERT\] Script and creative generation problem: malformed/);
  assert.match(serverLog(), /non-JSON response: <html><body><h1>502 Bad Gateway/);

  scenario.video = "malformed";
  const v = await render();
  assert.equal(v.status, 502);
  assert.equal(v.body.error, A.video.failed);
  assertPlain(v.body);
  assert.match(serverLog(), /No run id in the response/);
  assert.match(serverLog(), /\{"accepted":true\}/, "the raw answer is logged");
});

test("every creative step reports the real cause, never an empty answer, and asks again only when that can help", async () => {
  const spine = require("../engine/spines/creativeSpine");
  const answers = require("./helpers/spineAnswers");
  const insight = JSON.parse(answers.answer({ system: "— Checkpoint 2 – Insight ===" }).replace(/^@@JSON@@\n|\n@@END@@$/g, ""));
  const brief = answers.brief;
  const steps = {
    ideas: () => spine.runInsight({ brief }),
    "versions of the user's idea": () => spine.runIdeaExpansion({ brief: { ...brief, user_idea: "She runs out of oil mid-tadka", field_status: { ...brief.field_status, USER_IDEA: "prefilled" } } }),
    framings: () => spine.runFraming({ brief, insight }),
    openings: () => spine.runAngles({ brief, insight }),
    story: () => spine.runConcept({ brief, insight, angle: answers.angles.angles[0] }),
  };
  const cases = [
    ["credits", "credits", 1, 503, "SERVICE_UNAVAILABLE"],
    ["rate_limit", "rate_limit", 1, 503, "SERVICE_UNAVAILABLE"],
    ["timeout", "timeout", 1, 504, "SERVICE_TIMEOUT"],
    ["network", "network", 2, 503, "SERVICE_UNAVAILABLE"],
    ["malformed", "malformed", 2, 502, "SERVICE_ERROR"],
  ];
  for (const [script, kind, calls, status, code] of cases) {
    for (const [name, run] of Object.entries(steps)) {
      scenario.script = script;
      scriptCalls = 0;
      const err = await run().then(() => null, (e) => e);
      assert.ok(err, `${name}, ${script}: it must fail`);
      assert.equal(err.kind, kind, `${name}, ${script}: ${err.message}`);
      assert.equal(scriptCalls, calls, `${name}, ${script}: calls`);
      const shown = publicErrors.publicMessage(err, { area: "script" });
      assert.deepEqual([shown.status, shown.code], [status, code], `${name}, ${script}`);
      assert.doesNotMatch(shown.error, /anthropic|credit|billing|angles/i);
    }
  }

  // a blip on the first call is still got past
  const good = (body) => json({ content: [{ type: "text", text: answers.answer({ system: body.system }) }], stop_reason: "end_turn" });
  const overloaded = () => json({ type: "error", error: { type: "overloaded_error", message: "Overloaded" } }, 529);
  scenario.script = (body, n) => (n === 1 ? overloaded() : good(body));
  scriptCalls = 0;
  assert.ok((await steps.openings()).angles.length);
  assert.equal(scriptCalls, 2);

  // out of credit on the second ask (two-character rule): the good opening already paid for is kept
  const three = JSON.parse(JSON.stringify(answers.angles));
  three.angles.slice(1).forEach((a) => { a.plot = "Asha, her husband Ravi and their neighbour Meena all argue over the empty bottle."; a.characters = ["Asha", "Ravi", "Meena"]; });
  scenario.script = (_, n) => (n === 1
    ? json({ content: [{ type: "text", text: answers.J(three) }], stop_reason: "end_turn" })
    : json({ type: "error", error: { type: "invalid_request_error", message: "Your credit balance is too low" } }, 400));
  scriptCalls = 0;
  assert.equal((await steps.openings()).angles.length, 1);
  assert.equal(scriptCalls, 2);
});

test("errors written for the user still reach them unchanged", async () => {
  const noBrief = await post("/api/creative/ai-understanding", { brief: "" });
  assert.equal(noBrief.status, 400);
  assert.equal(noBrief.body.error, "Creative brief is required to generate AI Understanding.");
  const badRatio = await post("/api/run", { scenes: ["A scene."], character1: "A", setting: "B", productName: "C", aspectRatio: "4:5" });
  assert.equal(badRatio.status, 400);
  assert.match(badRatio.body.error, /Unsupported aspect ratio "4:5"/);
  const login = await realFetch(base + "/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "owner@sweets.test", password: "wrong-pass" }) });
  assert.equal(login.status, 401);
  assert.equal((await login.json()).error, "Incorrect password. Please try again.");
});

test("an unexpected exception: generic message for the user, the exception and stack in the log", async () => {
  const realGet = db.getBusinessesForUser;
  db.getBusinessesForUser = async () => { throw new TypeError("Cannot read properties of undefined (reading 'rows')"); };
  try {
    const r = await get("/api/businesses");
    assert.equal(r.status, 500);
    assert.equal(r.body.error, A.general.failed);
    assertPlain(r.body);
    assert.ok(!/Cannot read|rows|TypeError/.test(JSON.stringify(r.body)));
    assert.match(serverLog(), /TypeError: Cannot read properties of undefined \(reading 'rows'\)/);
    assert.match(serverLog(), /\[request-error\] GET \/api\/businesses user=usr_\S+ -> 500 SERVER_ERROR/);
  } finally {
    db.getBusinessesForUser = realGet;
  }
});

test("safety net: a route that still sends raw provider text has it replaced, and the original logged", async () => {
  const express = require("express");
  const mini = express();
  mini.use(publicErrors.responseGuard());
  mini.get("/raw", (req, res) => res.status(500).json({ error: "Anthropic: Your credit balance is too low. Please go to Plans & Billing to upgrade or purchase credits." }));
  mini.get("/internal", (req, res) => res.status(400).json({ error: "Magnific flow kLqd16BU1G is not configured — set FLOW_916_NOPRODUCT_NOLOGO in .env" }));
  mini.get("/status", (req, res) => res.json({ status: "FAILED", error: "workflow run wf_123: HTTP 500 {\"detail\":\"boom\"}" }));
  mini.get("/fine", (req, res) => res.status(400).json({ error: "Please choose a business first." }));
  mini.get("/content", (req, res) => res.json({ message: "Get 20% store credit with every box" }));
  const s = await new Promise((r) => { const srv = mini.listen(0, () => r(srv)); });
  const at = (p) => realFetch(`http://127.0.0.1:${s.address().port}${p}`).then(async (r) => ({ status: r.status, body: await r.json() }));
  try {
    const raw = await at("/raw");
    assert.equal(raw.status, 500);
    assert.match(raw.body.error, /temporarily unavailable/);
    assertPlain(raw.body);
    assertPlain((await at("/internal")).body);
    assertPlain((await at("/status")).body);
    assert.equal((await at("/fine")).body.error, "Please choose a business first.");
    assert.equal((await at("/content")).body.message, "Get 20% store credit with every box", "success content is not touched");
    assert.match(serverLog(), /\[response-guard\] GET \/raw 500: "error" carried internal text; replaced for the user\. Original: "Anthropic: Your credit balance/);
  } finally {
    s.close();
  }
});

test("no route sends exception text to the browser without going through publicErrors", () => {
  const src = fs.readFileSync(path.join(__dirname, "../server.js"), "utf8").split(/\r?\n/);
  const offenders = src
    .map((line, i) => ({ line: line.trim(), n: i + 1 }))
    .filter(({ line }) => /\.json\(/.test(line) && /\b(?:e|err|error)\.message\b/.test(line))
    // reviewed: these only pass messages from errors that carry a code written for the user (else a fixed sentence)
    .filter(({ line }) => !/error: err\.code \? err\.message : "/.test(line));
  assert.deepEqual(offenders, []);
  const multi = fs.readFileSync(path.join(__dirname, "../server.js"), "utf8");
  assert.ok(!/details: emailResult\.error/.test(multi), "email provider errors stay in the log");
  assert.ok(/app\.use\(publicErrors\.responseGuard\(\)\);/.test(multi), "the safety net is installed");
  const guardAt = multi.indexOf("app.use(publicErrors.responseGuard());");
  const firstRoute = multi.search(/\napp\.(get|post|put|patch|delete)\("\/api\//);
  assert.ok(guardAt > 0 && guardAt < firstRoute, "…before every route");
});
