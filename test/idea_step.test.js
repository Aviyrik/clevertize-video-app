// The "Choose a Creative Idea" step. The box under the cards is steering for Regenerate only: what the user types
// is direction for new idea cards, never the idea itself, and nothing after this step reads it. Continue needs a
// picked card. A typed idea used to reach the story with no insight lens and fail at Stage 06 ("The approved story
// is missing lens for the script header"); that path is gone, so every idea reaching the story is a generated card
// carrying a complete lens — and the server refuses anything else.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "clevercut-idea-step-"));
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
const { resolveIdeaSelection, heldTypedIdea, isIdeaCard } = require("../src/context/studioReducer");
const { app } = require("../server");
const db = require("../engine/db");

const FORM = { businessName: "Sharma General Store", businessType: "Kirana, Grocery & Supermarket", town: "Indore", language: "English", aspectRatio: "9:16", duration: "20s", brief: "30 minute delivery on WhatsApp" };
const TYPED = "A neighbour borrows oil mid-tadka and the shop delivers before she is back home";
const stage = (r) => (String(r.system || "").match(/=== RUN NOW \(CleverCut app\) — ([^=\n]+?) ===/) || [])[1] || "";
const contentOf = (r) => JSON.stringify(r.messages || r.content || "");
const call = async (req) => { requests.push(req); return (override && override(String(req.system || ""))) || answers.answer(req); };
// what a studio from before this change sent for a typed idea
const typedDirection = (text) => ({ title: text, isCustom: true, source: "custom" });

