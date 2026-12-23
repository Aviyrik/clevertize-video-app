// A reply cut off at max_tokens fails at once with its own error: never asked again at full price, never reported as an
// empty answer. Films in an Indian script get twice the room. No live model: every answer is faked at the network layer.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "clevercut-cut-"));
process.env.ANTHROPIC_API_KEY = "test";
process.env.MAGNIFIC_API_KEY = "test";
process.env.RESEND_API_KEY = "";
process.env.PROVIDER_ALERT_EMAIL_TO = "off";
process.env.FESTIVAL_LIVE = "off";

const answers = require("./helpers/spineAnswers");
const CUT = Symbol("cut off"); // the reply reached max_tokens in the middle of the JSON
const requests = [];
let modelAnswer = null;
const usual = (body) => answers.answer({ system: body.system });
const realFetch = global.fetch;
global.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u.includes("api.magnific.com")) throw new Error("Magnific must not be called in these tests");
  if (!u.startsWith("https://api.anthropic.com")) return realFetch(url, opts);
  const body = JSON.parse(opts.body);
  requests.push(body);
  const got = await modelAnswer(body, requests.length);
  if (got instanceof Response) return got;
  const [text, stop_reason] = got === CUT ? ['@@JSON@@\n{"angles": [{"name": "The Empty Bot', "max_tokens"] : [].concat(got, "end_turn");
  return new Response(JSON.stringify({ content: [{ type: "text", text }], stop_reason }), { status: 200, headers: { "content-type": "application/json" } });
};

const { callClaude } = require("../engine/claude");
const { outputBudget, NON_LATIN_MULTIPLIER } = require("../engine/outputBudget");
const languages = require("../src/utils/languages.js");
const C = require("../engine/spines/contracts");
const briefSpine = require("../engine/spines/briefSpine");
const creativeSpine = require("../engine/spines/creativeSpine");
const scriptSpine = require("../engine/spines/scriptSpine");
const understandingSpine = require("../engine/understandingSpine");
const creative = require("../engine/creative");
const publicErrors = require("../engine/publicErrors");

const clone = (o) => JSON.parse(JSON.stringify(o));
const parse = (s) => JSON.parse(s.replace(/^@@JSON@@\n|\n@@END@@$/g, ""));
const insight = parse(answers.answer({ system: "— Checkpoint 2 – Insight ===" }));
const briefIn = (language) => C.normalizeBrief({
  ...clone(answers.brief), company: { brand: "Sharma Store", category: "Kirana" }, language: { name: language, script: languages.scriptOf(language) },
  formats: { aspect_ratios: ["9:16"], lengths_s: [20] }, campaign_type: "Storytelling",
});
const story = () => ({ ...clone(answers.concept), insight, angles: clone(answers.angles.angles.slice(0, 1)), chosen_angle_id: "a1" });
// what the user reads, through the same layer every route uses
const said = (what) => (e) => {
  assert.deepEqual(publicErrors.publicMessage(e, { area: "script" }), { status: 422, code: "REPLY_TRUNCATED", error: `${what} came back too long and got cut off. Nothing you entered is lost. Please try again.` });
  return true;
};

test.beforeEach(() => { requests.length = 0; modelAnswer = usual; });

test("the budget: one multiplier, for every script but Latin", () => {
  assert.equal(NON_LATIN_MULTIPLIER, 2);
  for (const l of languages.FILM_LANGUAGES) assert.equal(outputBudget(7000, languages.scriptOf(l)), l === "English" ? 7000 : 14000, l);
  assert.equal(outputBudget(7000), 7000, "no script known: the budget as it is");
  const files = ["engine", "engine/spines"].flatMap((d) => fs.readdirSync(path.join(__dirname, "..", d)).filter((f) => f.endsWith(".js")).map((f) => path.join(__dirname, "..", d, f)));
  const defined = files.filter((f) => /NON_LATIN_MULTIPLIER\s*=/.test(fs.readFileSync(f, "utf8"))).map((f) => path.basename(f));
  assert.deepEqual(defined, ["outputBudget.js"]);
});

test("each stage asks for the scaled budget in Punjabi and the plain one in English", async () => {
  const asked = async (language) => {
    const got = {};
    const call = async (req) => { got[req.stage] = req.maxTokens; return answers.answer(req); };
    const brief = briefIn(language);
    const { forced, ...rest } = briefSpine.buildBriefInputs({ form: { businessName: "Sharma Store", businessType: "Kirana", language, duration: "20s", creativeStyle: "Storytelling" } });
    await briefSpine.runBriefSpine({ ...rest, forced }, { call });
    await creativeSpine.runAngles({ brief, insight }, { call });
    await scriptSpine.writeScript({ concept: story(), brief: C.briefForScript(brief) }, { call });
    return got;
  };
  const english = await asked("English");
  const punjabi = await asked("Punjabi");
  assert.deepEqual([english.brief, english["creative.angles"], english["script.write"]], [3500, 7000, 7000]);
  assert.deepEqual([punjabi.brief, punjabi["creative.angles"], punjabi["script.write"]], [7000, 14000, 14000]);
});

