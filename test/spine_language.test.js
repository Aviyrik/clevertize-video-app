// Which words are in the film's language and which stay in English (Script Spine S-M2), the spoken CTA (S-M15), and
// checking claims that have been translated (S-M10). No live model: every answer is faked at the network layer.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "clevercut-lang-"));
process.env.ANTHROPIC_API_KEY = "test";
process.env.FESTIVAL_LIVE = "off";

const answers = require("./helpers/spineAnswers");
const requests = [];
let modelAnswer = (body) => answers.answer({ system: body.system });
const realFetch = global.fetch;
global.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u.startsWith("https://api.anthropic.com")) {
    const body = JSON.parse(opts.body);
    requests.push(body);
    return new Response(JSON.stringify({ content: [{ type: "text", text: await modelAnswer(body) }], stop_reason: "end_turn" }), { status: 200, headers: { "content-type": "application/json" } });
  }
  if (u.includes("api.magnific.com")) throw new Error("Magnific must not be called in these tests");
  return realFetch(url, opts);
};

const languages = require("../src/utils/languages.js");
const languageCheck = require("../engine/languageCheck");
const C = require("../engine/spines/contracts");
const briefSpine = require("../engine/spines/briefSpine");
const creativeSpine = require("../engine/spines/creativeSpine");
const scriptSpine = require("../engine/spines/scriptSpine");
const storyboard = require("../engine/spines/storyboard");
const understandingSpine = require("../engine/understandingSpine");
const creative = require("../engine/creative");
const publicErrors = require("../engine/publicErrors");
const { runScriptGate } = require("../engine/gate");
const { compileShotPrompt } = require("../engine/compiler");
const { sceneForGeneration, splitVoiceover } = require("../engine/parse");

const ROOT = path.join(__dirname, "..");
const TEN = ["English", "Hindi", "Marathi", "Tamil", "Telugu", "Kannada", "Malayalam", "Bengali", "Odia", "Punjabi"];
const INDIAN = languages.INDIAN_LETTERS;
const parse = (s) => JSON.parse(s.replace(/^@@JSON@@\n|\n@@END@@$/g, ""));
const clone = (o) => JSON.parse(JSON.stringify(o));
const HEADER = Object.fromEntries(["brand", "objective", "platform_format", "film_format", "angle", "lens", "hook", "ending", "mood", "moment", "language"].map((k) => [k, "a"]));
const BEATS = ["Hook", "Real moment", "Turn", "Payoff"];

/** A film in any language, run through the gate: { change, brief, header, note } edit the fixture first. */
function gateFor({ language = "Punjabi", format = "Storytelling", change = () => {}, brief = {}, header = {}, notes = true } = {}) {
  const script = languages.scriptOf(language);
  const raw = parse(answers.scriptFor({ format, script: answers.SPOKEN[script] ? script : "Gurmukhi" }));
  change(raw);
  const english = raw.scenes.map((s) => s.english || {});
  const s = C.normalizeScript(raw);
  Object.assign(s, { format, length_s: 20, language: { name: language, script } });
  s.scenes = s.scenes.map((x, i) => ({ ...x, n: i + 1, beat: BEATS[i], start_s: i * 5, duration_s: 5 }));
  const b = C.briefForScript(C.normalizeBrief({ ...clone(answers.brief), company: { brand: "Sharma Store", category: "Kirana" }, language: { name: language, script }, formats: { aspect_ratios: ["9:16"], lengths_s: [20] }, dos_donts: [C.filmFormatRule(format)], ...brief }));
  const board = scriptSpine.boardFor(s, raw.frames, answers.concept, b);
  return runScriptGate(s, { header: { ...HEADER, ...header }, brief: b, storyboard: board, english: notes ? english : [] });
}
const failsWith = (options, pattern, why) => {
  const g = gateFor(options);
  assert.ok(g.failures.some((f) => pattern.test(f)), `${why || pattern}: ${g.failures.join(" | ") || "it passed"}`);
};
const passes = (options, why) => {
  const g = gateFor(options);
  assert.ok(g.passed, `${why || "should pass"}: ${g.failures.join(" | ")}`);
};