let base, server, token, userId;
test.before(async () => {
  const u = await db.createUser({ email: "idea-step@example.com", password: "password123", name: "Idea Step" });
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
  const projId = `proj_idea_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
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
const HEADER_FIELDS = ["brand", "objective", "film_format", "angle", "lens", "hook", "ending", "mood", "language"];

// ---------- typed text never reaches the story ----------

test("a typed idea is refused before anything is generated: openings, framings and story all need a picked card", async () => {
  const { projId, style } = await atIdeasStep();
  requests.length = 0;
  for (const [route, extra] of [["/api/creative/hooks", {}], ["/api/creative/plots", {}], ["/api/creative/story", { hook: { hookLine: "Bhabhi, thoda tel milega?" } }]]) {
    const r = await api("POST", route, { ...FORM, format: style, direction: typedDirection(TYPED), projectId: projId, ...extra });
    assert.equal(r.status, 409, `${route}: ${JSON.stringify(r.body)}`);
    assert.equal(r.body.code, "IDEA_CARD_REQUIRED");
    assert.match(r.body.error, /Pick one of the idea cards/);
  }
  // nothing was asked of the model, and nothing it was sent holds the typed text
  assert.equal(requests.length, 0);
  // the same for anything that isn't a card with a complete insight
  for (const direction of [null, { title: "Everyday Relatable" }, { title: "x", insight: { lens: "", tension: "t" } }, { title: "x", insight: { lens: "1, L", tension: "" } }, { ...typedDirection(TYPED), insight: answers.insight.tensions[0] }]) {
    const r = await api("POST", "/api/creative/hooks", { ...FORM, format: style, direction, projectId: projId });
    assert.equal(r.status, 409, JSON.stringify(direction));
    assert.equal(r.body.code, "IDEA_CARD_REQUIRED");
  }
  assert.equal(requests.length, 0);
});

test("the Creative Spine has no stage that reads typed text, and refuses to be handed one", async () => {
  assert.equal(creativeSpine.runIdeaInsight, undefined, "the own-idea stage is gone");
  const inputs = briefSpine.buildBriefInputs({ form: { ...FORM, creativeStyle: "Storytelling" } });
  const { brief } = await briefSpine.runBriefSpine(inputs, { call, today: "2026-12-01" });
  const ins = await creativeSpine.runInsight({ brief }, { call });
  await assert.rejects(creativeSpine.runAngles({ brief, insight: ins.tensions[0].insight, user_idea: TYPED }, { call }), { code: "HANDOFF_VIOLATION" });
  const an = await creativeSpine.runAngles({ brief, insight: ins.tensions[0].insight }, { call });
  await assert.rejects(creativeSpine.runConcept({ brief, insight: ins.tensions[0].insight, angle: an.angles[0], user_idea: TYPED }, { call }), { code: "HANDOFF_VIOLATION" });
  // the user's own idea reaches the Creative Spine only inside brief.json (Brief step, Section 1d), never as a stage
  // input and never from the Ideas step's typed text
  await assert.rejects(creativeSpine.runIdeaExpansion({ brief, user_idea: TYPED }, { call }), { code: "HANDOFF_VIOLATION" });
  assert.equal(creativeSpine.briefIdea({ ...brief, user_idea: TYPED }), "", "a model-written user_idea is not the user's");
});

test("an opening built on a different idea isn't turned into a story (a saved draft's opening built on typed text)", async () => {
  const { projId, dirs, style } = await atIdeasStep();
  const card = { ...dirs[0], source: "ai" };
  const hooks = await api("POST", "/api/creative/hooks", { ...FORM, format: style, direction: card, projectId: projId });
  // the opening a pre-change draft holds: built on the typed idea, its insight has the typed text and no lens
  const oldOpening = { ...hooks.body[0], insight: { lens: "", tension: TYPED, fear: "", desire: "", human_truth: "", locked: false } };
  requests.length = 0;
  const r = await api("POST", "/api/creative/story", { ...FORM, format: style, direction: card, hook: oldOpening, projectId: projId });
  assert.equal(r.status, 409);
  assert.equal(r.body.code, "OPENING_STALE");
  // and an opening for another card
  const other = { ...hooks.body[0], insight: dirs[1].insight };
  assert.equal((await api("POST", "/api/creative/story", { ...FORM, format: style, direction: card, hook: other, projectId: projId })).body.code, "OPENING_STALE");
  assert.equal(requests.length, 0, "refused before the model is asked");
  // a typed opening on the Opening screen (a separate feature, no idea card inside) still works with a picked card
  const typedOpening = await api("POST", "/api/creative/story", { ...FORM, format: style, direction: card, hook: { hookLine: "Bhabhi, thoda tel milega?" }, projectId: projId });
  assert.equal(typedOpening.status, 200, JSON.stringify(typedOpening.body));
  assert.deepEqual(typedOpening.body.concept.insight, dirs[0].insight);
});

test("a story saved from a typed idea (no lens) is still refused at Script, and can't be rebuilt from that idea", async () => {
  const { projId, dirs, style } = await atIdeasStep();
  const card = { ...dirs[0], source: "ai" };
  const hooks = await api("POST", "/api/creative/hooks", { ...FORM, format: style, direction: card, projectId: projId });
  const story = await api("POST", "/api/creative/story", { ...FORM, format: style, direction: card, hook: hooks.body[0], projectId: projId });
  const broken = JSON.parse(JSON.stringify(story.body));
  broken.concept.insight = { lens: "", tension: TYPED, fear: "", desire: "", human_truth: "", locked: false };
  const old = await api("POST", "/api/creative/synthesize-script", { form: { ...FORM, creativeStyle: style }, creativeDNA: { story: broken }, projectId: projId });
  assert.equal(old.status, 409);
  assert.equal(old.body.code, "CONCEPT_INCOMPLETE");
  // the studio's rebuild, as an old studio would send it (the typed direction): refused
  const rebuildTyped = await api("POST", "/api/creative/story", { ...FORM, format: style, direction: typedDirection(TYPED), hook: hooks.body[0], projectId: projId });
  assert.equal(rebuildTyped.body.code, "IDEA_CARD_REQUIRED");
});

// ---------- a regenerated card carries through to a working script ----------

test("a regenerated card goes Opening → Story → Script exactly like an original one, header complete", async () => {
  const { projId, dirs, style } = await atIdeasStep();
  const regen = await api("POST", "/api/creative/directions", { ...FORM, creativeStyle: style, projectId: projId, regenerate: { steer: "office colleagues, light humour", previous: dirs.map((d) => d.title) } });
  assert.equal(regen.status, 200, JSON.stringify(regen.body));
  const picked = { ...regen.body[1], source: "ai" };
  assert.ok(picked.insight.lens && picked.insight.tension, "a regenerated card carries a complete insight");
  requests.length = 0;
  const hooks = await api("POST", "/api/creative/hooks", { ...FORM, format: style, direction: picked, projectId: projId });
  assert.equal(hooks.status, 200, JSON.stringify(hooks.body));
  const story = await api("POST", "/api/creative/story", { ...FORM, format: style, direction: picked, hook: hooks.body[0], projectId: projId });
  assert.equal(story.status, 200, JSON.stringify(story.body));
  assert.deepEqual(story.body.concept.insight, picked.insight, "the story is built on the picked card's insight");
  assert.ok(!requests.some((r) => contentOf(r).includes("office colleagues, light humour")), "the steering text went to Regenerate only, not to openings or story");
  const syn = await api("POST", "/api/creative/synthesize-script", { form: { ...FORM, creativeStyle: style }, creativeDNA: { direction: picked, ideaSource: "ai", story: story.body }, projectId: projId });
  assert.equal(syn.status, 200, JSON.stringify(syn.body));
  for (const k of HEADER_FIELDS) assert.ok(String(syn.body.header[k] || "").trim(), `script header has ${k}`);
  assert.equal(syn.body.header.lens, picked.insight.lens);
});

test("an original card still works unchanged", async () => {
  const { projId, dirs, style } = await atIdeasStep();
  const card = { ...dirs[0], source: "ai" };
  const hooks = await api("POST", "/api/creative/hooks", { ...FORM, format: style, direction: card, projectId: projId });
  const story = await api("POST", "/api/creative/story", { ...FORM, format: style, direction: card, hook: hooks.body[0], projectId: projId });
  assert.equal(story.body.concept.idea_source, "engine");
  const syn = await api("POST", "/api/creative/synthesize-script", { form: { ...FORM, creativeStyle: style }, creativeDNA: { story: story.body }, projectId: projId });
  assert.equal(syn.status, 200, JSON.stringify(syn.body));
  assert.equal(syn.body.header.lens, dirs[0].insight.lens);
});

// ---------- the Creative Spine keeps every header field filled ----------

test("generated ideas with no lens are asked again", async () => {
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
  override = (sys) => (/Checkpoint 4 – Story & format ===/.test(sys)
    ? answers.J({ ...answers.concept, concept: { ...answers.concept.concept, hook: { line: "Oil khatam?" }, ending_payoff: "", mood: "" } })
    : null);
  try {
    const co = await creativeSpine.runConcept({ brief, insight: ins.tensions[0].insight, angle: an.angles[0], angles: an.angles }, { call });
    assert.equal(co.concept.concept.hook.pattern, an.angles[0].hooks[0].pattern);
    assert.equal(co.concept.concept.hook.line, "Oil khatam?");
    assert.equal(co.concept.concept.ending_payoff, an.angles[0].hooks[0].payoff);
    assert.equal(co.concept.concept.mood, an.angles[0].mood);
    const out = await scriptSpine.writeScript({ concept: co.concept, brief: C.briefForScript(brief) }, { call });
    for (const k of ["angle", "lens", "hook", "ending", "mood"]) assert.ok(String(out.header[k] || "").trim(), `header ${k}`);
  } finally {
    override = null;
  }
});

// ---------- Regenerate (unchanged) ----------

test("Regenerate: three new cards steered by the typed text, different from the shown ones; nothing approved changes", async () => {
  const { projId, dirs, style } = await atIdeasStep();
  const before = await db.getProjectById(projId, userId);
  requests.length = 0;
  const steer = "office colleagues on a Monday morning, light humour";
  const regen = await api("POST", "/api/creative/directions", { ...FORM, creativeStyle: style, projectId: projId, regenerate: { steer, previous: dirs.map((d) => d.title) } });
  assert.equal(regen.status, 200, JSON.stringify(regen.body));
  assert.equal(regen.body.length, 3);
  const ins = requests.filter((r) => stage(r) === "Checkpoint 2 – Insight");
  assert.equal(ins.length, 1);
  const sent = contentOf(ins[0]);
  assert.ok(sent.includes("USER STEER") && sent.includes(steer));
  assert.ok(sent.includes("PREVIOUS IDEAS") && dirs.every((d) => sent.includes(d.title)));
  assert.match(ins[0].system, /not the idea itself/i);
  assert.equal(requests.filter((r) => /You are running the Brief Spine above/.test(r.system)).length, 0);
  assert.ok(regen.body.every((c) => !dirs.some((d) => d.id === c.id)));
  const after = await db.getProjectById(projId, userId);
  assert.deepEqual(after.aiUnderstanding, before.aiUnderstanding);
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
  const projId = `proj_idea_unapproved_${Date.now()}`;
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
  assert.ok(sent.includes("x".repeat(500)) && !sent.includes("x".repeat(501)));
  assert.ok(sent.includes("ok title") && !sent.includes("zzq-odd-shape"));
});

// ---------- the studio: idea selection and reopened drafts ----------

test("the studio only ever builds on a card: no custom or extended path, typed text ignored", () => {
  const card = { id: "tension_1", title: "Oil runs out", insight: answers.insight.tensions[0] };
  assert.deepEqual(resolveIdeaSelection(card).direction, { ...card, source: "ai" });
  assert.equal(resolveIdeaSelection(card).ideaSource, "ai");
  assert.equal(resolveIdeaSelection(null).direction, null, "nothing picked: no idea");
  assert.equal(resolveIdeaSelection(typedDirection(TYPED)).direction, null, "a typed idea is not a card");
  assert.equal(resolveIdeaSelection(null, card).direction.id, "tension_1", "a loader with nothing picked falls back to a card, never to typed text");
  assert.equal(resolveIdeaSelection(null, typedDirection(TYPED)).direction, null);
  assert.equal(resolveIdeaSelection.length, 1, "no typed-text parameter");
  assert.ok(isIdeaCard(card) && !isIdeaCard(typedDirection(TYPED)) && !isIdeaCard(null));
});

test("a saved draft that holds a typed idea is recognised (and a finished video, or a picked card, is not)", () => {
  const typedHooks = [{ id: "a1", insight: { lens: "", tension: TYPED } }];
  // the live-site shape: typed text, no picked card, openings and a story built on it
  assert.ok(heldTypedIdea({ stages: { customDirection: TYPED, selectedDirection: null, hooksList: typedHooks, selectedHook: typedHooks[0], storyWorldData: { concept: {} } } }));
  // stages kept inside creativeDNA (local file store), and a draft snapshot that recorded the typed direction
  assert.ok(heldTypedIdea({ creativeDNA: { stages: { customDirection: TYPED, hooksList: typedHooks } } }));
  assert.ok(heldTypedIdea({ creativeDNA: { ideaSource: "custom" } }));
  assert.ok(heldTypedIdea({ creativeDNA: { draft: { guided: { appCreativeDNA: { direction: typedDirection(TYPED) } } } } }));
  // not: a finished video, a picked card with steering text, or steering text with nothing built on it yet
  assert.ok(!heldTypedIdea({ videoUrl: "https://x/v.mp4", creativeDNA: { ideaSource: "custom" } }));
  assert.ok(!heldTypedIdea({ stages: { customDirection: "steer", selectedDirection: { id: "t1" }, hooksList: [{}] } }));
  assert.ok(!heldTypedIdea({ stages: { customDirection: "steer", selectedDirection: null, hooksList: [] } }));
  assert.ok(!heldTypedIdea(null));
});

const guided = fs.readFileSync(path.join(__dirname, "../src/components/GuidedStudio.jsx"), "utf8").replace(/\r\n/g, "\n");
const appSrc = fs.readFileSync(path.join(__dirname, "../src/App.jsx"), "utf8").replace(/\r\n/g, "\n");
const ideaScreen = guided.slice(guided.indexOf("export function Screen04Idea"), guided.indexOf("export function Screen05Opening"));
const panel = ideaScreen.slice(ideaScreen.indexOf('data-testid="steer-ideas-panel"'), ideaScreen.indexOf("{/* Navigation */}"));
const nav = ideaScreen.slice(ideaScreen.indexOf("{/* Navigation */}"));

test("Ideas screen: the box is steering only, and says so", () => {
  assert.ok(panel.includes("What you type here is used to generate new idea cards above — it isn’t used as the idea itself. Pick one of the cards to continue."));
  assert.ok(!/Write your idea|makes this your idea|own creative idea|Start with my idea|Have your own creative idea|Continue with my idea/.test(ideaScreen), "no copy offering the typed text as the idea");
  assert.ok(panel.includes('data-testid="regenerate-ideas-btn"') && panel.includes("cc-btn--secondary"));
  // Enter in the box regenerates; it never continues
  const box = panel.slice(panel.indexOf("<textarea"), panel.indexOf("/>", panel.indexOf("<textarea")));
  assert.ok(box.includes("handleRegenerate()") && !box.includes("onContinue"));
  // typing doesn't touch the picked card, and picking a card doesn't clear the steering
  assert.ok(box.includes("onChange={(e) => setSteerText(e.target.value)}"));
  const pick = ideaScreen.slice(ideaScreen.indexOf("const handleSelectIdea"), ideaScreen.indexOf("const handleRegenerate"));
  assert.ok(!pick.includes("setSteerText"));
});

test("Ideas screen: Continue needs a picked card and is visibly disabled until then", () => {
  assert.ok(ideaScreen.includes("const canContinue = Boolean(selectedDirection) && !isLoadingDirections && !isRegenerating;"));
  assert.ok(nav.includes("disabled={!canContinue}"));
  assert.ok(nav.includes("backgroundColor: canContinue ? 'var(--cc-action)' : 'var(--cc-raised)'"), "not green while disabled");
  assert.ok(nav.includes("cursor: canContinue ? 'pointer' : 'not-allowed'"));
  assert.ok(nav.includes("Pick an idea card to continue"), "says what's needed");
  assert.ok(!nav.includes("steerText"), "Continue doesn't depend on the box at all");
  // cards can be picked from the keyboard (they are the only way on)
  assert.ok(ideaScreen.includes('role="radiogroup"') && ideaScreen.includes('role="radio"') && ideaScreen.includes("aria-checked={isSelected}"));
  assert.ok(/onKeyDown=\{\(e\) => \{\s*if \(e\.key === 'Enter' \|\| e\.key === ' '\)/.test(ideaScreen));
});

test("Ideas screen: Regenerate's loading state, and a failure keeps the shown cards", () => {
  assert.ok(ideaScreen.includes("aria-busy={isRegenerating ? 'true' : undefined}"));
  assert.ok(ideaScreen.includes("opacity: isRegenerating ? 0.45 : 1"));
  assert.ok(panel.includes("isRegenerating ? 'Regenerating ideas…' : 'Regenerate ideas'"));
  assert.ok(panel.includes('role="alert"') && panel.includes("regenerateError"));
  const handler = appSrc.slice(appSrc.indexOf("const handleRegenerateIdeas"), appSrc.indexOf("// 3. Fetching Hooks"));
  assert.ok(handler.indexOf("throw new Error") < handler.indexOf("setDirectionsList(data)"));
  assert.ok(!/setDirectionsList\(\[\]\)/.test(handler));
  assert.ok(handler.includes("Your current ideas are still here"));
  assert.ok(handler.includes("setSelectedDirection(null)"), "the user picks from the new set");
  assert.ok(!handler.includes("setCustomDirection("), "the steering stays in the box for another try");
});

test("App: nothing is picked for the user, Continue never falls back, and refusals bring the user back to Ideas", () => {
  const load = appSrc.slice(appSrc.indexOf("const loadCreativeDirections"), appSrc.indexOf("const handleRegenerateIdeas"));
  assert.ok(load.includes("setSelectedDirection(null)") && !/setSelectedDirection\(rec\)/.test(load), "no card is pre-picked");
  const ideaScreenUse = appSrc.slice(appSrc.indexOf("<Screen04Idea"), appSrc.indexOf("<Screen05Opening"));
  assert.ok(ideaScreenUse.includes("const ideaSel = resolveIdeaSelection(selectedDirection);") && ideaScreenUse.includes("if (!activeD) return;"));
  assert.ok(!/resolveIdeaSelection\([^)]*customDirection/.test(appSrc), "typed text is never passed as the idea");
  assert.ok(!appSrc.includes("{ title: customDirection"), "no direction built from typed text");
  assert.ok(appSrc.includes("['IDEA_CARD_REQUIRED', 'OPENING_STALE'].includes(data.code)"));
  // a reopened draft that held a typed idea goes to Ideas with the reason, its openings and story cleared
  const reopen = appSrc.slice(appSrc.indexOf("if (heldTypedIdea(proj))"), appSrc.indexOf("const restoredProductPhoto"));
  for (const s of ["setSelectedDirection(null)", "setHooksList([])", "setSelectedHook(null)", "setStoryWorldData(null)", "setStudioStage('idea')", "setIdeaStepNotice("]) assert.ok(reopen.includes(s), s);
  assert.ok(!reopen.includes("setScenes("), "a written script is left as it is");
});