test("a cut-off reply fails at once with its own error, and one that still reached its end marker is used", async () => {
  modelAnswer = () => CUT;
  await assert.rejects(callClaude({ stage: "x", what: "The openings", system: "s", content: "c", maxTokens: 50 }), said("The openings"));
  assert.equal(requests.length, 1);
  assert.equal("what" in requests[0] || "stage" in requests[0], false, "the names are ours, not sent to the model");
  modelAnswer = () => ['@@JSON@@\n{"a": 1}\n@@END@@', "max_tokens"];
  assert.match(await callClaude({ stage: "x", system: "s", content: "c", maxTokens: 50 }), /"a": 1/);
});

test("the Punjabi run that died: openings cut off cost one call and say so, not 'returned no angles'", async () => {
  modelAnswer = () => CUT;
  await assert.rejects(creativeSpine.runAngles({ brief: briefIn("Punjabi"), insight }), (e) => { assert.doesNotMatch(e.message, /no angles/); return said("The openings")(e); });
  assert.equal(requests.length, 1, "it was two, both at full price");
  assert.equal(requests[0].max_tokens, 14000);
});

test("an answer that is unreadable but not cut off still gets its one retry", async () => {
  modelAnswer = (body, n) => (n === 1 ? "sorry, here you go" : usual(body));
  const out = await creativeSpine.runAngles({ brief: briefIn("English"), insight });
  assert.equal(requests.length, 2);
  assert.ok(out.angles.length);
});

test("openings asked again for the two-character rule: a cut-off second answer keeps the good ones of the first", async () => {
  const three = clone(answers.angles);
  three.angles.slice(1).forEach((a) => { a.plot = "Asha, her husband Ravi and their neighbour Meena all argue over the empty bottle."; a.characters = ["Asha", "Ravi", "Meena"]; });
  modelAnswer = (body, n) => (n === 1 ? answers.J(three) : CUT);
  const out = await creativeSpine.runAngles({ brief: briefIn("English"), insight }).catch((e) => e);
  assert.equal(requests.length, 2, "it was asked again");
  assert.ok(!(out instanceof Error), `the good opening is kept: ${out.message}`);
  assert.equal(out.angles.length, 1);
});

test("the script: a cut-off first draft fails at once", async () => {
  modelAnswer = () => CUT;
  await assert.rejects(scriptSpine.writeScript({ concept: story(), brief: C.briefForScript(briefIn("Punjabi")) }), said("The script"));
  assert.equal(requests.length, 1);
});

test("the user's own script: a repair that was cut off keeps the best attempt; a first pass that was cut off fails", async () => {
  const wrong = parse(answers.scriptFor({ format: "Storytelling", script: "Latin" }));
  wrong.scenes[0].visual = "";
  modelAnswer = (body, n) => (n === 1 ? answers.J(wrong) : CUT);
  const input = { rawScript: "Asha runs out of oil. Ravi brings some.", concept: { concept: { format: "Storytelling" } }, brief: C.briefForScript(briefIn("English")) };
  const out = await scriptSpine.importScript(input);
  assert.equal(requests.length, 2);
  assert.equal(out.passed, false);
  requests.length = 0;
  modelAnswer = () => CUT;
  await assert.rejects(scriptSpine.importScript(input), said("The script"));
  assert.equal(requests.length, 1);
});

test("a scene rewrite: a cut-off second try keeps the first rewrite, a cut-off first one fails", async () => {
  const brief = C.briefForScript(briefIn("English"));
  const made = await scriptSpine.writeScript({ concept: story(), brief });
  const input = { script: made.script, header: made.header, brief, sceneIndex: 1, instruction: "She grabs her phone", storyboard: made.storyboard };
  requests.length = 0;
  modelAnswer = (body, n) => {
    if (n > 1) return CUT;
    const one = parse(usual(body));
    one.scene.visual = "Asha at the counter: a pan 😀"; // breaks a rule, so it is asked again
    one.scene.dialogue = [{ speaker: "Meena", line: "Who took it?" }];
    return answers.J(one);
  };
  const out = await scriptSpine.rewriteScene(input);
  assert.equal(requests.length, 2);
  assert.ok(out.failures.length, "its problems are listed");
  assert.match(out.script.scenes[1].visual, /Asha at the counter/);
  requests.length = 0;
  modelAnswer = () => CUT;
  await assert.rejects(scriptSpine.rewriteScene(input), said("The rewritten scene"));
  assert.deepEqual(requests.map((r) => r.max_tokens), [3000]);
  requests.length = 0;
  const punjabi = { ...clone(made.script), language: { name: "Punjabi", script: "Gurmukhi" } };
  await assert.rejects(scriptSpine.rewriteScene({ ...input, script: punjabi, brief: null }), said("The rewritten scene"));
  assert.deepEqual(requests.map((r) => r.max_tokens), [6000], "the script says which language it is, with or without its brief");
});

