// Brief Spine v2 inputs (Section 1): the questions the Brief and Settings screens ask, carried into brief.json with a
// field_status for each, the funnel stage and primary KPI the engine sets from "What should this video do for you?",
// the user's own idea expanded into three versions at the Ideas step, and projects saved before any of this existed.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "clevercut-brief-inputs-"));
process.env.ANTHROPIC_API_KEY = "test";
process.env.FESTIVAL_LIVE = "off";

const answers = require("./helpers/spineAnswers");
const requests = [];
const realFetch = global.fetch;
global.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u.startsWith("https://api.anthropic.com")) {
    const body = JSON.parse(opts.body);
    requests.push(body);
    return new Response(JSON.stringify({ content: [{ type: "text", text: answers.answer({ system: body.system }) }], stop_reason: "end_turn" }), { status: 200, headers: { "content-type": "application/json" } });
  }
  if (u.includes("api.magnific.com")) throw new Error("Magnific must not be called in these tests");
  return realFetch(url, opts);
};

const ROOT = path.join(__dirname, "..");
const bi = require("../engine/briefInputs");
const C = require("../engine/spines/contracts");
const briefSpine = require("../engine/spines/briefSpine");
const creativeSpine = require("../engine/spines/creativeSpine");
const understanding = require("../engine/understandingSpine");
const { app } = require("../server");
const db = require("../engine/db");

const FORM = { businessName: "Sharma General Store", businessType: "Kirana, Grocery & Supermarket", town: "Indore", language: "English", aspectRatio: "9:16", duration: "20s", brief: "30 minute delivery on WhatsApp" };
const INPUTS = {
  videoObjective: "Get people who ordered once to order again",
  brandAudience: "Families in the neighbourhood",
  valueProp: "Delivers in 30 minutes, no minimum order",
  audienceRegion: "Madhya Pradesh, India",
  competitors: "Big Basket, the corner supermarket",
  notes: "The owner answers WhatsApp himself",
  emotion: "Relieved",
  userIdea: "A neighbour borrows oil mid-tadka and the shop delivers before she is back home",
  brandColours: "deep green, cream",
  brandFonts: "Poppins",
};
const call = async (req) => { requests.push(req); return answers.answer(req); };
const stageName = (r) => (String(r.system || "").match(/=== RUN NOW \(CleverCut app\) — ([^=\n]+?) ===/) || [])[1] || "";

