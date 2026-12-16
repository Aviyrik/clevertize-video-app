// The film's language and the audience's region, carried through both studios (Brief Spine 1.2.0, Script Spine 2.3.0):
// only dialogue and VO are in the chosen language and its script (S-M2) — titles, hooks, summaries, Visual fields,
// the Context Block and frame descriptions stay in English, apart from writing the camera sees inside a scene (S-M5);
// the region shapes casting, the setting and the frames (B-M21, S-M18) and is never India by default; the ten
// languages are the same in both studios; S-M7 allows up to about 12 words a line.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "clevercut-language-region-"));
process.env.ANTHROPIC_API_KEY = "test";
process.env.FESTIVAL_LIVE = "off";

const answers = require("./helpers/spineAnswers");
const ROOT = path.join(__dirname, "..");
const SIMPLE_PROMPT = /Generate exactly 3 complete, distinct, and realistic Ad Packages/;

// Simple Studio package answers, queued per test; everything else is answered like the spine tests do
const requests = [];
let simpleQueue = [];
let modelDown = false;
const realFetch = global.fetch;
global.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u.startsWith("https://api.anthropic.com")) {
    const body = JSON.parse(opts.body);
    requests.push(body);
    if (modelDown) return new Response(JSON.stringify({ type: "error", error: { type: "overloaded_error", message: "Overloaded" } }), { status: 529, headers: { "content-type": "application/json" } });
    const content = body.messages && body.messages[0] && body.messages[0].content;
    const isSimple = SIMPLE_PROMPT.test(String(body.system || ""));
    const text = isSimple ? (simpleQueue.shift() || simpleAnswer({ language: "English" })) : answers.answer({ system: body.system, content });
    return new Response(JSON.stringify({ content: [{ type: "text", text }], stop_reason: "end_turn" }), { status: 200, headers: { "content-type": "application/json" } });
  }
  if (u.includes("api.magnific.com")) throw new Error("Magnific must not be called in these tests");
  return realFetch(url, opts);
};

const languages = require("../engine/languages");
const C = require("../engine/spines/contracts");
const briefSpine = require("../engine/spines/briefSpine");
const scriptSpine = require("../engine/spines/scriptSpine");
const creativeSpine = require("../engine/spines/creativeSpine");
const storyboard = require("../engine/spines/storyboard");
const { runScriptGate } = require("../engine/gate");
const creative = require("../engine/creative");
const { app } = require("../server");
const db = require("../engine/db");

const MR = { dialogue: ["अरे, तेल संपलं!", "दादा, एक बाटली पाठवा.", "घ्या ताई, तीस मिनिटांत.", "आता फोडणी छान होईल."], cta: "आजच ऑर्डर करा!" };
/** Three Simple Studio packages; `allMarathi` writes every field in Marathi (the reported bug). */
function simpleAnswer({ language = "Marathi", allMarathi = false, sign = false } = {}) {
  const en = language === "English";
  const say = (i) => (en ? ["The oil just ran out!", "One bottle please.", "Here, in thirty minutes.", "Now the tadka is perfect."][i] : MR.dialogue[i]);
  const pkg = (n) => ({
    id: `pkg_${n}`,
    angle: "Problem & Relief",
    title: allMarathi ? "तेल संपलं? काळजी नको" : "Oil ran out? No worries",
    hookHeadline: allMarathi ? "फोडणीच्या मध्येच तेल संपतं" : "The oil runs out mid-tadka",
    narrativeSummary: allMarathi ? "एक गृहिणी दुकानाला मेसेज करते आणि तेल तीस मिनिटांत येतं." : "A home cook messages the shop and the oil arrives in thirty minutes.",
    callToAction: en ? "Order on WhatsApp today!" : MR.cta,
    setting: allMarathi ? "पुण्यातील एक लहान स्वयंपाकघर" : "A small kitchen in a Pune flat, evening light",
    characters: { lead: "Home cook", customer: "Shop boy" },
    scenes: [0, 1, 2, 3].map((i) => ({
      sceneNumber: i + 1,
      beat: ["Hook", "Build", "Turn", "Resolution"][i],
      visual: allMarathi
        ? "ती रिकामी बाटली गरम कढईवर उलटी धरते."
        : i === 1 && sign
          ? `She types on her phone; the WhatsApp screen reads "${en ? "One bottle of oil please" : "दादा, एक बाटली तेल पाठवा"}".`
          : "She tilts an empty oil bottle over a hot pan in the small kitchen.",
      dialogue: `${i === 2 ? "Shop boy" : "Home cook"}: "${say(i)}"`,
    })),
  });
  return `@@JSON@@\n${JSON.stringify({ packages: [pkg(1), pkg(2), pkg(3)] })}\n@@END@@`;
}
const SIMPLE_ARGS = { businessName: "Joshi Kirana", businessType: "Kirana, Grocery & Supermarket", town: "Pune", brief: "30 minute delivery on WhatsApp", duration: "20s", aspectRatio: "9:16", creativeStyle: "Storytelling" };
const simpleRequests = () => requests.filter((r) => SIMPLE_PROMPT.test(String(r.system || "")));
const userText = (r) => String((r.messages && r.messages[0] && r.messages[0].content) || "");

