// The user's own idea on the Ideas step, and Regenerate.
// A typed idea used to reach Script with no insight lens ("The approved story is missing lens for the script
// header"): the Creative Spine now derives the insight from what the user wrote (Section 5b), so it reaches Script
// exactly like a generated idea. Regenerate replaces the idea cards, steered by the typed text, and nothing else.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "clevercut-own-idea-"));
process.env.ANTHROPIC_API_KEY = "test";
process.env.FESTIVAL_LIVE = "off";

const answers = require("./helpers/spineAnswers");
const requests = [];
let override = null; // (system) => answer text | null, set by a test to change one stage's answer
const realFetch = global.fetch;
global.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u.startsWith("https://api.anthropic.com")) {
    const body = JSON.parse(opts.body);
    requests.push(body);
    const text = (override && override(String(body.system || ""))) || answers.answer({ system: body.system });
    return new Response(JSON.stringify({ content: [{ type: "text", text }], stop_reason: "end_turn" }), { status: 200, headers: { "content-type": "application/json" } });
  }
  if (u.includes("api.magnific.com")) throw new Error("Magnific must not be called in these tests");
  return realFetch(url, opts);
};

const C = require("../engine/spines/contracts");
const briefSpine = require("../engine/spines/briefSpine");
const creativeSpine = require("../engine/spines/creativeSpine");
const scriptSpine = require("../engine/spines/scriptSpine");
const { app } = require("../server");
const db = require("../engine/db");

const FORM = { businessName: "Sharma General Store", businessType: "Kirana, Grocery & Supermarket", town: "Indore", language: "English", aspectRatio: "9:16", duration: "20s", brief: "30 minute delivery on WhatsApp" };
const OWN_IDEA = "A neighbour borrows oil mid-tadka and the shop delivers before she is back home";
const stage = (r) => (String(r.system || "").match(/=== RUN NOW \(CleverCut app\) — ([^=\n]+?) ===/) || [])[1] || "";
const contentOf = (r) => JSON.stringify(r.messages || r.content || "");
const call = async (req) => { requests.push(req); return (override && override(String(req.system || ""))) || answers.answer(req); };