let base, server, token, userId;
test.before(async () => {
  const u = await db.createUser({ email: "brief-inputs@example.com", password: "password123", name: "Brief Inputs" });
  userId = u.id;
  token = await db.createSession(u.id);
  await new Promise((r) => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); });
});
test.after(() => server && server.close());
const api = async (method, p, body) => {
  const r = await realFetch(base + p, { method, headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
async function newProject(extra = {}) {
  const projId = `proj_bi_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  await db.saveProject({ id: projId, businessName: FORM.businessName, businessType: FORM.businessType, town: FORM.town, brief: FORM.brief, ...extra }, userId);
  return projId;
}
async function understand(projId, body) {
  process.env.MOCK_SPINE = "true";
  try {
    return await api("POST", "/api/creative/ai-understanding", { ...FORM, creativeStyle: "Storytelling", projectId: projId, ...body });
  } finally {
    delete process.env.MOCK_SPINE;
  }
}

// ---------- the objective: five funnel stages, the primary KPI from the stage ----------

test("the objective maps to one of five funnel stages, and the primary KPI always comes from that stage", () => {
  assert.deepEqual(bi.OBJECTIVE_STAGES, ["Awareness", "Consideration", "Conversion", "Retention", "Launch"]);
  assert.equal(bi.stageOf("retention / re-engagement"), "Retention");
  assert.equal(bi.stageOf("re-engage lapsed buyers"), "Retention");
  assert.equal(bi.stageOf("launch"), "Launch");
  assert.equal(bi.stageOf("sales"), "", "only the five stage names");
  assert.equal(bi.primaryKpiFor("Retention", "crm ctr"), "CRM CTR");
  assert.equal(bi.primaryKpiFor("Conversion", "Reach"), "CPA", "a KPI from another stage gives way to the stage's own");
  assert.equal(bi.primaryKpiFor("Awareness", ""), "Reach");
  assert.equal(bi.primaryKpiFor("", "CTR"), "");
  for (const [text, stage] of [["Get people who ordered once to order again", "Retention"], ["Launch our new pickle range", "Launch"], ["Get known in Vijay Nagar", "Awareness"], ["More orders this month", "Conversion"]]) {
    assert.equal(understanding.mockObjectiveStage(text), stage, text);
  }
});

// ---------- brief.json: every field carried through and tagged ----------

test("buildBriefInputs tags each field prefilled, inferred or unknown", () => {
  const u = { objective_stage: "Retention", primary_kpi: "Repeat purchase rate" };
  const inputs = briefSpine.buildBriefInputs({ form: { ...FORM, creativeStyle: "VO-led", ...INPUTS }, understanding: u });
  const st = inputs.field_status;
  for (const k of ["VIDEO_SUBJECT", "OBJECTIVE", "BUSINESS_PROBLEM", "BRAND_AUDIENCE", "VALUE_PROP", "AUDIENCE_REGION", "COMPETITORS", "NOTES", "EMOTION", "USER_IDEA", "BRAND_STYLE", "FORMAT_STYLE"]) {
    assert.equal(st[k], "prefilled", k);
  }
  assert.equal(st.OBJECTIVE_STAGE, "inferred");
  assert.equal(st.PRIMARY_KPI, "inferred");
  assert.equal(st.AUDIENCE, "inferred", "this video's audience defaults to the brand's");

  const bare = briefSpine.buildBriefInputs({ form: { ...FORM } });
  for (const k of ["VALUE_PROP", "AUDIENCE_REGION", "COMPETITORS", "NOTES", "EMOTION", "USER_IDEA", "BRAND_STYLE"]) assert.equal(bare.field_status[k], "unknown", k);
  assert.equal(bare.field_status.OBJECTIVE, "inferred", "with no answer the objective is read from the brief");
});

test("brief.json carries the v2 fields in the contract's places; research-only fields stay empty, never invented", async () => {
  const u = { objective_stage: "Retention", primary_kpi: "CRM CTR" };
  const { brief } = await briefSpine.runBriefSpine(briefSpine.buildBriefInputs({ form: { ...FORM, creativeStyle: "VO-led", ...INPUTS }, understanding: u }), { call, today: "2026-12-01" });
  assert.equal(brief.audience_region, "Madhya Pradesh, India");
  assert.equal(brief.format_style, "VO-led");
  assert.equal(brief.company.value_prop, INPUTS.valueProp);
  assert.deepEqual(brief.company.brand_style, { colours: ["deep green", "cream"], fonts: ["Poppins"] });
  assert.equal(brief.notes, INPUTS.notes);
  assert.equal(brief.emotion, "Relieved");
  assert.equal(brief.user_idea, INPUTS.userIdea);
  assert.equal(brief.objective.stage, "Retention");
  assert.equal(brief.kpis[0].name, "CRM CTR");
  assert.equal(brief.kpis[0].primary, true);
  assert.deepEqual(brief.four_c.competitors.map((c) => c.name).slice(0, 2), ["Big Basket", "the corner supermarket"]);
  assert.ok(brief.company.tone !== undefined);
  for (const k of ["audience_region", "format_style", "notes", "emotion", "business_problem", "objective", "kpis", "user_idea"]) assert.ok(k in brief, k);

  // nothing given: blank, tagged unknown. The model's answer doesn't get to fill them in.
  const bare = await briefSpine.runBriefSpine(briefSpine.buildBriefInputs({ form: { ...FORM } }), { call, today: "2026-12-01" });
  assert.equal(bare.brief.audience_region, "");
  assert.equal(bare.brief.company.value_prop, "");
  assert.equal(bare.brief.user_idea, "");
  assert.deepEqual(bare.brief.company.brand_style, { colours: [], fonts: [] });
  assert.equal(bare.brief.field_status.AUDIENCE_REGION, "unknown");
  assert.equal(creativeSpine.briefIdea(bare.brief), "", "no idea of the user's: the normal insight cards");
});

test("the three film formats stay the user's choice; nothing adds Product demo or Founder-led", () => {
  assert.deepEqual(C.FILM_FORMATS, ["UGC", "VO-led", "Storytelling"]);
  assert.equal(C.filmFormatFromBrief({ format_style: "Storytelling" }), "Storytelling");
  assert.deepEqual(Object.keys(C.FORMAT_RULES).sort(), ["Storytelling", "UGC", "VO-led"]);
});

// ---------- the AI Understanding: stage, KPI, inferred fields, what it was made from ----------

test("the AI Understanding sets the stage and KPI, lists what it inferred, and goes out of date when an answer changes", async () => {
  const projId = await newProject();
  const und = await understand(projId, { briefInputs: INPUTS, targetAudience: "" });
  assert.equal(und.status, 200, JSON.stringify(und.body));
  const u = und.body.understanding;
  assert.equal(u.objective_stage, "Retention");
  assert.ok(bi.STAGE_KPIS.Retention.primary.includes(u.primary_kpi));
  assert.deepEqual(u.inferred_fields.map((f) => f.field), ["OBJECTIVE_STAGE", "PRIMARY_KPI", "AUDIENCE", "PLATFORMS"], "no platform was picked, so the default is shown too");
  assert.equal(u.inferred_fields[0].question, "Funnel stage");
  assert.equal(u.source_inputs.audienceRegion, INPUTS.audienceRegion);
  assert.equal(typeof u.source_inputs_hash, "string");

  // approving with the same answers works; with a changed answer it's refused as out of date
  const changed = await api("PUT", `/api/creative/ai-understanding/${projId}`, { understanding: u, approvalStatus: "approved", briefInputs: { ...INPUTS, emotion: "Excited" } });
  assert.equal(changed.status, 409);
  assert.equal(changed.body.code, "UNDERSTANDING_OUTDATED");
  assert.match(understanding.describeOutdatedReasons(changed.body.reasons), /your brief details/);
  const ok = await api("PUT", `/api/creative/ai-understanding/${projId}`, { understanding: u, approvalStatus: "approved", briefInputs: INPUTS });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
});

// ---------- the user's own idea: three versions at the Ideas step ----------

test("an idea given on the Brief step comes back as three versions (Polished, Sharper, Bolder); the Ideas box only steers Regenerate", async () => {
  const projId = await newProject();
  const und = await understand(projId, { briefInputs: INPUTS });
  assert.equal((await api("PUT", `/api/creative/ai-understanding/${projId}`, { understanding: und.body.understanding, approvalStatus: "approved", briefInputs: INPUTS })).status, 200);
  requests.length = 0;
  const dirs = await api("POST", "/api/creative/directions", { ...FORM, creativeStyle: "Storytelling", projectId: projId, briefInputs: INPUTS });
  assert.equal(dirs.status, 200, JSON.stringify(dirs.body));
  assert.deepEqual(dirs.body.map((c) => c.version), ["Polished", "Sharper", "Bolder"]);
  assert.ok(dirs.body.every((c) => c.userIdea && c.insight && c.insight.lens && c.ideaAngle && c.ideaAngle.hooks.length));
  const sent = requests.map((r) => JSON.stringify(r.messages || ""));
  assert.ok(requests.some((r) => stageName(r) === "Section 5b – Existing idea expansion"));
  assert.ok(sent.some((t) => t.includes("borrows oil mid-tadka")), "the idea reaches the spine inside brief.json");
  assert.ok(!requests.some((r) => stageName(r) === "Checkpoint 2 – Insight"), "no separate insight cards");

  // Regenerate: the typed text is a note on the same three versions, never a new idea
  requests.length = 0;
  const regen = await api("POST", "/api/creative/directions", { ...FORM, creativeStyle: "Storytelling", projectId: projId, briefInputs: INPUTS, regenerate: { steer: "funnier", previous: dirs.body.map((c) => c.title) } });
  assert.equal(regen.status, 200, JSON.stringify(regen.body));
  assert.equal(regen.body.length, 3);
  const regenSent = JSON.stringify(requests.at(-1).messages || "");
  assert.ok(regenSent.includes("USER NOTE") && regenSent.includes("funnier") && regenSent.includes("PREVIOUS VERSIONS"));

  // the picked version goes straight to its openings: no angle generation
  requests.length = 0;
  const hooks = await api("POST", "/api/creative/hooks", { ...FORM, format: "Storytelling", direction: { ...dirs.body[1], source: "ai" }, projectId: projId });
  assert.equal(hooks.status, 200, JSON.stringify(hooks.body));
  assert.equal(hooks.body.length, 2);
  assert.ok(hooks.body.every((h) => h.userIdea && h.angle && h.insight.lens === dirs.body[1].insight.lens));
  assert.ok(!requests.some((r) => stageName(r) === "Checkpoint 3 – Angles"));
});

test("a blank \"Who should watch it?\" stays the user's blank in brief.json: inferred from the brand audience, never the AI's text", async () => {
  const projId = await newProject();
  const und = await understand(projId, { briefInputs: INPUTS, targetAudience: "" });
  const u = und.body.understanding;
  assert.equal(u.source_inputs.videoAudience, "");
  assert.equal((await api("PUT", `/api/creative/ai-understanding/${projId}`, { understanding: { ...u, primary_kpi: "CRM CTR" }, approvalStatus: "approved", briefInputs: INPUTS })).status, 200);
  // the studio's Ideas request fills a blank audience with the understanding's own text
  const dirs = await api("POST", "/api/creative/directions", { ...FORM, creativeStyle: "Storytelling", projectId: projId, briefInputs: INPUTS, targetAudience: "AI-written audience summary" });
  assert.equal(dirs.status, 200, JSON.stringify(dirs.body));
  const saved = await db.getProjectById(projId, userId);
  const b = (saved.aiUnderstanding || saved.creativeDNA.aiUnderstanding).brief_json;
  assert.equal(b.field_status.AUDIENCE, "inferred");
  assert.equal(b.kpis[0].name, "CRM CTR", "the KPI the user picked at the Understanding step");
  assert.ok(!JSON.stringify(b).includes("AI-written audience summary"));
  // typing an audience afterwards is a change to the brief details
  assert.equal(understanding.explainUnderstandingOutdated(u, FORM.brief, null, null, undefined, { ...INPUTS, targetAudience: "Office managers" })[0].part, "inputs");
});

test("an understanding made without the new questions (Simple Studio) records none of them", async () => {
  const projId = await newProject();
  const und = await understand(projId, { targetAudience: "Families" });
  assert.equal(und.status, 200);
  assert.equal(und.body.understanding.source_inputs, undefined);
  assert.equal(und.body.understanding.source_inputs_hash, undefined);
});

// ---------- projects from before these questions existed ----------

test("a project saved before the new questions still runs: never out of date for them, never asked for the objective", async () => {
  const projId = await newProject();
  const und = await understand(projId, {});
  const old = { ...und.body.understanding };
  for (const k of ["source_inputs", "source_inputs_hash", "objective_stage", "primary_kpi", "inferred_fields"]) delete old[k];
  // approved as it was saved then (no briefInputs sent), then reopened with the brand audience prefilled from the profile
  assert.equal((await api("PUT", `/api/creative/ai-understanding/${projId}`, { understanding: old, approvalStatus: "approved" })).status, 200);
  const reopened = { ...bi.pickBriefInputs({}), brandAudience: "Families in the neighbourhood" };
  assert.equal(understanding.explainUnderstandingOutdated(old, FORM.brief, null, null, undefined, reopened).length, 0);
  const dirs = await api("POST", "/api/creative/directions", { ...FORM, creativeStyle: "Storytelling", projectId: projId, briefInputs: reopened });
  assert.equal(dirs.status, 200, JSON.stringify(dirs.body));
  assert.ok(dirs.body.length >= 1 && !dirs.body[0].userIdea, "the normal idea cards");
  // filling in a new question is a change like any other
  assert.equal(understanding.explainUnderstandingOutdated(old, FORM.brief, null, null, undefined, { ...reopened, notes: "x" })[0].part, "inputs");
  // its brief.json is built from the same basis as before, so reopening doesn't rebuild it
  const saved = await db.getProjectById(projId, userId);
  const stored = saved.aiUnderstanding || (saved.creativeDNA && saved.creativeDNA.aiUnderstanding);
  assert.ok(stored && stored.brief_json, "brief.json kept");
  assert.equal(stored.brief_json.user_idea !== undefined, true);
});

// ---------- the studio ----------

test("client: the staleness check mirrors the server's, old understandings included", async () => {
  const g = await import("../src/utils/guardrails.js");
  const u = { source_brief: "b", source_inputs: bi.pickBriefInputs(INPUTS) };
  assert.equal(g.explainUnderstandingOutdatedClient(u, "b", null, null, undefined, INPUTS).length, 0);
  assert.deepEqual(g.explainUnderstandingOutdatedClient(u, "b", null, null, undefined, { ...INPUTS, emotion: "Calm" }).map((r) => r.part), ["inputs"]);
  assert.equal(g.explainUnderstandingOutdatedClient({ source_brief: "b" }, "b", null, null, undefined, { brandAudience: "x" }).length, 0);
  assert.equal(g.explainUnderstandingOutdatedClient({ source_brief: "b" }, "b", null, null, undefined, { notes: "x" }).length, 1);
  assert.equal(g.describeOutdatedReasons([{ part: "inputs" }]), "Changed since this version was made: your brief details.");
});

test("studio: the Brief and Settings screens ask the spine's questions, word for word, with no new step", () => {
  const guided = fs.readFileSync(path.join(ROOT, "src/components/GuidedStudio.jsx"), "utf8");
  const brief = guided.slice(guided.indexOf("export function Screen02Brief("), guided.indexOf("export function Screen03Settings("));
  const settings = guided.slice(guided.indexOf("export function Screen03Settings("), guided.indexOf("export function Screen04Idea("));
  for (const q of ["What do you need a video of?", "What should this video do for you?", "Which country or region are your customers in?", "Who are your main competitors?", "What makes you different?", "Who is it for?", "Who should watch it?", "How does your brand sound?", "Anything else we should know?", "How should viewers feel?", "Your own idea"]) {
    assert.ok(brief.includes(q), q);
  }
  assert.ok(settings.includes('label="Brand colours"') && settings.includes('label="Brand fonts"'));
  assert.ok(settings.includes("director-settings-logo-asset") && settings.indexOf('label="Brand colours"') > settings.indexOf("director-settings-logo-asset"), "beside the logo");
  // the objective is required, except for a project whose understanding was made before the question existed
  assert.ok(brief.includes("requireObjective && !String(userContext.videoObjective || '').trim()"));
  const appSrc = fs.readFileSync(path.join(ROOT, "src/App.jsx"), "utf8");
  assert.ok(appSrc.includes("requireObjective={!aiUnderstanding || Boolean(aiUnderstanding.source_inputs && aiUnderstanding.source_inputs.videoObjective)}"));
  assert.equal((appSrc.match(/briefInputs: pickBriefInputs\(userContext\)/g) || []).length, 3, "understanding, approval and ideas requests");
  assert.ok(appSrc.includes("...pickBriefInputs(userContext),\n") || appSrc.includes("...pickBriefInputs(userContext),\r\n"), "saved with the draft");
  // the brand tone isn't asked twice: the Brief shows the profile's
  assert.ok(brief.includes("userContext.brandTone") && !brief.includes("updateUserContext('brandTone'"));
  // the Understanding step shows what was inferred, for confirmation
  const und = fs.readFileSync(path.join(ROOT, "src/components/v2/ScreenUnderstanding.jsx"), "utf8");
  assert.ok(und.includes('data-testid="understanding-inferred-fields"') && und.includes("We filled these in. Please check them"));
  // a new film starts its own answers blank; brand-level ones carry over within the same business only
  const reset = appSrc.slice(appSrc.indexOf("// Reset film-specific inputs while strictly preserving brand profile"), appSrc.indexOf("localStorage.setItem('clevertize_user_context', JSON.stringify(clearBrand ? {} : brand));"));
  for (const k of ["videoObjective: ''", "notes: ''", "emotion: ''", "userIdea: ''", "...(business || clearBrand ? {"]) assert.ok(reset.includes(k), k);
  // opening a project brings back its own answers, never the ones the film open before it left behind
  assert.ok(appSrc.includes("const own = pickBriefInputs(madeFrom && madeFrom.source_inputs);"));
});