test("the ten film languages are the same in both studios, each written in its own script", () => {
  const TEN = ["English", "Hindi", "Marathi", "Bengali", "Gujarati", "Punjabi", "Tamil", "Telugu", "Kannada", "Malayalam"];
  assert.deepEqual(languages.FILM_LANGUAGES, TEN);
  const clientList = fs.readFileSync(path.join(ROOT, "src/utils/languages.js"), "utf8");
  assert.ok(clientList.includes(`export const FILM_LANGUAGES = [${TEN.map((l) => `'${l}'`).join(", ")}];`), "the studios' list matches the engine's");
  const simple = fs.readFileSync(path.join(ROOT, "src/components/v2/SimpleBusinessStudio.jsx"), "utf8");
  const guided = fs.readFileSync(path.join(ROOT, "src/components/GuidedStudio.jsx"), "utf8");
  assert.ok(simple.includes("const POPULAR_LANGUAGES = FILM_LANGUAGES;") && guided.includes("const LANGUAGES = FILM_LANGUAGES;"), "both pickers use the one list");
  const scripts = { English: "Latin", Hindi: "Devanagari", Marathi: "Devanagari", Bengali: "Bengali", Gujarati: "Gujarati", Punjabi: "Gurmukhi", Tamil: "Tamil", Telugu: "Telugu", Kannada: "Kannada", Malayalam: "Malayalam" };
  for (const [name, script] of Object.entries(scripts)) {
    assert.equal(briefSpine.languageOf(name).script, script, `${name} → ${script} (brief.language.script)`);
    const b = briefSpine.buildBriefInputs({ form: { businessName: "x", brief: "y", language: name } });
    assert.equal(b.forced.language.script, script, `${name} reaches the brief inputs with its script`);
  }
  assert.equal(briefSpine.languageOf("Hinglish").script, "Devanagari", "a film made in Hinglish before it left the list still opens");
});

test("Simple Studio: only the dialogue is in Marathi; the title, hook, summary, setting and every Visual field are in English", async () => {
  requests.length = 0;
  simpleQueue = [simpleAnswer({ allMarathi: true }), simpleAnswer({ sign: true })];
  const pkgs = await creative.generateSimpleAdPackages({ ...SIMPLE_ARGS, language: "Marathi", audienceRegion: "Maharashtra, India" });
  const calls = simpleRequests();
  assert.equal(calls.length, 2, "an answer written all in Marathi is sent back once");
  const sys = String(calls[0].system);
  assert.ok(sys.includes("ONLY the spoken words are in Marathi") && sys.includes("ALWAYS IN ENGLISH, never in Marathi"), "the prompt scopes the language to the spoken words (S-M2)");
  assert.ok(sys.includes("written in Devanagari script"));
  assert.ok(sys.includes("The one exception (S-M5)"), "writing seen inside a scene follows the film language");
  assert.ok(!/Indian local businesses/.test(sys), "no India default in the role line");
  assert.ok(userText(calls[1]).includes("LANGUAGE CORRECTION (S-M2)"));
  assert.ok(/Package 1 title is not in English/.test(userText(calls[1])) && /scene 1 visual is not in English/.test(userText(calls[1])));
  assert.equal(pkgs.length, 3);
  for (const p of pkgs) {
    for (const k of ["title", "hookHeadline", "narrativeSummary", "setting"]) assert.ok(!/[ऀ-ॿ]/.test(p[k]), `${k} in English`);
    for (const sc of p.scenes) {
      assert.ok(!/[ऀ-ॿ]/.test(languages.withoutQuoted(sc.visual)), "visual in English");
      assert.ok(/[ऀ-ॿ]/.test(sc.dialogue), "dialogue in Devanagari");
    }
  }
  assert.ok(pkgs[0].scenes[1].visual.includes("दादा, एक बाटली तेल पाठवा"), "the phone screen's words stay in Marathi (S-M5)");
  assert.deepEqual(creative.simplePackagesLanguageProblems(pkgs, { script: "Devanagari", brand: SIMPLE_ARGS.businessName }), []);
});

