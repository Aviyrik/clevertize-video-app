// Which words a Don't bans. A rule bans only what it names (a brand, a quoted phrase, an amount, a plain item); the
// everyday words of a rule that describes something never refuse a script. Found live: "Don't show any other brand's
// name" refused a good Punjabi script three times over, for saying "no other person enters any scene".
// No live model: every answer is faked at the network layer.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "clevercut-donts-"));
process.env.ANTHROPIC_API_KEY = "test";
process.env.MAGNIFIC_API_KEY = "test";
process.env.RESEND_API_KEY = "";
process.env.PROVIDER_ALERT_EMAIL_TO = "off";
process.env.FESTIVAL_LIVE = "off";

const answers = require("./helpers/spineAnswers");
const requests = [];
let modelAnswer = null;
const realFetch = global.fetch;
global.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u.includes("api.magnific.com")) throw new Error("Magnific must not be called in these tests");
  if (!u.startsWith("https://api.anthropic.com")) return realFetch(url, opts);
  const body = JSON.parse(opts.body);
  requests.push(body);
  return new Response(JSON.stringify({ content: [{ type: "text", text: modelAnswer(body) }], stop_reason: "end_turn" }), { status: 200, headers: { "content-type": "application/json" } });
};

const { validateOutputAgainstGuardrails } = require("../engine/guardrails");
const C = require("../engine/spines/contracts");
const scriptSpine = require("../engine/spines/scriptSpine");

const clone = (o) => JSON.parse(JSON.stringify(o));
const parse = (s) => JSON.parse(s.replace(/^@@JSON@@\n|\n@@END@@$/g, ""));
const OTHER_BRAND = "Don't show any other brand's name";
const check = (rules, outputText) => validateOutputAgainstGuardrails({
  outputText, stage: "script", guardrails: { dos: [], donts: [], ...rules },
});
/** The words a Don't was refused for, or null. */
const refusedFor = (rule, text) => {
  const v = check({ donts: [{ id: "d", text: rule, priority: "critical" }] }, text).automatedChecks.criticalViolations[0];
  return v ? v.matchedFragment : null;
};

test("a rule that describes something never refuses a script for its everyday words", () => {
  // what the writer really wrote in the live run, plus ordinary scene words
  const good = "Manjeet, 38, dark brown hair, red bangles, stirs the dal in her kitchen; no other person enters any scene. " +
    "Front — plain, no other brand name visible. Some people wait outside other shops, in their own language. Free delivery above ₹299, 20% more dal.";
  for (const rule of [
    OTHER_BRAND, "Don’t show any other brand’s name", "No competitor names", "No Competitor Names", "Avoid any other language", "Don't show other shops",
    "Don't show people arguing", "Don't show a messy kitchen", "No dark and gloomy lighting", "No red or green backgrounds", "Don't compare with other brands",
    "Don't offer free samples", "Do not mention sugar-free", "Don't show discounts above 20%", "Don't mention price unless it is the ₹299 offer",
  ]) assert.equal(refusedFor(rule, good), null, rule);
});

test("what a rule names is still refused, and the refusal says which words", () => {
  for (const [rule, text, words] of [
    ["Do not mention DiamondPlaza", "Better than DiamondPlaza!", "DiamondPlaza"],
    ["Don’t mention Reliance", "Not like reliance.", "reliance"],
    ["Do not mention competitor BrandX", "Forget BrandX.", "BrandX"],
    ["Don't mention the Reliance brand", "Cheaper than Reliance", "Reliance"],
    ["Don't mention Tanishq or other brands", "Skip Tanishq", "Tanishq"],
    ["Don't mention Tanishq or Kalyan Jewellers", "Unlike Kalyan Jewellers", "Kalyan Jewellers"],
    ["Avoid brands like Tanishq", "Skip Tanishq", "Tanishq"],
    ["Don't compare us with Reliance", "We beat Reliance", "Reliance"],
    ["Don't mention Reliance because they copy us", "We beat Reliance", "Reliance"],
    ["Do not mention competitors", "Our competitors are slow", "competitors"],
    ["Never show alcohol", "A glass of alcohol", "alcohol"],
    ["No smoking, alcohol or drugs", "He is smoking", "smoking"],
    ["No alcohol. No smoking.", "He is smoking", "smoking"],
    ["Don't use the word cheap", "Cheap and best", "Cheap"],
    ["Avoid using slang like buddy", "Hey buddy", "buddy"],
    ["Do not use terms like medical or consultation", "Free consultation", "consultation"],
    ["Don't say \"best in the city\" anywhere", "The best in the city", "best in the city"],
    ["Don't say 'pure' unless certified", "Pure ghee", "Pure"],
    ["Do not use artificial syrups", "No artificial syrups", "artificial syrups"],
    ["Don't show a messy kitchen", "A messy kitchen", "messy kitchen"],
    ["Do not mention sugar-free", "Sugar-free sweets", "Sugar-free"],
    ["No discounts", "Big discount today", "discount"],
    ["Don't say it is free", "Get it free", "free"],
    ["Don't say we are No. 1", "We are number one", "number one"],
    ["Don't claim 100% cure", "A 100% cure", "100% cure"],
  ]) assert.equal(refusedFor(rule, text), words, rule);
});