// ---------- 3a: one list of ten languages ----------
test("ten film languages, one list for every dropdown, each with its script", () => {
  assert.deepEqual([...languages.FILM_LANGUAGES], TEN);
  const scripts = { English: "Latin", Hindi: "Devanagari", Marathi: "Devanagari", Tamil: "Tamil", Telugu: "Telugu", Kannada: "Kannada", Malayalam: "Malayalam", Bengali: "Bengali", Odia: "Odia", Punjabi: "Gurmukhi" };
  for (const l of TEN) assert.equal(languages.scriptOf(l), scripts[l], l);
  for (const l of TEN) assert.deepEqual(languages.languageOptions(l), TEN, "a new film is offered the ten and nothing else");

  for (const f of ["GuidedStudio.jsx", "v2/SimpleBusinessStudio.jsx", "v2/ExistingScriptModal.jsx", "CreativeWorkspace.jsx"]) {
    const src = fs.readFileSync(path.join(ROOT, "src/components", f), "utf8");
    assert.match(src, /languageOptions\([\w.]+\)\.map\(/, `${f} uses the shared list`);
    assert.ok(!/Hinglish|Gujarati/.test(src), `${f} has no list of its own`);
  }
});

test("a film saved in a language we no longer offer keeps it", () => {
  assert.deepEqual(languages.languageOptions("Hinglish"), ["Hinglish", ...TEN]);
  assert.equal(languages.scriptOf("Hinglish"), "Devanagari");
  assert.equal(languages.scriptOf("Gujarati"), "Gujarati");
});

test("brief.json holds the language and its script, for each of the ten", () => {
  for (const language of TEN) {
    const { forced } = briefSpine.buildBriefInputs({ form: { businessName: "Sharma Store", businessType: "Kirana", language, duration: "20s", creativeStyle: "Storytelling" } });
    assert.deepEqual({ name: forced.language.name, script: forced.language.script }, { name: language, script: languages.scriptOf(language) });
  }
});

// ---------- the script gate: what the audience hears and reads ----------
const SAMPLES = {
  Marathi: ["तेल संपलं!", "घ्या ताई, तीस मिनिटांत.", "तेल संपलं?", "३० मिनिटांत डिलिव्हरी", "आजच व्हॉट्सॲपवर ऑर्डर करा."],
  Tamil: ["எண்ணெய் தீர்ந்துடுச்சு!", "இதோ, முப்பது நிமிஷத்துல.", "எண்ணெய் தீர்ந்ததா?", "30 நிமிடத்தில் டெலிவரி", "இன்றே வாட்ஸ்அப்பில் ஆர்டர் செய்யுங்கள்."],
  Telugu: ["నూనె అయిపోయింది!", "ఇదిగో, ముప్పై నిమిషాల్లో.", "నూనె అయిపోయిందా?", "30 నిమిషాల్లో డెలివరీ", "ఈరోజే వాట్సాప్‌లో ఆర్డర్ చేయండి."],
  Kannada: ["ಎಣ್ಣೆ ಖಾಲಿಯಾಯ್ತು!", "ತಗೊಳ್ಳಿ, ಮೂವತ್ತು ನಿಮಿಷದಲ್ಲಿ.", "ಎಣ್ಣೆ ಖಾಲಿನಾ?", "30 ನಿಮಿಷದಲ್ಲಿ ಡೆಲಿವರಿ", "ಇಂದೇ ವಾಟ್ಸಾಪ್‌ನಲ್ಲಿ ಆರ್ಡರ್ ಮಾಡಿ."],
  Malayalam: ["എണ്ണ തീർന്നു!", "ഇതാ, മുപ്പത് മിനിറ്റിൽ.", "എണ്ണ തീർന്നോ?", "30 മിനിറ്റിൽ ഡെലിവറി", "ഇന്ന് തന്നെ വാട്സാപ്പിൽ ഓർഡർ ചെയ്യൂ."],
  Bengali: ["তেল শেষ হয়ে গেল!", "এই নিন, ত্রিশ মিনিটে।", "তেল শেষ?", "৩০ মিনিটে ডেলিভারি", "আজই হোয়াটসঅ্যাপে অর্ডার করুন।"],
  Odia: ["ତେଲ ସରିଗଲା!", "ନିଅନ୍ତୁ, ତିରିଶ ମିନିଟରେ।", "ତେଲ ସରିଗଲା?", "୩୦ ମିନିଟରେ ଡେଲିଭରି", "ଆଜି ହ୍ୱାଟସଆପରେ ଅର୍ଡର କରନ୍ତୁ।"],
};
const inLanguage = ([a, b, sup, callout, cta]) => (raw) => raw.scenes.forEach((s, i) => {
  s.dialogue = s.dialogue.map((d) => ({ ...d, line: i % 2 ? b : a }));
  if (s.super !== "none") s.super = sup;
  if (s.callout !== "none") s.callout = callout;
  if (i === 3) s.vo = cta;
  if (s.ui_mockup !== "none") s.ui_mockup = `Phone screen, WhatsApp chat: "${a}"`;
});

test("a film in each of the ten languages passes the gate", () => {
  for (const language of ["English", "Hindi", "Punjabi"]) for (const format of ["Storytelling", "UGC", "VO-led"]) passes({ language, format }, `${language} ${format}`);
  for (const [language, words] of Object.entries(SAMPLES)) passes({ language, change: inLanguage(words) }, language);
});

test("dialogue, VO, supers, callouts and disclaimers must be in the film's language and script", () => {
  failsWith({ change: (r) => { r.scenes[0].super = "Oil ran out?"; } }, /Scene 1 super "Oil ran out\?" is not in Gurmukhi/);
  failsWith({ change: (r) => { r.scenes[2].callout = "30-minute delivery"; } }, /Scene 3 callout "30-minute delivery" is not in Gurmukhi/);
  failsWith({ change: (r) => { r.scenes[2].disclaimer = "Conditions apply"; } }, /Scene 3 disclaimer "Conditions apply" is not in Gurmukhi/);
  failsWith({ change: (r) => { r.scenes[0].dialogue[0].line = "तेल खत्म हो गया!"; } }, /Scene 1: "तेल खत्म हो गया!" is not in Gurmukhi/);
  failsWith({ change: (r) => { r.scenes[0].dialogue[0].line = "ਤੇਲ finish ਹੋ ਗਿਆ!"; } }, /mixes Roman letters into a Gurmukhi line/);
  failsWith({ language: "Odia", change: (r) => { inLanguage(SAMPLES.Odia)(r); r.scenes[0].dialogue[0].line = "The oil ran out!"; } }, /is not in Odia/);
  failsWith({ language: "English", change: (r) => { r.scenes[0].super = "ਤੇਲ ਮੁੱਕ ਗਿਆ?"; } }, /Scene 1 super .* is not in Latin script/);
});

test("the brand's own name, figures and small-print codes may stay as they are", () => {
  passes({ change: (r) => { r.scenes[2].dialogue[0].line = "Sharma Store ਤੋਂ, ਤੀਹ ਮਿੰਟਾਂ ਵਿੱਚ।"; } }, "brand name in its own spelling");
  passes({ change: (r) => { r.scenes[2].disclaimer = "T&C ਲਾਗੂ"; } }, "T&C");
});

// ---------- 3b: brand elements ----------
test("brand elements are placement and on/off only, and no check asks for their words in English", () => {
  passes({ change: (r) => { r.context_block.brand_elements = { logo_placement: "end card", supers: "ਤੇਲ ਮੁੱਕ ਗਿਆ?", captions: "on" }; } }, "nothing in the gate reads brand elements for language");
  const text = scriptSpine.runInstruction({ format: "UGC", plan: C.scenePlan(20), brief: C.briefForScript(punjabiBrief()), mode: "write the script" });
  assert.match(text, /"brand_elements": \{"logo_placement": "", "supers": "on\|off", "callouts": "on\|off", "disclaimers": "on\|off", "captions": "on\|off"\}/);
  assert.match(text, /"vo" is empty in every scene except scene 4, where it is the spoken CTA/);
});

// ---------- 3c: the English side ----------
test("the script header, Context Block, Visual, Sound Design, Editing Notes and frames must be in English", () => {
  const pa = "ਤੇਲ ਮੁੱਕ ਗਿਆ";
  for (const k of ["film_format", "angle", "lens", "hook", "ending", "mood", "moment"]) failsWith({ header: { [k]: pa } }, new RegExp(`Script header "${k}" must be in English`), k);
  for (const k of ["characters", "product", "setting"]) {
    failsWith({ change: (r) => { if (k === "characters") r.context_block.characters[0].wardrobe = pa; else r.context_block[k][Object.keys(r.context_block[k])[1]] = pa; } }, new RegExp(`Context Block ${k} must be in English`), k);
  }
  for (const k of ["visual", "ambience", "sfx", "music_mood", "transition_out", "edit_notes"]) failsWith({ change: (r) => { r.scenes[1][k] += ` ${pa}`; } }, new RegExp(`Scene 2 .*${k}.* must be in English`), k);
  for (const k of ["composition", "subject"]) failsWith({ change: (r) => { r.frames[1][k] += ` ${pa}.`; } }, new RegExp(`Frame 2 .*${k}.* must be in English`), k);
});

test("an English field may quote a spoken line, a screen's words, the brand and the user's own rule", () => {
  passes({ change: (r) => { r.scenes[1].edit_notes = 'Hold on "ਭਾਜੀ, ਇੱਕ ਬੋਤਲ ਭੇਜ ਦਿਓ।" for 1s.'; } }, "quoted line");
  passes({ header: { ending: "She says 'ਹੁਣ ਤੜਕਾ ਪੂਰਾ ਹੋਵੇਗਾ।' and smiles", brand: "ਸ਼ਰਮਾ ਸਟੋਰ" } }, "quoted ending, brand in its own script");
  passes({ change: (r) => { r.scenes[1].edit_notes = "Must include: ਤੜਕਾ ਦਿਖਾਓ. Hold 1s."; }, brief: { dos_donts: [C.filmFormatRule("Storytelling"), { rule: "ਤੜਕਾ ਦਿਖਾਓ", type: "Must include", strength: "must", source: "user", applies_to: ["script"] }] } }, "the user's own rule");
  assert.equal(languageCheck.notEnglish("Don't wait: she didn't say ਤੇਲ"), true, "an apostrophe is not a quote");
});

const PA_PLOT = "ਤੇਲ ਮੁੱਕ ਜਾਂਦਾ ਹੈ ਤੇ ਰਵੀ ਬੋਤਲ ਲਿਆਉਂਦਾ ਹੈ।";
const punjabiBrief = () => C.normalizeBrief({ ...clone(answers.brief), company: { brand: "Sharma Store", category: "Kirana" }, language: { name: "Punjabi", script: "Gurmukhi" }, formats: { aspect_ratios: ["9:16"], lengths_s: [20] }, dos_donts: [C.filmFormatRule("Storytelling")] });
const insightAnswer = { lens: answers.insight.lens, tension: "The oil runs out mid-tadka", human_truth: "She tilts the bottle twice", fear: "Dinner ruined", desire: "Keep cooking" };

test("ideas and openings: native titles become English for free, anything else in one small request, hooks stay in the language", async () => {
  const wrong = clone(answers.angles);
  wrong.angles.forEach((a) => a.hooks.forEach((h) => { h.line = "ਤੇਲ ਮੁੱਕ ਗਿਆ, ਹੁਣ ਕੀ?"; h.super = "ਤੇਲ ਮੁੱਕ ਗਿਆ?"; }));
  wrong.angles[0].name = "ਖਾਲੀ ਬੋਤਲ (The Empty Bottle)";
  const seen = [];
  const call = async (req) => {
    seen.push(req);
    if (req.stage === "language.fix") {
      const items = JSON.parse(req.content.replace("ITEMS: ", ""));
      return answers.J(Object.fromEntries(Object.keys(items).map((k) => [k, "The oil runs out and Ravi brings a bottle."])));
    }
    return answers.J(wrong);
  };
  let out = await creativeSpine.runAngles({ brief: punjabiBrief(), insight: insightAnswer }, { call });
  assert.equal(seen.length, 1, "a title with its English beside it costs nothing to put right");
  assert.match(seen[0].system, /Only the words the audience hears or reads in the film are in Punjabi/);
  assert.equal(out.angles[0].name, "The Empty Bottle");
  assert.equal(out.angles[0].hooks[0].line, "ਤੇਲ ਮੁੱਕ ਗਿਆ, ਹੁਣ ਕੀ?");

  seen.length = 0;
  wrong.angles[0].plot = PA_PLOT;
  out = await creativeSpine.runAngles({ brief: punjabiBrief(), insight: insightAnswer }, { call });
  assert.deepEqual(seen.map((r) => r.stage), ["creative.angles", "language.fix"], "one small request, never the whole stage again");
  assert.ok(seen[1].content.includes(PA_PLOT) && !seen[1].content.includes("Mid-tadka rescue 2"), "it holds only the wrong field");
  assert.equal(out.angles[0].plot, "The oil runs out and Ravi brings a bottle.");
});

test("an answer still in the wrong language says so plainly, and never as 'no angles'", async () => {
  const wrong = clone(answers.angles);
  wrong.angles[0].plot = PA_PLOT;
  let calls = 0;
  const call = async (req) => { calls++; return req.stage === "language.fix" ? "sorry" : answers.J(wrong); };
  await assert.rejects(creativeSpine.runAngles({ brief: punjabiBrief(), insight: insightAnswer }, { call }), (e) => {
    assert.equal(e.code, "LANGUAGE_CHECK_FAILED");
    assert.match(publicErrors.publicMessage(e, { area: "script" }).error, /^The openings came back in the wrong language\. Nothing you entered is lost\. Please try again\.$/);
    return true;
  });
  assert.equal(calls, 2);
});

test("a story and brief saved before this rule are put right once, before the script is written", async () => {
  const story = { ...clone(answers.concept), insight: insightAnswer, angles: clone(answers.angles.angles.slice(0, 1)), chosen_angle_id: "a1" };
  story.angles[0].name = "ਖਾਲੀ ਬੋਤਲ (The Empty Bottle)";
  story.concept.ending_payoff = PA_PLOT;
  const brief = punjabiBrief();
  brief.kpis[0].name = "ਆਰਡਰ";
  const stages = [];
  const call = async (req) => {
    stages.push(req.stage);
    return req.stage === "language.fix" ? answers.J({ 1: "The pan sizzles again", 2: "Orders" }) : answers.answer(req);
  };
  const out = await scriptSpine.writeScript({ concept: story, brief: C.briefForScript(brief) }, { call });
  assert.deepEqual(stages, ["language.fix", "script.write"], "one correction, then the script passes first time");
  assert.match(out.header.angle, /^The Empty Bottle/);
  assert.ok(!INDIAN.test(JSON.stringify(out.header)));
});

test("the understanding summary is in English, and the user's own Do's and Don'ts are left as typed", async () => {
  const src = fs.readFileSync(path.join(ROOT, "engine/understandingSpine.js"), "utf8");
  assert.match(src, /Write every field in plain English, whatever the selected language is/);
  assert.match(src, /ensureEnglish\(parsed, \{ what: 'The summary of your brief', skip: \['creative_guardrails'\]/);
  assert.equal(typeof understandingSpine.generateAiUnderstanding, "function");
  const u = { business_understanding: PA_PLOT, creative_guardrails: ["ਤੜਕਾ ਦਿਖਾਓ"] };
  await languageCheck.ensureEnglish(u, { what: "The summary of your brief", skip: ["creative_guardrails"], call: async () => '@@JSON@@{"1": "A kirana that delivers."}@@END@@' });
  assert.deepEqual(u, { business_understanding: "A kirana that delivers.", creative_guardrails: ["ਤੜਕਾ ਦਿਖਾਓ"] });
});

// ---------- 3e: the CTA ----------
test("the last scene ends on a short CTA spoken in VO, and no scene shows one", () => {
  failsWith({ change: (r) => { r.scenes[3].vo = ""; } }, /^Scene 4 has no spoken CTA/, "none");
  failsWith({ format: "VO-led", change: (r) => { r.scenes[3].vo = answers.SPOKEN.Gurmukhi.vo[3]; } }, /^Scene 4 CTA/, "a VO-led film whose last line is still the story");
  failsWith({ change: (r) => { r.scenes[3].cta = "ਅੱਜ ਹੀ ਆਰਡਰ ਕਰੋ"; } }, /^Scene 4 has an on-screen CTA/, "the CTA field");
  failsWith({ change: (r) => { r.scenes[3].super = "ਅੱਜ ਹੀ ਵਟਸਐਪ ਤੇ ਆਰਡਰ ਕਰੋ"; } }, /^Scene 4 super .* puts the CTA on screen/, "the spoken CTA repeated as a super");
  failsWith({ language: "English", change: (r) => { r.scenes[3].super = "Order now"; } }, /^Scene 4 super "Order now" puts the CTA on screen/, "an English super");
  failsWith({ language: "English", change: (r) => { r.scenes[3].vo = "Freshness you can trust."; } }, /isn't an action/, "a slogan");
  failsWith({ change: (r) => { r.scenes[3].vo = "ਤਾਜ਼ਗੀ ਤੇ ਭਰੋਸਾ।"; r.scenes[3].english.cta = "Freshness and trust."; } }, /isn't an action/, "a slogan in Punjabi");
  failsWith({ language: "English", change: (r) => { r.scenes[3].vo = "Order on WhatsApp today and get your fresh oil bottle at home."; } }, /CTA has 12 words/, "too long");
  passes({ language: "English", change: (r) => { delete r.scenes[3].cta; } }, "no cta field at all");
  passes({ language: "English", change: (r) => { r.scenes[3].vo = "Shop now."; } }, "a plain action is what S-M15 asks for");
});

test("the brief's own CTA is the one spoken", () => {
  const brief = { mandatories: { cta: "Book a table" } };
  failsWith({ language: "English", brief }, /doesn't say the brief's CTA, "Book a table"/);
  passes({ language: "English", brief, change: (r) => { r.scenes[3].vo = "Book your table today."; } });
  passes({ brief, change: (r) => { r.scenes[3].vo = "ਅੱਜ ਹੀ ਟੇਬਲ ਬੁੱਕ ਕਰੋ।"; r.scenes[3].english.cta = "Book a table today."; } });
  // typed by the user in their own language, or in Roman letters
  passes({ brief: { mandatories: { cta: "ਅੱਜ ਹੀ ਆਰਡਰ ਕਰੋ" } } }, "a CTA typed in Punjabi");
  passes({ brief: { mandatories: { cta: "Dukaan te aao" } }, change: (r) => { r.scenes[3].vo = "ਅੱਜ ਹੀ ਦੁਕਾਨ ਤੇ ਆਓ।"; r.scenes[3].english.cta = "Dukaan te aao"; } }, "a CTA typed in Roman letters");
});

test("the CTA is in no scene bullet and no storyboard placeholder", () => {
  const raw = parse(answers.scriptFor({ format: "Storytelling", script: "Gurmukhi" }));
  const s = C.normalizeScript(raw);
  const scene = scriptSpine.renderScene(s.scenes[3], "Storytelling");
  assert.ok(!/• CTA/.test(scene));
  s.scenes[3].cta = "Order now";
  const board = scriptSpine.boardFor(s, raw.frames, answers.concept, C.briefForScript(punjabiBrief()));
  assert.ok(!/CTA|Order now/.test(board.frames.map((f) => f.placeholders).join(" ")));
});

// ---------- translated callouts and disclaimers ----------
test("a translated callout passes when the brief says it, and an invented one never does", () => {
  const callout = (text, english) => (r) => { r.scenes[2].callout = text; r.scenes[2].english = { ...r.scenes[2].english, callout: english }; };
  passes({ change: callout("30 ਮਿੰਟਾਂ ਵਿੱਚ ਡਿਲੀਵਰੀ", "30-minute delivery") });
  passes({ change: callout("੩੦ ਮਿੰਟਾਂ ਵਿੱਚ ਡਿਲੀਵਰੀ", "30-minute delivery") }, "Gurmukhi digits");
  failsWith({ change: callout("ਮੁਫ਼ਤ ਸੋਨੇ ਦੀ ਕਾਰ", "Free gold car") }, /callout .*"Free gold car".* is not from brief\.rtbs/, "invented, and said so");
  failsWith({ change: callout("ਮੁਫ਼ਤ ਡਿਲੀਵਰੀ", "30-minute delivery") }, /says something is free/, "a note that doesn't match what it says");
  failsWith({ change: callout("10 ਮਿੰਟਾਂ ਵਿੱਚ ਡਿਲੀਵਰੀ", "30-minute delivery") }, /shows "10", which isn't in brief\.rtbs/, "a changed figure");
  failsWith({ change: callout("ਸੋਨੇ ਦੀ ਕਾਰ", "") }, /copy the words of brief\.rtbs/, "no note");
  failsWith({ language: "English", change: (r) => { r.scenes[2].callout = "Free gold car"; } }, /is not from brief\.rtbs/, "English films are checked as before");
  const free = { rtbs: [{ claim: "Free home delivery", proof: "" }] };
  passes({ brief: free, change: callout("ਮੁਫ਼ਤ ਹੋਮ ਡਿਲੀਵਰੀ", "Free home delivery") }, "free, because the brief says so");
  passes({ brief: { rtbs: [{ claim: "No delivery charges", proof: "" }] }, change: callout("ਮੁਫ਼ਤ ਡਿਲੀਵਰੀ", "No delivery charges") }, "free, in other words");
  passes({ brief: { rtbs: [{ claim: "Open 24/7", proof: "" }] }, change: callout("24/7", "24/7") }, "only figures");
});

test("a required disclaimer counts when it is shown in the film's language", () => {
  const brief = { mandatories: { disclaimers: ["Conditions apply"] } };
  const show = (text, english) => (r) => { r.scenes[2].disclaimer = text; r.scenes[2].english = { ...r.scenes[2].english, disclaimer: english }; };
  passes({ brief, change: show("ਸ਼ਰਤਾਂ ਲਾਗੂ", "Conditions apply") });
  failsWith({ brief }, /Required disclaimer missing: "Conditions apply"\. Show it in Punjabi/, "left out");
  failsWith({ brief, change: show("none", "Conditions apply") }, /Required disclaimer missing/, "a note without the words on screen");
  failsWith({ brief, change: show("Conditions apply", "Conditions apply") }, /disclaimer "Conditions apply" is not in Gurmukhi/, "in English");
  failsWith({ language: "English", brief }, /Required disclaimer missing: "Conditions apply"\.$/, "English films as before");
});

// ---------- the off-screen CTA is not lip-synced ----------
test("a scene with a character's line and the spoken CTA: only the character is lip-synced", () => {
  const dialogue = 'Asha: "ਹੁਣ ਤੜਕਾ ਪੂਰਾ ਹੋਵੇਗਾ।" | VO: "ਅੱਜ ਹੀ ਵਟਸਐਪ ਤੇ ਆਰਡਰ ਕਰੋ।"';
  assert.deepEqual(splitVoiceover(dialogue), { onCamera: 'Asha: "ਹੁਣ ਤੜਕਾ ਪੂਰਾ ਹੋਵੇਗਾ।"', voiceover: 'VO: "ਅੱਜ ਹੀ ਵਟਸਐਪ ਤੇ ਆਰਡਰ ਕਰੋ।"' });
  const prompt = compileShotPrompt({ id: 4, action: "Asha pours the oil into the pan.", dialogue }, { setting: "a small kitchen", characters: "Asha" }, { format: "Storytelling" });
  const [spoken, narration] = [prompt.match(/SPOKEN DIALOGUE[^\n]*/)[0], prompt.match(/AUDIO & NARRATION[^\n]*/)[0]];
  assert.ok(spoken.includes("ਹੁਣ ਤੜਕਾ") && !spoken.includes("ਵਟਸਐਪ"), "the CTA is not among the spoken lines");
  assert.ok(narration.includes("ਵਟਸਐਪ") && /Nobody on screen says this line/.test(narration));

  // the same scene as the script page saves it, through the older per-scene prompt
  const raw = parse(answers.scriptFor({ format: "Storytelling", script: "Gurmukhi" }));
  const s = C.normalizeScript(raw);
  assert.match(sceneForGeneration(scriptSpine.renderScene(s.scenes[3], "Storytelling"), {}), /VOICEOVER: the VO line is an off-screen narrator, heard after the characters have finished speaking/);
});

// ---------- Simple Studio ----------
const simplePackages = () => [1, 2, 3].map((n) => ({
  id: `pkg_${n}`, title: "ਖਾਲੀ ਬੋਤਲ (The Empty Bottle)", hookHeadline: "ਤੇਲ ਮੁੱਕ ਗਿਆ?", narrativeSummary: "Asha runs out of oil and Ravi delivers.", callToAction: "ਅੱਜ ਹੀ ਆਰਡਰ ਕਰੋ।",
  setting: "A small kitchen", characters: "Asha and Ravi", duration: "20s", aspectRatio: "9:16",
  scenes: [1, 2, 3, 4].map((i) => ({ sceneNumber: i, visual: "Asha lifts the bottle to the light.", dialogue: i === 2 && n === 1 ? "Ravi: Your oil is here." : "Asha: ਤੇਲ ਮੁੱਕ ਗਿਆ!" })),
}));
const SIMPLE = { businessName: "Sharma Store", businessType: "Kirana", town: "Ludhiana", brief: "30-minute delivery", language: "Punjabi", creativeStyle: "Storytelling", duration: "20s", aspectRatio: "9:16" };
const simpleProblems = (pkgs) => creative.simplePackagesLanguageProblems(pkgs, { script: "Gurmukhi", brand: "Sharma Store" });

test("Simple Studio: titles, hook and summary in English, spoken lines in the language, put right in one small request", async () => {
  requests.length = 0;
  modelAnswer = (body) => {
    if (!/You correct the language of single fields/.test(body.system)) return answers.J({ packages: simplePackages() });
    const items = JSON.parse(body.messages[0].content[0].text ? body.messages[0].content[0].text.replace("ITEMS: ", "") : body.messages[0].content.replace("ITEMS: ", ""));
    return answers.J(Object.fromEntries(Object.entries(items).map(([k, v]) => [k, v.must_be_in === "English" ? "Oil ran out?" : "Ravi: ਲਓ, ਤੁਹਾਡਾ ਤੇਲ।"])));
  };
  try {
    const pkgs = await creative.generateSimpleAdPackages(SIMPLE);
    assert.deepEqual(simpleProblems(pkgs), []);
    assert.equal(pkgs[0].title, "The Empty Bottle");
    assert.equal(pkgs[0].hookHeadline, "Oil ran out?");
    assert.ok(pkgs[0].scenes.slice(0, 4).every((sc) => sc.isLogoOutro || INDIAN.test(sc.dialogue)));
    assert.equal(requests.length, 2, "the packages, then one small correction");
    assert.match(requests[0].system, /ALWAYS IN ENGLISH, with no Punjabi beside it: "title", "hookHeadline", "narrativeSummary"/);
  } finally { modelAnswer = (body) => answers.answer({ system: body.system }); }
});

test("Simple Studio: a language with no curated scripts says it failed instead of showing Hindi or English ones", async () => {
  modelAnswer = () => "not json";
  try {
    await assert.rejects(creative.generateSimpleAdPackages(SIMPLE));
    const hindi = await creative.generateSimpleAdPackages({ ...SIMPLE, language: "Hindi" });
    assert.equal(hindi.length, 3, "Hindi still falls back to the curated scripts");
    assert.ok(hindi.every((p) => !INDIAN.test(p.title + p.hookHeadline + p.narrativeSummary)), "with an English title, hook and summary");
  } finally { modelAnswer = (body) => answers.answer({ system: body.system }); }
});

// ---------- end to end over HTTP, faked model ----------
test("a Punjabi film from brief to script over the API: what is heard and read in Gurmukhi, everything else in English", async () => {
  const { app } = require("../server");
  const db = require("../engine/db");
  const user = await db.createUser({ email: "language@example.com", password: "password123", name: "Language Tester" });
  const token = await db.createSession(user.id);
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const api = async (method, p, body) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${p}`, { method, headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
    const json = await res.json();
    assert.equal(res.status, 200, `${p}: ${JSON.stringify(json).slice(0, 400)}`);
    return json;
  };
  try {
    const form = { businessName: "Sharma Store", businessType: "Kirana, Grocery & Supermarket", town: "Ludhiana", brief: "We deliver groceries in 30 minutes", language: "Punjabi", creativeStyle: "Storytelling", duration: "20s", aspectRatio: "9:16", platform: "Instagram Reels" };
    const projectId = `proj_language_${Date.now()}`;
    await db.saveProject({ id: projectId, businessName: form.businessName, businessType: form.businessType, town: form.town, brief: form.brief }, user.id);
    process.env.MOCK_SPINE = "true";
    const und = await api("POST", "/api/creative/ai-understanding", { ...form, projectId });
    delete process.env.MOCK_SPINE;
    await api("PUT", `/api/creative/ai-understanding/${projectId}`, { understanding: und.understanding, approvalStatus: "approved" });
    const [direction] = await api("POST", "/api/creative/directions", { ...form, projectId });
    const [hook] = await api("POST", "/api/creative/hooks", { ...form, format: "Storytelling", direction, projectId });
    const story = await api("POST", "/api/creative/story", { ...form, format: "Storytelling", direction, hook, projectId });
    const syn = await api("POST", "/api/creative/synthesize-script", { form, creativeDNA: { story }, projectId });

    const s = syn.script_json;
    assert.deepEqual({ name: s.language.name, script: s.language.script }, { name: "Punjabi", script: "Gurmukhi" });
    const heardOrRead = s.scenes.flatMap((sc) => [...sc.dialogue.map((d) => d.line), sc.vo, sc.super, sc.callout, sc.disclaimer]).filter((t) => t && t !== "none");
    assert.ok(heardOrRead.length >= 7);
    for (const t of heardOrRead) assert.equal(languageCheck.lineProblem(t, "Gurmukhi", { onScreen: true }), "", t);
    assert.equal(s.scenes[3].vo, answers.SPOKEN.Gurmukhi.cta);
    assert.ok(s.scenes.every((sc) => sc.cta === "none" && !("english" in sc)), "no CTA on screen, and the gate's note is not in script.json");
    assert.ok(!INDIAN.test(JSON.stringify([syn.header, s.context_block, s.scenes.map((sc) => [sc.visual, sc.ambience, sc.sfx, sc.music_mood, sc.transition_out, sc.edit_notes])])), "header, Context Block, visuals, sound and notes in English");
    assert.deepEqual(s.context_block.brand_elements, { logo_placement: "end card", supers: "on", callouts: "on", disclaimers: "off", captions: "on" });

    const last = JSON.stringify(syn.shotSpec.shots[3]);
    assert.ok(last.includes(answers.SPOKEN.Gurmukhi.cta), "the CTA reaches production");
  } finally { server.close(); }
});