test("Simple Studio: a second answer in the wrong language is a plain error, never canned packages", async () => {
  requests.length = 0;
  simpleQueue = [simpleAnswer({ allMarathi: true }), simpleAnswer({ allMarathi: true })];
  await assert.rejects(
    () => creative.generateSimpleAdPackages({ ...SIMPLE_ARGS, language: "Marathi" }),
    (e) => e.status === 422 && e.code === "LANGUAGE_CHECK_FAILED" && /dialogue in Marathi and the descriptions in English/.test(e.message)
  );
});

test("Simple Studio: the region shapes casting and setting; left blank it is never India by default", async () => {
  requests.length = 0;
  simpleQueue = [simpleAnswer({ sign: true })];
  await creative.generateSimpleAdPackages({ ...SIMPLE_ARGS, language: "Marathi", audienceRegion: "Maharashtra, India" });
  let [call] = simpleRequests();
  assert.ok(String(call.system).includes("AUDIENCE REGION (B-M21, S-M18): Maharashtra, India. Character names, faces and appearance, wardrobe, accents, the setting and the background all follow this region."));
  assert.ok(userText(call).includes("AUDIENCE REGION: Maharashtra, India"));

  requests.length = 0;
  simpleQueue = [simpleAnswer({ language: "English" })];
  await creative.generateSimpleAdPackages({ ...SIMPLE_ARGS, town: "London", language: "English" });
  [call] = simpleRequests();
  assert.ok(String(call.system).includes("AUDIENCE REGION: not given. Do not assume India or any other country by default (B-M21). Let the business's own location (London)"));
  assert.ok(userText(call).includes("AUDIENCE REGION: not given"));
  assert.ok(String(call.system).includes("Everything is in natural conversational English"));
});

test("Simple Studio fallback: hook headline in English; languages it has no lines for get the real error", async () => {
  modelDown = true;
  try {
    const mr = await creative.generateSimpleAdPackages({ ...SIMPLE_ARGS, language: "Marathi" });
    for (const p of mr) assert.ok(!/[ऀ-ॿ]/.test(p.hookHeadline), "the curated hook headline is English");
    await assert.rejects(() => creative.generateSimpleAdPackages({ ...SIMPLE_ARGS, language: "Tamil" }), "no Marathi lines in a Tamil film");
  } finally {
    modelDown = false;
  }
});

