// Every model response is logged with its stage, model, tokens and stop reason, and each run (an API request, or the
// brief written in the background after one) logs its total. No live calls: the API is faked at the network layer.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "clevercut-usage-"));
process.env.ANTHROPIC_API_KEY = "test-key";
process.env.MAGNIFIC_API_KEY = "test-key";
process.env.FESTIVAL_LIVE = "off";
process.env.RESEND_API_KEY = "";
process.env.PROVIDER_ALERT_EMAIL_TO = "off";

const realFetch = global.fetch;
let reply = {};
const sent = [];
global.fetch = async (url, opts = {}) => {
  if (!String(url).startsWith("https://api.anthropic.com")) return realFetch(url, opts);
  sent.push(JSON.parse(opts.body));
  await new Promise((r) => setTimeout(r, 5));
  return new Response(JSON.stringify({
    model: "claude-test-1", stop_reason: "end_turn", content: [{ type: "text", text: "{}" }],
    usage: { input_tokens: 100, output_tokens: 20, cache_creation_input_tokens: 7, cache_read_input_tokens: 3 }, ...reply,
  }), { status: 200, headers: { "content-type": "application/json" } });
};

const { callClaude } = require("../engine/claude");
const usageLog = require("../engine/usageLog");
const { app } = require("../server.js");
const db = require("../engine/db");

const lines = [];
const real = { log: console.log, warn: console.warn, error: console.error };
test.before(() => { for (const k of Object.keys(real)) console[k] = (...a) => lines.push(a.join(" ")); });
test.after(() => Object.assign(console, real));
test.beforeEach(() => { lines.length = 0; sent.length = 0; reply = {}; });
const found = (tag) => lines.filter((l) => l.startsWith(tag));

test("each response logs its stage, model, four token counts and stop reason; the stage is not sent to the API", async () => {
  await callClaude({ stage: "creative.angles", system: "s", content: "c", maxTokens: 50 });
  assert.deepEqual(found("[claude usage]"), ["[claude usage] stage=creative.angles model=claude-test-1 input_tokens=100 output_tokens=20 cache_creation_input_tokens=7 cache_read_input_tokens=3 stop_reason=end_turn"]);
  assert.deepEqual(found("[claude truncated]"), []);
  assert.equal("stage" in sent[0], false);
});

test("a reply cut off at max_tokens also logs the limit asked for and the last 200 characters", async () => {
  const text = "x".repeat(300) + " ਪੰਜਾਬੀ \"cut";
  reply = { stop_reason: "max_tokens", content: [{ type: "text", text }], usage: { input_tokens: 10, output_tokens: 50 } };
  await assert.rejects(callClaude({ stage: "creative.angles", system: "s", content: "c", maxTokens: 50 }), { code: "REPLY_TRUNCATED" });
  assert.equal(sent.length, 1, "and it is not asked again");
  const [line] = found("[claude truncated]");
  assert.match(line, /stage=creative\.angles model=claude-test-1 max_tokens=50 output_tokens=50 last_200=/);
  assert.equal(JSON.parse(line.split("last_200=")[1]), text.slice(-200));
  // fields the API left out count as 0
  assert.match(found("[claude usage]")[0], /cache_creation_input_tokens=0 cache_read_input_tokens=0 stop_reason=max_tokens/);
});

test("runs that overlap keep separate totals, split by stage", async () => {
  await Promise.all([
    usageLog.withRun("run A", async () => {
      await callClaude({ stage: "brief", system: "s", content: "c" });
      await callClaude({ stage: "creative.angles", system: "s", content: "c" });
      await callClaude({ stage: "creative.angles", system: "s", content: "c" });
    }),
    usageLog.withRun("run B", () => callClaude({ stage: "script.write", system: "s", content: "c" })),
  ]);
  const runs = found("[claude run]");
  assert.ok(runs.includes("[claude run] run A calls=3 input_tokens=300 output_tokens=60 cache_creation_input_tokens=21 cache_read_input_tokens=9"), runs.join("\n"));
  assert.ok(runs.includes("[claude run]   creative.angles (claude-test-1) calls=2 input_tokens=200 output_tokens=40 cache_creation_input_tokens=14 cache_read_input_tokens=6"));
  assert.ok(runs.includes("[claude run] run B calls=1 input_tokens=100 output_tokens=20 cache_creation_input_tokens=7 cache_read_input_tokens=3"));
});

test("a run that fails still logs what it spent, and a run with no calls logs nothing", async () => {
  await assert.rejects(usageLog.withRun("run C", async () => { await callClaude({ stage: "brief", system: "s", content: "c" }); throw new Error("stop"); }), /stop/);
  await usageLog.withRun("run D", async () => {});
  assert.ok(found("[claude run] run C calls=1").length === 1);
  assert.equal(lines.some((l) => l.includes("run D")), false);
});

test("an API request logs its own total, and the brief it starts in the background logs another", async () => {
  const user = await db.createUser({ email: "usage@example.com", password: "password123", name: "Usage" });
  const token = await db.createSession(user.id);
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  try {
    reply = { content: [{ type: "text", text: JSON.stringify({ business_understanding: "A sweet shop", campaign_objective: "Orders", target_audience: "Families", core_communication: "Fresh", assumptions: [], missing_information: [] }) }] };
    const res = await realFetch(`http://127.0.0.1:${server.address().port}/api/creative/ai-understanding`, {
      method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ businessName: "Sharma Sweets", businessType: "Sweet shop", town: "Pune", brief: "Diwali boxes", language: "English" }),
    });
    await res.text();
    const end = Date.now() + 5000;
    while (Date.now() < end && !lines.some((l) => l.startsWith("[claude run] brief.json (background)"))) await new Promise((r) => setTimeout(r, 25));
    const request = found("[claude run] POST /api/creative/ai-understanding");
    assert.equal(request.length, 1, lines.join("\n"));
    assert.ok(found("[claude run]   understanding (claude-test-1)").length === 1);
    assert.ok(found("[claude run] brief.json (background)").length === 1);
    // every call made was labelled, and the totals account for all of them
    const calls = found("[claude usage]");
    assert.equal(calls.some((l) => l.includes("unlabelled")), false);
    const counted = found("[claude run] ").filter((l) => !l.startsWith("[claude run]   ")).reduce((n, l) => n + Number(l.match(/calls=(\d+)/)[1]), 0);
    assert.equal(counted, calls.length);
  } finally { server.close(); }
});