test("words and amounts match whole, never inside a longer one", () => {
  assert.equal(refusedFor("Don't mention the ₹500 price", "Only ₹500 today"), "₹500");
  assert.equal(refusedFor("Don't mention the ₹500 price", "Only ₹5000 today"), null);
  assert.equal(refusedFor("Never show wine", "The shop on Swinebourne road"), null);
  assert.equal(refusedFor("Don't say \"ਸਸਤਾ\"", "ਸਸਤਾ ਤੇ ਵਧੀਆ"), "ਸਸਤਾ");
});

test("an apostrophe in a Do isn't a quotation mark either", () => {
  const missing = (text, out) => check({ dos: [{ id: "d", text, priority: "critical" }] }, out).automatedChecks.criticalViolations.map((v) => v.explanation);
  assert.deepEqual(missing("Mention grandma's recipe and the shop's age", "Grandma has used this recipe since the shop opened."), []);
  assert.match(missing("Mention 'pure desi ghee'", "Made with ghee")[0], /Required phrase "pure desi ghee"/);
});

// ---------- the script step ----------
const brief = (rule) => C.briefForScript(C.normalizeBrief({
  ...clone(answers.brief), company: { brand: "Sharma Store", category: "Kirana" }, language: { name: "Punjabi", script: "Gurmukhi" }, formats: { aspect_ratios: ["9:16"], lengths_s: [20] }, campaign_type: "Storytelling",
  dos_donts: [C.filmFormatRule("Storytelling"), { rule, type: "Must not include", strength: "must", source: "user", applies_to: ["idea", "script", "video"] }],
}));
const story = () => ({ ...clone(answers.concept), insight: parse(answers.answer({ system: "— Checkpoint 2 – Insight ===" })), angles: clone(answers.angles.angles.slice(0, 1)), chosen_angle_id: "a1" });
const film = (visual) => { const s = parse(answers.scriptFor({ script: "Gurmukhi" })); s.scenes[0].visual += ` ${visual}`; return `@@JSON@@\n${JSON.stringify(s)}\n@@END@@`; };

test("the live script that was refused passes on the first try", async () => {
  let calls = 0;
  const made = await scriptSpine.writeScript({ concept: story(), brief: brief(OTHER_BRAND) }, { call: async () => { calls++; return film("No other person is in the kitchen, and no other brand name is visible on the bottle."); } });
  assert.equal(made.gate.passed, true);
  assert.equal(calls, 1, "it was three, then refused");
});

test("a brand the user ruled out is still refused, and the writer is told which words to take out", async () => {
  const told = [];
  const call = async (req) => { told.push(req.content); return told.length === 1 ? film("A DiamondPlaza bag hangs by the door.") : film("A cloth bag hangs by the door."); };
  const made = await scriptSpine.writeScript({ concept: story(), brief: brief("Do not mention DiamondPlaza") }, { call });
  assert.equal(told.length, 2);
  assert.match(told[1], /Don't broken: .*Do not mention DiamondPlaza.*the script says .*DiamondPlaza.*leave it out/);
  assert.equal(made.gate.passed, true);
});

// ---------- the openings step, over HTTP ----------
test("over the API: the openings aren't paid for twice because a hook says \"other\"", async () => {
  const { app } = require("../server");
  const db = require("../engine/db");
  const user = await db.createUser({ email: "donts@example.com", password: "password123", name: "Donts Tester" });
  const token = await db.createSession(user.id);
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const api = async (method, p, body) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${p}`, { method, headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
    return { status: res.status, json: await res.json() };
  };
  const isAngles = (b) => /— Checkpoint 3 – Angles ===/.test(b.system);
  let hookVisual = "";
  modelAnswer = (body) => {
    const text = answers.answer({ system: body.system });
    if (!isAngles(body)) return text;
    const a = parse(text);
    a.angles[0].hooks[0].visual += ` ${hookVisual}`;
    return `@@JSON@@\n${JSON.stringify(a)}\n@@END@@`;
  };
  try {
    const form = { businessName: "Sharma Store", businessType: "Kirana, Grocery & Supermarket", town: "Ludhiana", brief: "We deliver groceries in 30 minutes", language: "English", creativeStyle: "Storytelling", duration: "20s", aspectRatio: "9:16", platform: "Instagram Reels" };
    const openings = async (rule, visual) => {
      hookVisual = visual;
      const projectId = `proj_donts_${Math.random().toString(36).slice(2)}`;
      const creativeGuardrails = { dos: [], donts: [{ id: "d1", text: rule }] };
      await db.saveProject({ id: projectId, businessName: form.businessName, businessType: form.businessType, town: form.town, brief: form.brief }, user.id);
      process.env.MOCK_SPINE = "true";
      const und = await api("POST", "/api/creative/ai-understanding", { ...form, projectId, creativeGuardrails });
      delete process.env.MOCK_SPINE;
      await api("PUT", `/api/creative/ai-understanding/${projectId}`, { understanding: und.json.understanding, approvalStatus: "approved" });
      const ideas = await api("POST", "/api/creative/directions", { ...form, projectId, creativeGuardrails });
      assert.equal(ideas.status, 200, JSON.stringify(ideas.json));
      requests.length = 0;
      const hooks = await api("POST", "/api/creative/hooks", { ...form, format: "Storytelling", direction: ideas.json[0], projectId, creativeGuardrails });
      assert.equal(hooks.status, 200, JSON.stringify(hooks.json));
      return requests.filter(isAngles).length;
    };
    assert.equal(await openings(OTHER_BRAND, "No other bottle is left on the shelf."), 1);
    assert.equal(await openings("Do not mention DiamondPlaza", "A DiamondPlaza bag on the shelf."), 2, "a named brand is still sent back");
  } finally { server.close(); }
});