test("the understanding summary, Simple Studio and the old scene rewrite say so too, with no stand-in answer", async () => {
  modelAnswer = () => CUT;
  await assert.rejects(understandingSpine.generateAiUnderstanding({ businessName: "Sharma Store", businessType: "Kirana", brief: "We deliver groceries in 30 minutes", language: "Punjabi", settings: { language: "Punjabi" } }), said("The summary of your brief"));
  assert.equal(requests.length, 1);
  assert.equal(requests[0].max_tokens, 7000, "2,500, doubled for Gurmukhi, and more again for a model that counts more tokens (engine/models.js)");
  for (const [language, budget] of [["Punjabi", 8000], ["English", 4000]]) {
    requests.length = 0;
    await assert.rejects(creative.generateSimpleAdPackages({ businessName: "Sharma Store", businessType: "Kirana", brief: "We deliver groceries in 30 minutes", language, duration: "20s" }), said("The scripts"));
    assert.deepEqual(requests.map((r) => r.max_tokens), [budget], language);
  }
  requests.length = 0;
  await assert.rejects(creative.rewriteScene({ sceneText: "Visual: a pan. Audio: none", sceneIndex: 0, totalScenes: 4, instruction: "Make it night", form: { businessName: "Sharma Store", language: "Tamil" } }), said("The rewritten scene"));
  assert.deepEqual(requests.map((r) => r.max_tokens), [2400]);
});

// ---------- over HTTP, faked model ----------
test("over the API: a brief cut off in the background isn't built again in the same request, only when the user asks again", async () => {
  const { app } = require("../server");
  const db = require("../engine/db");
  const user = await db.createUser({ email: "cutoff@example.com", password: "password123", name: "Cut Off Tester" });
  const token = await db.createSession(user.id);
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const api = async (method, p, body) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${p}`, { method, headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
    return { status: res.status, json: await res.json() };
  };
  const isBrief = (b) => /You are running the Brief Spine above/.test(b.system);
  let cutBrief = true;
  modelAnswer = (body) => (isBrief(body) && cutBrief ? CUT : usual(body));
  try {
    const form = { businessName: "Sharma Store", businessType: "Kirana, Grocery & Supermarket", town: "Ludhiana", brief: "We deliver groceries in 30 minutes", language: "Punjabi", creativeStyle: "Storytelling", duration: "20s", aspectRatio: "9:16", platform: "Instagram Reels" };
    const projectId = `proj_cutoff_${Date.now()}`;
    await db.saveProject({ id: projectId, businessName: form.businessName, businessType: form.businessType, town: form.town, brief: form.brief }, user.id);
    process.env.MOCK_SPINE = "true";
    const und = await api("POST", "/api/creative/ai-understanding", { ...form, projectId });
    delete process.env.MOCK_SPINE;
    await api("PUT", `/api/creative/ai-understanding/${projectId}`, { understanding: und.json.understanding, approvalStatus: "approved" });

    const first = await api("POST", "/api/creative/directions", { ...form, projectId });
    assert.deepEqual([first.status, first.json.code], [422, "REPLY_TRUNCATED"], JSON.stringify(first.json));
    assert.match(first.json.error, /^The plan made from your brief came back too long and got cut off\./);
    assert.equal(requests.filter(isBrief).length, 1, "one call, made in the background; the request didn't pay for another");

    cutBrief = false;
    const second = await api("POST", "/api/creative/directions", { ...form, projectId });
    assert.equal(second.status, 200, JSON.stringify(second.json));
    assert.equal(requests.filter(isBrief).length, 2);

    // the openings, cut off
    requests.length = 0;
    modelAnswer = (body) => (/— Checkpoint 3 – Angles ===/.test(body.system) ? CUT : usual(body));
    const hooks = await api("POST", "/api/creative/hooks", { ...form, format: "Storytelling", direction: second.json[0], projectId });
    assert.deepEqual([hooks.status, hooks.json.code], [422, "REPLY_TRUNCATED"], JSON.stringify(hooks.json));
    assert.match(hooks.json.error, /^The openings came back too long and got cut off\./);
    assert.equal(requests.filter((b) => /— Checkpoint 3 – Angles ===/.test(b.system)).length, 1);

    // the openings, out of credit: said as an outage, after one call
    requests.length = 0;
    modelAnswer = () => new Response(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "Your credit balance is too low" } }), { status: 400, headers: { "content-type": "application/json" } });
    const broke = await api("POST", "/api/creative/hooks", { ...form, format: "Storytelling", direction: second.json[0], projectId });
    assert.deepEqual([broke.status, broke.json.code], [503, "SERVICE_UNAVAILABLE"], JSON.stringify(broke.json));
    assert.equal(requests.length, 1);
  } finally { server.close(); }
});
