// Which model each stage uses (engine/models.js): one config, overridable from the environment, with the requests each
// model accepts. No live model: every answer is faked at the network layer.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "clevercut-models-"));
process.env.ANTHROPIC_API_KEY = "test";
process.env.MAGNIFIC_API_KEY = "test";
process.env.RESEND_API_KEY = "";
process.env.PROVIDER_ALERT_EMAIL_TO = "off";
process.env.FESTIVAL_LIVE = "off";

const answers = require("./helpers/spineAnswers");
const requests = [];
let reply = null;
const SUMMARY = { business_understanding: "A kirana shop in Ludhiana", campaign_objective: "More orders", target_audience: "Families", core_communication: "Groceries in 30 minutes", occasion_context: "None", creative_guardrails: { dos: [], donts: [] }, creative_opportunity: "The empty bottle", assumptions: [], missing_information: [] };
const realFetch = global.fetch;
global.fetch = async (url, opts = {}) => {
  if (!String(url).startsWith("https://api.anthropic.com")) return realFetch(url, opts);
  const body = JSON.parse(opts.body);
  requests.push(body);
  const text = reply ? reply(body) : answers.answer({ system: body.system });
  // like the API: the model that answered is named in the answer
  return new Response(JSON.stringify({ model: body.model, content: [{ type: "text", text }], stop_reason: "end_turn", usage: { input_tokens: 100, output_tokens: 20 } }), { status: 200, headers: { "content-type": "application/json" } });
};

const { callClaude } = require("../engine/claude");
const models = require("../engine/models");
const usageLog = require("../engine/usageLog");
const C = require("../engine/spines/contracts");
const briefSpine = require("../engine/spines/briefSpine");
const creativeSpine = require("../engine/spines/creativeSpine");
const scriptSpine = require("../engine/spines/scriptSpine");
const understandingSpine = require("../engine/understandingSpine");
const guardrailsSpine = require("../engine/guardrailsSpine");

const STRONG = "claude-sonnet-4-6";
const CHEAP = "claude-haiku-5-5";
const clone = (o) => JSON.parse(JSON.stringify(o));
const clearEnv = () => { for (const k of Object.keys(process.env)) if (k.startsWith("ANTHROPIC_MODEL") || k === "ANTHROPIC_THINKING_BUDGET") delete process.env[k]; };
test.beforeEach(() => { clearEnv(); requests.length = 0; reply = null; });

test("the four simple stages use the cheap model and everything else the strong one", () => {
  const cheap = Object.keys(models.STAGES).filter((s) => models.modelFor(s) === CHEAP);
  assert.deepEqual(cheap.sort(), ["festival_calendar", "guardrails", "understanding", "website_scan"]);
  for (const s of ["creative.angles", "creative.concept", "script.write", "script.repair", "brief"]) assert.equal(models.modelFor(s), STRONG, s);
  assert.equal(models.modelFor("a.new.stage"), STRONG, "a stage nobody has placed yet is never quietly downgraded");
  assert.equal(models.modelFor(), STRONG);
});