test("Simple Studio's form asks for the region and sends it; the endpoint passes it to the prompt", async () => {
  const simple = fs.readFileSync(path.join(ROOT, "src/components/v2/SimpleBusinessStudio.jsx"), "utf8");
  assert.ok(simple.includes("Which country or region are your customers in?") && simple.includes('data-testid="simple-audience-region"'));
  assert.ok(simple.includes("audienceRegion: audienceRegion.trim(),"), "sent with the request");
  assert.ok(simple.includes("draft.audienceRegion ??"), "kept in the draft");
  const appSrc = fs.readFileSync(path.join(ROOT, "src/App.jsx"), "utf8");
  assert.ok(appSrc.includes("initialAudienceRegion={userContext.audienceRegion || ''}"));

  const u = await db.createUser({ email: "language-region@example.com", password: "password123", name: "Language Region" });
  const token = await db.createSession(u.id);
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  try {
    requests.length = 0;
    simpleQueue = [simpleAnswer({ sign: true })];
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/creative/simple-packages`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ ...SIMPLE_ARGS, language: "Marathi", audienceRegion: "Maharashtra, India" }),
    });
    assert.equal(res.status, 200);
    assert.ok(userText(simpleRequests()[0]).includes("AUDIENCE REGION: Maharashtra, India"), "the region reaches the Simple Studio prompt");
    const understandingCall = requests.find((r) => !SIMPLE_PROMPT.test(String(r.system || "")));
    assert.ok(understandingCall && userText(understandingCall).includes("Maharashtra, India"), "and Simple Studio's own understanding step");
  } finally {
    server.close();
  }
});

function gateScript({ script = "Devanagari", language = "Hindi", mutate = () => {} } = {}) {
  const base = JSON.parse(answers.scriptFor({ format: "Storytelling", script, language }).replace(/^@@JSON@@\n|\n@@END@@$/g, ""));
  const header = { brand: "a", objective: "a", platform_format: "a", film_format: "a", angle: "a", lens: "a", hook: "a", ending: "a", mood: "a", moment: "a", language: "a" };
  const brief = C.briefForScript({ ...answers.brief, language: { name: language, script }, rtbs: [{ claim: "30-minute delivery", proof: "x" }] });
  const s = C.normalizeScript({ ...base, format: "Storytelling", length_s: 20, language: { name: language, script } });
  s.scenes = s.scenes.map((x, i) => ({ ...x, n: i + 1, beat: ["Hook", "Real moment", "Turn", "Payoff"][i] }));
  mutate(s);
  return runScriptGate(s, { header, brief, storyboard: storyboard.buildStoryboard(s, base.frames) });
}

test("Director Mode gate (S-M2): Visual fields, the Context Block and frames in English; quoted in-scene writing may follow the film language", () => {
  const ok = gateScript();
  assert.equal(ok.checks.find((c) => c.id === "english_fields").status, "pass", "Hindi dialogue, English visuals, Hindi phone screen in quotes");
  const bad = gateScript({ mutate: (s) => { s.scenes[0].visual = "आशा गरम कढ़ाई पर खाली बोतल झुकाती है।"; } });
  assert.ok(bad.failures.some((f) => f.startsWith('Scene 1 visual must be in English: "आशा गरम कढ़ाई पर खाली बोतल झुकाती है।" — write it in English. The crew\'s notes are always English; only what the viewer reads or hears is in Hindi (S-M2).')), bad.failures.join(" | "));
  const prop = gateScript({ mutate: (s) => { s.scenes[0].visual = "Asha lifts an empty steel हळद डबी from the shelf."; } });
  assert.ok(prop.failures.some((f) => f.includes('Scene 1 visual must be in English: "हळद डबी" — write it in English')), "the repair is told which words");
  const ctx = gateScript({ mutate: (s) => { s.context_block.setting.location = "छोटी रसोई"; } });
  assert.ok(ctx.failures.some((f) => /Context Block setting must be in English/.test(f)));
  assert.ok(ctx.failures.some((f) => /^Frame 1 setting_light must be in English/.test(f)), "the frame descriptions are checked too");
  const sign = gateScript({ mutate: (s) => { s.scenes[0].visual = 'Asha stands at the stove under a shop sign that reads "ताज़ा तेल".'; } });
  assert.equal(sign.checks.find((c) => c.id === "english_fields").status, "pass", "a sign's words in quotes follow the film language (S-M5)");
});

test("Director Mode: Marathi and Tamil films pass the gate in their own scripts, with the phone screen in the film's language (S-M5)", () => {
  for (const [language, script] of [["Marathi", "Devanagari"], ["Tamil", "Tamil"]]) {
    const g = gateScript({ language, script });
    assert.ok(g.passed, `${language}: ${g.failures.join(" | ")}`);
    assert.equal(g.checks.find((c) => c.id === "language").status, "pass");
  }
  const latin = gateScript({ language: "Tamil", script: "Tamil", mutate: (s) => { s.scenes[0].dialogue[0].line = "The oil just ran out!"; } });
  assert.ok(latin.failures.some((f) => /is not in Tamil/.test(f)), "an English line in a Tamil film fails");
});

test("Director Mode: the region reaches the Creative and Script Spine prompts, the Context Block and every frame description", async () => {
  requests.length = 0;
  const call = async (req) => { requests.push(req); return answers.answer(req); };
  const form = { businessName: "Joshi Kirana", businessType: "Kirana, Grocery & Supermarket", town: "Pune", language: "Marathi", aspectRatio: "9:16", duration: "20s", brief: "30 minute delivery on WhatsApp", creativeStyle: "Storytelling" };
  const inputs = briefSpine.buildBriefInputs({ form: { ...form, audienceRegion: "Maharashtra, India" } });
  const { brief } = await briefSpine.runBriefSpine(inputs, { call, today: "2026-12-15" });
  assert.equal(brief.audience_region, "Maharashtra, India", "brief.json audience_region");
  assert.deepEqual(brief.language, { name: "Marathi", script: "Devanagari" }, "brief.json language.script");
  const ins = await creativeSpine.runInsight({ brief }, { call });
  assert.ok(String(requests[requests.length - 1].system).includes("AUDIENCE REGION (B-M21, S-M18): Maharashtra, India."), "the Creative Spine is told the region");
  assert.ok(String(requests[requests.length - 1].system).includes("LANGUAGE (S-M2): everything the viewer reads or hears is in Marathi, Devanagari script"));
  const an = await creativeSpine.runAngles({ brief, insight: ins.tensions[0].insight }, { call });
  const co = await creativeSpine.runConcept({ brief, insight: ins.tensions[0].insight, angle: an.angles[0], angles: an.angles }, { call });
  const out = await scriptSpine.writeScript({ concept: co.concept, brief: C.briefForScript(brief) }, { call });
  const scriptCall = requests.find((r) => /— write the script/.test(String(r.system)));
  assert.ok(String(scriptCall.system).includes("AUDIENCE REGION (B-M21, S-M18): Maharashtra, India.") && String(scriptCall.system).includes('The Context Block setting "region" is that region.'));
  assert.equal(out.script.context_block.setting.region, "Maharashtra, India", "the Context Block names the region");
  for (const fr of out.storyboard.frames) assert.ok(fr.setting_light.startsWith("Maharashtra, India"), `frame ${fr.scene} carries the region`);
  assert.ok(out.gate.passed, out.gate.failures.join(" | "));
  assert.ok(out.script.scenes.every((sc) => sc.dialogue.every((d) => /[ऀ-ॿ]/.test(d.line))), "Marathi dialogue in Devanagari");
});

test("Director Mode: a blank region stays unknown in brief.json and the spines are told not to assume India", async () => {
  requests.length = 0;
  const call = async (req) => { requests.push(req); return answers.answer(req); };
  const form = { businessName: "Rose Bakery", businessType: "Bakery", town: "London", language: "English", aspectRatio: "9:16", duration: "20s", brief: "Fresh sourdough every morning", creativeStyle: "Storytelling" };
  const { brief } = await briefSpine.runBriefSpine(briefSpine.buildBriefInputs({ form }), { call, today: "2026-12-15" });
  assert.equal(brief.audience_region, "", "never filled in by default");
  assert.notEqual(brief.field_status.AUDIENCE_REGION, "prefilled");
  await creativeSpine.runInsight({ brief }, { call });
  const sys = String(requests[requests.length - 1].system);
  assert.ok(sys.includes("AUDIENCE REGION: not given (live research is off). Do not assume India or any other country by default (B-M21). Let the business's own city (London)"));
  assert.ok(sys.includes("LANGUAGE (S-M2): English throughout."));
});

test("S-M7: up to about 12 words a line in a 5-second scene, in the gate and the format rules", () => {
  const { MAX_LINE_WORDS } = require("../engine/gate");
  assert.equal(MAX_LINE_WORDS, 13, "about 12, with one word of slack");
  for (const f of ["UGC", "Storytelling"]) assert.ok(C.FORMAT_RULES[f].dialogue.includes("up to about 12 words in a 5-second scene"), f);
  const g = gateScript({ language: "English", script: "Latin", mutate: (s) => { s.scenes[0].dialogue[0].line = "One two three four five six seven eight nine ten eleven twelve"; } });
  assert.ok(!g.failures.some((f) => /keep it to about 12/.test(f)));
});

// Script Spine 2.4.0, S-M2: two kinds of text. What the viewer reads or hears (dialogue, VO, supers, callouts, CTA,
// disclaimers, in-scene writing) is in brief.language; what the crew reads is English. In the Context Block's brand
// elements, logo_placement and captions are crew notes, while supers, callouts, cta and disclaimers are viewer text.
test("S-M2 2.4.0: brand elements' on-screen text follows the film language; logo placement and captions stay English", () => {
  const PA = { logo_placement: "end card, bottom right", supers: 'Scene 1: "ਅੱਧੀ ਕੀਮਤ"', callouts: "Scene 3: ਕ੍ਰਿਸਮਸ ਤੇ 50% ਛੋਟ", cta: "ਅੱਜ ਹੀ ਆਓ", disclaimers: "ਸ਼ਰਤਾਂ ਲਾਗੂ", captions: "on" };
  const ok = gateScript({ mutate: (s) => { s.context_block.brand_elements = { ...PA }; } });
  assert.equal(ok.checks.find((c) => c.id === "english_fields").status, "pass", "supers, callouts, CTA and disclaimers may be in the film's script");
  const logo = gateScript({ mutate: (s) => { s.context_block.brand_elements = { ...PA, logo_placement: "ਅੰਤ ਵਿੱਚ, ਹੇਠਾਂ ਸੱਜੇ" }; } });
  assert.ok(logo.failures.some((f) => /Context Block brand_elements logo_placement must be in English/.test(f)), "the logo placement note is still checked");
  const captions = gateScript({ mutate: (s) => { s.context_block.brand_elements = { ...PA, captions: "ਚਾਲੂ" }; } });
  assert.ok(captions.failures.some((f) => /brand_elements captions must be in English/.test(f)), "and the captions note");
  const people = gateScript({ mutate: (s) => { s.context_block.brand_elements = { ...PA }; s.context_block.characters[0].wardrobe = "ਸਲਵਾਰ ਕਮੀਜ਼"; } });
  assert.ok(people.failures.some((f) => /Context Block characters must be in English/.test(f)), "the characters, product and setting stay English");
});

test("S-M2 2.4.0: the prompts put supers, callouts, CTA and disclaimers in the film language, crew notes in English", () => {
  const rule = C.languageRule({ language: { name: "Punjabi", script: "Gurmukhi" } });
  assert.ok(rule.includes("everything the viewer reads or hears is in Punjabi, Gurmukhi script"));
  assert.ok(/supers, callouts, the CTA, disclaimers/.test(rule), "on-screen text is the viewer's");
  assert.ok(rule.includes("logo_placement and captions are English notes; the supers, callouts, cta and disclaimers text is in Punjabi"));
  assert.ok(rule.includes("the Context Block's characters, product and setting"), "the crew's text is English");
  assert.equal(C.languageRule({ language: { name: "English", script: "Latin" } }), "LANGUAGE (S-M2): English throughout.");
  assert.ok(fs.readFileSync(path.join(ROOT, "engine/spines/script.md"), "utf8").includes("version: 2.4.0"));
});

test("the message a user sees names the kind of problem that failed, with no rule codes", () => {
  const gate = { checks: [
    { id: "english_fields", status: "fail", details: ["Context Block characters must be in English (S-M2)."] },
    { id: "frames", status: "fail", details: ["Frame 2 asks for a logo inside the frame — Production adds the logo (S-M5).", "Frame 3 shows a screen or writing without its exact words — spell them out in the scene's \"UI / in-scene text\" (S-M5)."] },
    { id: "dialogue", status: "pass", details: [] },
  ] };
  const said = scriptSpine.plainProblems(gate);
  assert.deepEqual(said, [
    scriptSpine.PLAIN_PROBLEMS.english_fields,
    "A storyboard picture asked for your logo inside the scene. The logo is added afterwards, on top of the film.",
    "A storyboard picture showed a screen or sign without its exact words written out.",
  ]);
  assert.ok(!said.includes(scriptSpine.PLAIN_PROBLEMS.frames), "not the catch-all for a logo or language problem");
  for (const s of said) assert.ok(!/S-M\d|B-M\d|Annex|Production adds|Claude|Anthropic|Magnific/i.test(s), s);
  // a frame problem the list doesn't name still gets the general sentence
  assert.deepEqual(scriptSpine.plainProblems({ checks: [{ id: "frames", status: "fail", details: ["Frame 1 has no composition — foreground, middle, background and where the subject sits."] }] }), [scriptSpine.PLAIN_PROBLEMS.frames]);
  // flagged frames (shown, not blocking) are said plainly too
  const [notice] = scriptSpine.scriptNotices({ format: "UGC" }, { flaggedFrames: gate.checks[1].details });
  assert.ok(notice.message.includes("Picture 2 asked for your logo inside the scene.") && notice.message.includes("Picture 3 showed a screen or sign"));
  assert.ok(!/S-M\d|\(S-|Production adds/.test(notice.message), notice.message);
});

test("crew notes may quote the viewer's words in single quotes; an emoji or a separator isn't a word", () => {
  // Editing Notes and frame compositions name the super they place, in the film's language: quoted, so not checked
  const quoted = gateScript({ mutate: (s) => { s.scenes[2].edit_notes = "Super lands on the first word. Must include: 'ਅਸਲ ਕੀਮਤ ਨਾਲ' on screen."; } });
  assert.equal(quoted.checks.find((c) => c.id === "english_fields").status, "pass");
  const unquoted = gateScript({ mutate: (s) => { s.scenes[2].edit_notes = "Super lands on ਅਸਲ ਕੀਮਤ ਨਾਲ."; } });
  assert.ok(unquoted.failures.some((f) => /Scene 3 edit_notes must be in English/.test(f)), "unquoted, it is still the crew's note in the wrong language");
  assert.equal(languages.withoutQuoted("Simran's box and Ravi's apron"), "Simran's box and Ravi's apron", "apostrophes aren't quotes");
  // supers: up to 6 words, and the emoji and "|" between parts don't count
  const six = gateScript({ mutate: (s) => { s.scenes[0].super = "ਕਿਸੇ ਨੂੰ ਨਾ ਦੱਸੀਂ 👀 | 50% OFF"; } });
  assert.ok(!six.failures.some((f) => /Scene 1 super is longer than 6 words/.test(f)));
  const eight = gateScript({ mutate: (s) => { s.scenes[0].super = "ਕਿਸੇ ਨੂੰ ਨਾ ਦੱਸੀਂ 👀 | Kanti Sweets | 50% OFF"; } });
  assert.ok(eight.failures.some((f) => /Scene 1 super is longer than 6 words/.test(f)));
});

test("a phone screen that asks for a logo is said as a logo problem, not as missing words", () => {
  const gate = { checks: [{ id: "in_scene_text", status: "fail", details: [
    "Scene 2 asks the model to draw a logo — Production adds the logo (S-M5).",
    "Scene 3 in-scene text \"ਹੁਣੇ ਆਓ\" is not in Marathi (Devanagari).",
  ] }] };
  const said = scriptSpine.plainProblems(gate);
  assert.deepEqual(said, [
    "A phone screen or sign in a scene asked for your logo. The logo is added afterwards, on top of the film.",
    "Some writing inside a scene (a sign, note or phone screen) wasn’t in the language you chose.",
  ]);
  assert.ok(!said.includes(scriptSpine.PLAIN_PROBLEMS.in_scene_text));
  const words = scriptSpine.plainProblems({ checks: [{ id: "in_scene_text", status: "fail", details: ["Scene 2 shows a screen or writing — give its exact words in \"UI / in-scene text\", each piece in quotes (S-M5)."] }] });
  assert.deepEqual(words, [scriptSpine.PLAIN_PROBLEMS.in_scene_text], "missing words keep their own sentence");
});