let base, server, token, userId;
test.before(async () => {
  const u = await db.createUser({ email: "own-idea@example.com", password: "password123", name: "Own Idea" });
  userId = u.id;
  token = await db.createSession(u.id);
  await new Promise((r) => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); });
});
test.after(() => server && server.close());
const api = async (method, p, body) => {
  const r = await realFetch(base + p, { method, headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};

// a project with an approved understanding and its first three idea cards, as the studio has at the Ideas step
async function atIdeasStep(style = "Storytelling") {
  const projId = `proj_own_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  await db.saveProject({ id: projId, businessName: FORM.businessName, businessType: FORM.businessType, town: FORM.town, brief: FORM.brief }, userId);
  process.env.MOCK_SPINE = "true";
  const und = await api("POST", "/api/creative/ai-understanding", { ...FORM, creativeStyle: style, projectId: projId });
  delete process.env.MOCK_SPINE;
  assert.equal(und.status, 200, JSON.stringify(und.body));
  assert.equal((await api("PUT", `/api/creative/ai-understanding/${projId}`, { understanding: und.body.understanding, approvalStatus: "approved" })).status, 200);
  const dirs = await api("POST", "/api/creative/directions", { ...FORM, creativeStyle: style, projectId: projId });
  assert.equal(dirs.status, 200, JSON.stringify(dirs.body));
  return { projId, dirs: dirs.body, style };
}
// exactly what resolveIdeaSelection sends for a typed idea
const typed = (text) => ({ title: text, isCustom: true, source: "custom" });

// ---------- Part 1: a typed idea reaches Script ----------

test("a typed idea reaches Script: the Creative Spine derives its insight (with a lens) from what the user wrote", async () => {
  const { projId, style } = await atIdeasStep();
  requests.length = 0;
  const hooks = await api("POST", "/api/creative/hooks", { ...FORM, format: style, direction: typed(OWN_IDEA), projectId: projId });
  assert.equal(hooks.status, 200, JSON.stringify(hooks.body));
  const own = requests.filter((r) => stage(r) === "Checkpoint 2 – Insight (own idea)");
  assert.equal(own.length, 1, "the insight is derived once, from the typed idea");
  assert.ok(contentOf(own[0]).includes(OWN_IDEA), "the derivation reads what the user wrote");
  const anglesCall = requests.find((r) => stage(r) === "Checkpoint 3 – Angles");
  assert.ok(contentOf(anglesCall).includes(OWN_IDEA), "the angles are built on the user's idea, not a replacement");
  assert.ok(contentOf(anglesCall).includes(answers.ownIdeaInsight.lens), "and on the derived insight");
  const card = hooks.body[0];
  assert.equal(card.insight.lens, answers.ownIdeaInsight.lens);
  assert.equal(card.userIdea, OWN_IDEA);

  requests.length = 0;
  const story = await api("POST", "/api/creative/story", { ...FORM, format: style, direction: typed(OWN_IDEA), hook: card, projectId: projId });
  assert.equal(story.status, 200, JSON.stringify(story.body));
  assert.equal(requests.filter((r) => stage(r) === "Checkpoint 2 – Insight (own idea)").length, 0, "Story reuses the insight the angles were built on");
  const concept = story.body.concept;
  assert.equal(concept.insight.lens, answers.ownIdeaInsight.lens);
  assert.equal(concept.insight.tension, answers.ownIdeaInsight.tension);
  assert.equal(concept.insight.human_truth, answers.ownIdeaInsight.human_truth);
  assert.equal(concept.idea_source, "user_submitted");
  assert.ok(contentOf(requests.find((r) => stage(r) === "Checkpoint 4 – Story & format")).includes(OWN_IDEA), "the concept keeps the user's idea as its core");

  const syn = await api("POST", "/api/creative/synthesize-script", { form: { ...FORM, creativeStyle: style }, creativeDNA: { direction: typed(OWN_IDEA), ideaSource: "custom", story: story.body }, projectId: projId });
  assert.equal(syn.status, 200, JSON.stringify(syn.body));
  for (const k of ["brand", "objective", "film_format", "angle", "lens", "hook", "ending", "mood", "language"]) {
    assert.ok(String(syn.body.header[k] || "").trim(), `script header has ${k}`);
  }
  assert.equal(syn.body.header.lens, answers.ownIdeaInsight.lens);
});

test("a typed idea with a typed opening (no angle card) still gets its insight derived at Story", async () => {
  const { projId, style } = await atIdeasStep();
  requests.length = 0;
  const story = await api("POST", "/api/creative/story", { ...FORM, format: style, direction: typed(OWN_IDEA), hook: { hookLine: "Bhabhi, thoda tel milega?" }, projectId: projId });
  assert.equal(story.status, 200, JSON.stringify(story.body));
  assert.equal(requests.filter((r) => stage(r) === "Checkpoint 2 – Insight (own idea)").length, 1);
  assert.equal(story.body.concept.insight.lens, answers.ownIdeaInsight.lens);
  const syn = await api("POST", "/api/creative/synthesize-script", { form: { ...FORM, creativeStyle: style }, creativeDNA: { story: story.body }, projectId: projId });
  assert.equal(syn.status, 200, JSON.stringify(syn.body));
  assert.ok(syn.body.header.lens && syn.body.header.angle && syn.body.header.hook);
});

test("an angle card built on a different typed idea is not trusted for a new one: the insight is derived again", async () => {
  const { projId, style } = await atIdeasStep();
  const hooks = await api("POST", "/api/creative/hooks", { ...FORM, format: style, direction: typed("An older idea the user replaced"), projectId: projId });
  requests.length = 0;
  const story = await api("POST", "/api/creative/story", { ...FORM, format: style, direction: typed(OWN_IDEA), hook: hooks.body[0], projectId: projId });
  assert.equal(story.status, 200);
  const own = requests.filter((r) => stage(r) === "Checkpoint 2 – Insight (own idea)");
  assert.equal(own.length, 1);
  assert.ok(contentOf(own[0]).includes(OWN_IDEA));
});

test("a project saved before the fix (story with no lens) recovers: Script still refuses it, a rebuilt story passes", async () => {
  const { projId, style } = await atIdeasStep();
  const hooks = await api("POST", "/api/creative/hooks", { ...FORM, format: style, direction: typed(OWN_IDEA), projectId: projId });
  const story = await api("POST", "/api/creative/story", { ...FORM, format: style, direction: typed(OWN_IDEA), hook: hooks.body[0], projectId: projId });
  const broken = JSON.parse(JSON.stringify(story.body));
  broken.concept.insight.lens = "";
  const old = await api("POST", "/api/creative/synthesize-script", { form: { ...FORM, creativeStyle: style }, creativeDNA: { story: broken }, projectId: projId });
  assert.equal(old.status, 409);
  assert.equal(old.body.code, "CONCEPT_INCOMPLETE", "the studio's existing retry rebuilds the story on this code");
  assert.match(old.body.error, /missing lens/);
  // the studio's retry: /story again with the same direction and an old angle card whose insight has no lens
  const oldCard = { ...hooks.body[0], insight: { ...hooks.body[0].insight, lens: "" }, userIdea: undefined };
  const rebuilt = await api("POST", "/api/creative/story", { ...FORM, format: style, direction: typed(OWN_IDEA), hook: oldCard, projectId: projId });
  assert.equal(rebuilt.status, 200);
  assert.ok(rebuilt.body.concept.insight.lens);
  const syn = await api("POST", "/api/creative/synthesize-script", { form: { ...FORM, creativeStyle: style }, creativeDNA: { story: rebuilt.body }, projectId: projId });
  assert.equal(syn.status, 200, JSON.stringify(syn.body));
});

test("picking a generated card is unchanged: its own insight is used and no own-idea stage runs", async () => {
  const { projId, dirs, style } = await atIdeasStep();
  requests.length = 0;
  const hooks = await api("POST", "/api/creative/hooks", { ...FORM, format: style, direction: { ...dirs[0], source: "ai" }, projectId: projId });
  const story = await api("POST", "/api/creative/story", { ...FORM, format: style, direction: { ...dirs[0], source: "ai" }, hook: hooks.body[0], projectId: projId });
  assert.equal(requests.filter((r) => stage(r) === "Checkpoint 2 – Insight (own idea)").length, 0);
  assert.ok(!contentOf(requests.find((r) => stage(r) === "Checkpoint 3 – Angles")).includes("USER_IDEA"));
  assert.deepEqual(story.body.concept.insight, dirs[0].insight);
  assert.equal(hooks.body[0].userIdea, undefined);
  assert.equal(story.body.concept.idea_source, "engine");
  const syn = await api("POST", "/api/creative/synthesize-script", { form: { ...FORM, creativeStyle: style }, creativeDNA: { story: story.body }, projectId: projId });
  assert.equal(syn.status, 200, JSON.stringify(syn.body));
  assert.equal(syn.body.header.lens, dirs[0].insight.lens);
});

test("an own-idea answer with no lens is asked again; still none is a clear error at Opening, not at Script", async () => {
  const inputs = briefSpine.buildBriefInputs({ form: { ...FORM, creativeStyle: "Storytelling" } });
  const { brief } = await briefSpine.runBriefSpine(inputs, { call, today: "2026-12-01" });
  let n = 0;
  override = (sys) => (/Insight \(own idea\) ===/.test(sys) ? (n++ === 0 ? answers.J({ ...answers.ownIdeaInsight, lens: "" }) : null) : null);
  try {
    const ok = await creativeSpine.runIdeaInsight({ brief, user_idea: OWN_IDEA }, { call });
    assert.equal(n, 2, "asked again");
    assert.equal(ok.insight.lens, answers.ownIdeaInsight.lens);
    override = (sys) => (/Insight \(own idea\) ===/.test(sys) ? answers.J({ ...answers.ownIdeaInsight, lens: "" }) : null);
    await assert.rejects(creativeSpine.runIdeaInsight({ brief, user_idea: OWN_IDEA }, { call }), (e) => e.code === "INSIGHT_INCOMPLETE" && /insight behind your idea/.test(e.message));
  } finally {
    override = null;
  }
});

test("generated ideas with no lens are asked again too (the same header field, the other path)", async () => {
  const inputs = briefSpine.buildBriefInputs({ form: { ...FORM, creativeStyle: "Storytelling" } });
  const { brief } = await briefSpine.runBriefSpine(inputs, { call, today: "2026-12-01" });
  let n = 0;
  override = (sys) => (/— Checkpoint 2 – Insight ===/.test(sys) && n++ === 0 ? answers.J({ ...answers.insight, lens: "" }) : null);
  try {
    const r = await creativeSpine.runInsight({ brief }, { call });
    assert.equal(n, 2);
    assert.equal(r.lens, answers.insight.lens);
  } finally {
    override = null;
  }
});

test("every Script header field the concept supplies is filled from the chosen angle when the concept answer leaves it out", async () => {
  const inputs = briefSpine.buildBriefInputs({ form: { ...FORM, creativeStyle: "Storytelling" } });
  const { brief } = await briefSpine.runBriefSpine(inputs, { call, today: "2026-12-01" });
  const ins = await creativeSpine.runInsight({ brief }, { call });
  const an = await creativeSpine.runAngles({ brief, insight: ins.tensions[0].insight }, { call });
  // the concept comes back with a hook that has no pattern, and no ending or mood
  override = (sys) => (/Checkpoint 4 – Story & format ===/.test(sys)
    ? answers.J({ ...answers.concept, concept: { ...answers.concept.concept, hook: { line: "Oil khatam?" }, ending_payoff: "", mood: "" } })
    : null);
  try {
    const co = await creativeSpine.runConcept({ brief, insight: ins.tensions[0].insight, angle: an.angles[0], angles: an.angles }, { call });
    assert.equal(co.concept.concept.hook.pattern, an.angles[0].hooks[0].pattern, "the hook keeps the chosen angle's pattern");
    assert.equal(co.concept.concept.hook.line, "Oil khatam?", "and the concept's own line");
    assert.equal(co.concept.concept.ending_payoff, an.angles[0].hooks[0].payoff, "the ending is the hook's payoff (Section 10)");
    assert.equal(co.concept.concept.mood, an.angles[0].mood);
    const out = await scriptSpine.writeScript({ concept: co.concept, brief: C.briefForScript(brief) }, { call });
    for (const k of ["angle", "lens", "hook", "ending", "mood"]) assert.ok(String(out.header[k] || "").trim(), `header ${k}`);
  } finally {
    override = null;
  }
});

// ---------- Part 2: Regenerate on the Ideas step ----------

test("Regenerate: three new cards steered by the typed text, different from the shown ones; nothing approved changes", async () => {
  const { projId, dirs, style } = await atIdeasStep();
  const before = await db.getProjectById(projId, userId);
  requests.length = 0;
  const steer = "office colleagues on a Monday morning, light humour";
  const regen = await api("POST", "/api/creative/directions", { ...FORM, creativeStyle: style, projectId: projId, regenerate: { steer, previous: dirs.map((d) => d.title) } });
  assert.equal(regen.status, 200, JSON.stringify(regen.body));
  assert.equal(regen.body.length, 3);
  const ins = requests.filter((r) => stage(r) === "Checkpoint 2 – Insight");
  assert.equal(ins.length, 1, "one generation call");
  const sent = contentOf(ins[0]);
  assert.ok(sent.includes("USER STEER") && sent.includes(steer), "the typed text is sent as steering");
  assert.ok(sent.includes("PREVIOUS IDEAS") && dirs.every((d) => sent.includes(d.title)), "the shown cards are sent so the new ones differ");
  assert.match(ins[0].system, /not the idea itself|not an idea to copy/i, "steering is direction for the generator, not the idea");
  assert.equal(requests.filter((r) => /You are running the Brief Spine above/.test(r.system)).length, 0, "brief.json is not rebuilt");
  assert.ok(regen.body.every((c) => !dirs.some((d) => d.id === c.id)), "new cards get new ids");
  const after = await db.getProjectById(projId, userId);
  assert.deepEqual(after.aiUnderstanding, before.aiUnderstanding, "understanding, brief.json and approval untouched");
  assert.equal(after.brief, before.brief);
});

test("Regenerate with an empty box asks for different ideas, with no steering", async () => {
  const { projId, dirs, style } = await atIdeasStep();
  requests.length = 0;
  const regen = await api("POST", "/api/creative/directions", { ...FORM, creativeStyle: style, projectId: projId, regenerate: { steer: "   ", previous: dirs.map((d) => d.title) } });
  assert.equal(regen.status, 200);
  const sent = contentOf(requests.find((r) => stage(r) === "Checkpoint 2 – Insight"));
  assert.ok(sent.includes("PREVIOUS IDEAS"));
  assert.ok(!sent.includes("USER STEER"));
});

test("Regenerate keeps the same checks as the first load: an unapproved understanding is refused", async () => {
  const projId = `proj_own_unapproved_${Date.now()}`;
  await db.saveProject({ id: projId, businessName: FORM.businessName, businessType: FORM.businessType, brief: FORM.brief }, userId);
  process.env.MOCK_SPINE = "true";
  await api("POST", "/api/creative/ai-understanding", { ...FORM, creativeStyle: "Storytelling", projectId: projId });
  delete process.env.MOCK_SPINE;
  const regen = await api("POST", "/api/creative/directions", { ...FORM, creativeStyle: "Storytelling", projectId: projId, regenerate: { steer: "anything", previous: [] } });
  assert.equal(regen.status, 409);
  assert.equal(regen.body.code, "UNDERSTANDING_NOT_APPROVED");
});

test("Regenerate input is bounded: long steering is cut, odd shapes are ignored", async () => {
  const { projId, style } = await atIdeasStep();
  requests.length = 0;
  const regen = await api("POST", "/api/creative/directions", { ...FORM, creativeStyle: style, projectId: projId, regenerate: { steer: "x".repeat(5000), previous: [{ odd: "zzq-odd-shape" }, "ok title", 7] } });
  assert.equal(regen.status, 200);
  const sent = contentOf(requests.find((r) => stage(r) === "Checkpoint 2 – Insight"));
  assert.ok(sent.includes("x".repeat(500)) && !sent.includes("x".repeat(501)), "steering is capped at 500 characters");
  assert.ok(sent.includes("ok title") && !sent.includes("zzq-odd-shape"));
});

// ---------- the Ideas screen ----------

const guided = fs.readFileSync(path.join(__dirname, "../src/components/GuidedStudio.jsx"), "utf8").replace(/\r\n/g, "\n");
const appSrc = fs.readFileSync(path.join(__dirname, "../src/App.jsx"), "utf8").replace(/\r\n/g, "\n");
const ideaScreen = guided.slice(guided.indexOf("export function Screen04Idea"), guided.indexOf("export function Screen05Opening"));
const panel = ideaScreen.slice(ideaScreen.indexOf('data-testid="own-idea-input-panel"'), ideaScreen.indexOf("{/* Navigation */}"));

test("Ideas screen: Regenerate sits in the own-idea panel, apart from Continue, and both say what they do", () => {
  assert.ok(panel.includes('data-testid="regenerate-ideas-btn"'), "Regenerate is inside the own-idea panel");
  assert.ok(panel.includes("cc-btn--secondary"), "Regenerate is a secondary action (Continue is the one green action)");
  assert.ok(!panel.includes("cc-btn--primary"));
  assert.ok(panel.includes("Regenerate ideas"));
  assert.match(panel, /makes this your idea[\s\S]*uses it as direction for 3 new idea cards/, "the panel says Continue uses the text as the idea, Regenerate as direction");
  assert.ok(ideaScreen.includes("'Continue with my idea'"), "Continue says it will use the typed idea");
  assert.ok(ideaScreen.indexOf('data-testid="idea-continue-btn"') > ideaScreen.indexOf("{/* Navigation */}"), "Continue stays in the bottom bar");
});

test("Ideas screen: a loading state while it runs, and a failure keeps the shown cards", () => {
  assert.ok(ideaScreen.includes("aria-busy={isRegenerating ? 'true' : undefined}"), "the cards are marked busy");
  assert.ok(ideaScreen.includes("opacity: isRegenerating ? 0.45 : 1"), "and dimmed, not removed");
  assert.ok(panel.includes("isRegenerating ? 'Regenerating ideas…' : 'Regenerate ideas'"));
  assert.ok(panel.includes('role="alert"') && panel.includes("regenerateError"));
  assert.match(ideaScreen, /disabled=\{isLoadingDirections \|\| isRegenerating \|\|/, "Continue waits for it");
  const handler = appSrc.slice(appSrc.indexOf("const handleRegenerateIdeas"), appSrc.indexOf("// 3. Fetching Hooks"));
  assert.ok(handler.indexOf("throw new Error") < handler.indexOf("setDirectionsList(data)"), "cards are replaced only after a good answer");
  assert.ok(!/setDirectionsList\(\[\]\)/.test(handler), "a failure never empties the cards");
  assert.ok(handler.includes("Your current ideas are still here"));
  assert.ok(handler.includes("setCustomDirection('')"), "the steering text is not left behind as the user's idea");
  assert.ok(handler.includes("regenerate: { steer, previous:"));
  assert.ok(appSrc.includes("onRegenerate={handleRegenerateIdeas}"));
});