test("every stage in the code is in the config, and no model is named anywhere else", () => {
  const root = path.join(__dirname, "..");
  const files = ["server.js", ...["engine", "engine/spines"].flatMap((d) => fs.readdirSync(path.join(root, d)).filter((f) => f.endsWith(".js")).map((f) => `${d}/${f}`))];
  const used = new Set();
  for (const f of files) {
    const src = fs.readFileSync(path.join(root, f), "utf8");
    if (f !== "engine/models.js") assert.doesNotMatch(src, /["'`]claude-(?:haiku|sonnet|opus|fable)|ANTHROPIC_MODEL/, `${f} names a model`);
    for (const call of src.split(/\b(?:callClaude|call|callScript|runStage)\(\{/).slice(1)) {
      const m = call.slice(0, 200).match(/\b(?:key|stage):\s*(?:previous \? )?(['"`])([^'"`]+)\1(?: : (['"])([^'"]+)\3)?/);
      if (m) [m[2], m[4]].filter(Boolean).forEach((s) => used.add(s));
    }
  }
  used.delete("session.${stage}"); // its four stages:
  ["direction", "plot", "story", "script"].forEach((s) => used.add(`session.${s}`));
  assert.ok(used.size >= 25, `found ${used.size}: ${[...used].join(", ")}`);
  assert.deepEqual([...used].filter((s) => !(s in models.STAGES)), []);
});

test("the environment overrides a tier or a single stage, read on every call", () => {
  process.env.ANTHROPIC_MODEL = "claude-opus-5-6";
  assert.equal(models.modelFor("creative.angles"), "claude-opus-5-6");
  assert.equal(models.modelFor("understanding"), CHEAP, "ANTHROPIC_MODEL doesn't undo the routing");
  process.env.ANTHROPIC_MODEL_CHEAP = "claude-haiku-4-5-20251001";
  assert.equal(models.modelFor("guardrails"), "claude-haiku-4-5-20251001");
  process.env.ANTHROPIC_MODEL_UNDERSTANDING = STRONG;
  process.env.ANTHROPIC_MODEL_CREATIVE_ANGLES = CHEAP;
  assert.deepEqual([models.modelFor("understanding"), models.modelFor("creative.angles"), models.modelFor("creative.concept")], [STRONG, CHEAP, "claude-opus-5-6"]);
  process.env.ANTHROPIC_MODEL_UNDERSTANDING = "  ";
  assert.equal(models.modelFor("understanding"), "claude-haiku-4-5-20251001", "a blank setting is no setting");
  assert.match(models.describe(), /claude-haiku-5-5 for creative\.angles.*; claude-opus-5-6 for everything else$/);
});

test("Haiku 5.5 is told not to think and gets a higher limit; the strong model's request is what it always was", async () => {
  await callClaude({ stage: "website_scan", system: "s", content: "c", maxTokens: 1000, thinking: false });
  await callClaude({ stage: "script.write", system: "s", content: "c", maxTokens: 7000, thinking: false });
  assert.deepEqual(requests, [
    { model: CHEAP, max_tokens: 1400, system: "s", messages: [{ role: "user", content: "c" }], thinking: { type: "disabled" } },
    { model: STRONG, max_tokens: 7000, system: "s", messages: [{ role: "user", content: "c" }] },
  ]);
  // one setting undoes the whole change, request and all
  requests.length = 0;
  process.env.ANTHROPIC_MODEL_CHEAP = STRONG;
  await callClaude({ stage: "website_scan", system: "s", content: "c", maxTokens: 1000, thinking: false });
  assert.deepEqual(requests, [{ model: STRONG, max_tokens: 1000, system: "s", messages: [{ role: "user", content: "c" }] }]);
});

test("each model gets only the thinking setting it accepts, and a limit that fits how it counts tokens", () => {
  const table = { // model: [thinking turned off in the request, 1,000 tokens become]
    "claude-haiku-5-5": [true, 1400], "claude-sonnet-5": [true, 1400], "claude-opus-5": [true, 1400],
    "claude-sonnet-5-5": [false, 1400], "claude-sonnet-5-6": [false, 1400], "claude-opus-5-5": [false, 1400], "claude-opus-5-6": [false, 1400], "claude-opus-4-8": [false, 1400], "claude-opus-4-7": [false, 1400],
    "claude-sonnet-4-6": [false, 1000], "claude-opus-4-6": [false, 1000], "claude-haiku-4-5-20251001": [false, 1000], "claude-opus-4-20250514": [false, 1000],
  };
  for (const [m, [off, limit]] of Object.entries(table)) assert.deepEqual([Boolean(models.thinkingOff(m)), models.tokenLimit(m, 1000)], [off, limit], m);
});

test("a model that refuses the thinking setting fails once, and is not asked again and again", async () => {
  const faked = global.fetch;
  let calls = 0;
  global.fetch = async () => { calls++; return new Response(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "thinking.type: disabled is not supported" } }), { status: 400 }); };
  try {
    await assert.rejects(callClaude({ stage: "website_scan", system: "s", content: "c", maxTokens: 1000, thinking: false }), { kind: "client" });
    assert.equal(calls, 1);
  } finally { global.fetch = faked; }
});

test("a whole film: the summary and the Do's and Don'ts on the cheap model, brief to script on the strong one, both in the log", async () => {
  const lines = [];
  const log = console.log;
  console.log = (...a) => lines.push(a.join(" "));
  try {
    await usageLog.withRun("a film", async () => {
      reply = () => JSON.stringify(SUMMARY);
      await understandingSpine.generateAiUnderstanding({ businessName: "Sharma Store", businessType: "Kirana", brief: "We deliver groceries in 30 minutes", language: "Punjabi", settings: { language: "Punjabi" } });
      reply = () => "{}";
      await guardrailsSpine.interpretGuardrails({ creativeGuardrails: { dos: [{ id: "d1", text: "Show the bottle" }], donts: [] }, brief: "Groceries", businessName: "Sharma Store" }).catch(() => null);
      reply = null;
      const brief = C.normalizeBrief({ ...clone(answers.brief), company: { brand: "Sharma Store", category: "Kirana" }, language: { name: "English", script: "Latin" }, formats: { aspect_ratios: ["9:16"], lengths_s: [20] }, campaign_type: "Storytelling" });
      await briefSpine.runBriefSpine(briefSpine.buildBriefInputs({ form: { businessName: "Sharma Store", businessType: "Kirana", language: "English", duration: "20s", creativeStyle: "Storytelling" } }));
      await creativeSpine.runInsight({ brief });
      const insight = JSON.parse(answers.answer({ system: "— Checkpoint 2 – Insight ===" }).replace(/^@@JSON@@\n|\n@@END@@$/g, "")); // the picked idea
      const { angles } = await creativeSpine.runAngles({ brief, insight });
      const story = await creativeSpine.runConcept({ brief, insight, angle: angles[0] });
      await scriptSpine.writeScript({ concept: story.concept, brief: C.briefForScript(brief) });
    });
  } finally { console.log = log; }
  const per = lines.filter((l) => /^\[claude run\]   /.test(l)).map((l) => l.replace(/^\[claude run\]   (\S+) \((\S+)\) calls=(\d+) input_tokens=(\d+) output_tokens=(\d+).*/, "$1 $2 $3 $4 $5"));
  assert.deepEqual(per, [
    `understanding ${CHEAP} 1 100 20`, `guardrails ${CHEAP} 1 100 20`, `brief ${STRONG} 1 100 20`, `creative.insight ${STRONG} 1 100 20`,
    `creative.angles ${STRONG} 1 100 20`, `creative.concept ${STRONG} 1 100 20`, `script.write ${STRONG} 1 100 20`,
  ], lines.filter((l) => l.startsWith("[claude")).join("\n"));
});
