/**
 * engine/spines/creativeSpine.js — Creative Spine adapter (spine 2).
 * Owns /api/creative/directions (Checkpoint 2 – Insight), /plots (Section 4 – Framing),
 * /hooks (Checkpoint 3 – Angles, each with 2 hooks) and /story (Checkpoint 4 – Story & format → concept.json).
 *
 * Reads brief.json and nothing else (plus its own earlier checkpoint picks). The rules come from
 * engine/spines/creative.md; this file maps the stages onto the app's screens and enforces the contract.
 * The film format is not scored here: it is the user's Creative Style, carried in brief.json's binding
 * "Film format" rule, and it changes what every stage writes.
 */

const { callClaude } = require('../claude');
const { parseJSONBlock } = require('../parse');
const { loadSpine } = require('./index');
const contracts = require('./contracts');
const { ensureEnglish } = require('../languageCheck');
const { outputBudget } = require('../outputBudget');
const HOOKS = require('../hooks.json');

// C-M4: hooks come only from the two fixed libraries (Section 3), with Annex 1 (in creative.md) as the fallback.
const HOOK_LIBRARIES = ['TrueFan AI', 'GoFaceless'];
function hookLibraryText() {
  const lines = [`HOOK LIBRARY (cached pull of the fixed library pages, pulled ${HOOKS.pulled}). Patterns only — never copy a line (C-M7).`];
  for (const lib of HOOKS.libraries.filter((l) => HOOK_LIBRARIES.includes(l.id))) {
    lines.push(`Library: ${lib.id}`);
    for (const p of lib.patterns.filter((x) => x.usable)) lines.push(`- ${p.category ? `[${p.category}] ` : ''}${p.name}: ${p.structure}${p.rule ? ` RULE: ${p.rule}` : ''}`);
  }
  lines.push('Fallback: Annex 1 – Starter hook patterns (in the spine).');
  return lines.join('\n');
}

function formatBlock(format) {
  const r = contracts.FORMAT_RULES[format];
  return `FILM FORMAT (fixed by the user's Creative Style; brief.json "Film format" rule): ${format}.
What it looks like: ${r.looks_like}
Rules for AI generation (Section 6): ${r.generation}
Do not score or change the format (C-M8: the format is chosen first — here, by the user).`;
}

// S-M2 / C-M25: a hook's line and super are the audience's words, in the film's language. Do's and Don'ts are quoted as
// the user wrote them. Every other field of a creative answer is English: the app shows them, and the script is built on them.
const NOT_ENGLISH_FIELDS = ['line', 'super', 'rule', 'compliance_flags'];

// Failures a second try a moment later can get past. Out of credit, a wrong key, a rate limit, a timeout or a cut-off
// answer would only fail the same way again.
const PASSING_FAILURES = new Set(['overloaded', 'provider_error', 'network', 'malformed']);

// One retry when the answer can't be read or the service failed for a moment. Any other failure is thrown as it is, so
// the log and the user get the real reason and never "returned no angles". No canned fallback ideas (C-M2: every idea traces back to the brief).
// what: how a message to the user names this stage's answer ("The ideas"). maxTokens: the budget for a film in English.
async function runStage({ key, stage, what, instruction, input, call, maxTokens = 5000, isUsable = (p) => Boolean(p && typeof p === 'object' && Object.keys(p).length) }) {
  const spine = loadSpine('creative');
  const req = {
    stage: key,
    system: `${spine.text}\n\n=== RUN NOW (CleverCut app) — ${stage} ===\n${instruction}\n${contracts.languageRule(input.BRIEF)}`,
    content: Object.entries(input).map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`).join('\n\n'),
    what,
    maxTokens: outputBudget(maxTokens, input.BRIEF && input.BRIEF.language && input.BRIEF.language.script),
    thinking: false,
  };
  let parsed = null;
  for (let attempt = 0; attempt < 2 && !isUsable(parsed); attempt++) {
    let raw;
    try { raw = await call(req); } catch (e) {
      if (attempt === 0 && PASSING_FAILURES.has(e.kind)) continue;
      throw e;
    }
    try { parsed = parseJSONBlock(raw); } catch (_) { parsed = null; }
  }
  if (isUsable(parsed)) {
    const company = (input.BRIEF && input.BRIEF.company) || {};
    await ensureEnglish(parsed, { what, skip: NOT_ENGLISH_FIELDS, names: [company.brand, company.product], call });
  }
  return { parsed, version: spine.version };
}

// 'correction': the app's Creative Guardrails check (Do's and Don'ts from brief.json) asking for one repair pass
// 'steer' / 'previous': Regenerate at Checkpoint 2 — the user's direction for new ideas, and the ones shown.
// What the user types on the Ideas step is only ever steering for new idea cards: no stage after Checkpoint 2
// reads it, so every angle, concept and script is built on a generated idea card and its insight.
const ALLOWED = ['brief', 'insight', 'framings', 'angle', 'angles', 'locked', 'correction', 'steer', 'previous'];
const withCorrection = (input, correction) => (correction ? { ...input, 'GUARDRAIL CORRECTION (brief.dos_donts were broken; fix and answer again)': correction } : input);
const hasText = (v) => Boolean(String(v || '').trim());

// ---------- Two characters (the app's production rule, not in the spine document) ----------
const TWO_CHARACTERS_BLOCK = `TWO CHARACTERS (the app's production rule): ${contracts.TWO_CHARACTERS_RULE} Build every idea around exactly two people and name them in "cast" (role and a few words each).${'' /* the video flows have two character inputs */}`;
const castOf = (x) => (Array.isArray(x && x.cast) ? x.cast.map((c) => String(c || '').trim()).filter(Boolean) : []);
/** Why an angle or concept breaks the two-character rule ([] when it doesn't). */
function twoCharacterProblems(label, cast, texts) {
  if (cast.length !== 2) return [`${label} names ${cast.length} ${cast.length === 1 ? 'person' : 'people'} in "cast" — it must be exactly two.`];
  const extra = contracts.extraPeople(texts.filter(Boolean).join('. '), cast, { individualsOnly: true });
  return extra.length ? [`${label} features a third person (${extra.join(', ')}) — rebuild it around the two in "cast".`] : [];
}
const angleTexts = (a) => [a.plot, ...((a.hooks || []).flatMap((h) => [h && h.visual, h && h.payoff]))];

// ---------- Checkpoint 2 – Insight (Section 1) ----------

async function runInsight(input = {}, { call = callClaude } = {}) {
  contracts.assertHandoff('Creative Spine (insight)', input, ALLOWED);
  const { brief, locked = false, correction = null } = input;
  const steer = String(input.steer || '').trim();
  const previous = (Array.isArray(input.previous) ? input.previous : []).filter(hasText);
  const b = contracts.briefForCreative(brief);
  const format = contracts.filmFormatFromBrief(b);
  // Regenerate (C-M12, a change asked for at Checkpoint 2): new tensions in place of the shown ones. The steering
  // is the user's direction for the search, not an idea; the brief, and everything traced to it, stays as it is.
  const regenerate = steer || previous.length
    ? `\nCHANGE REQUESTED AT CHECKPOINT 2 (C-M12): the user asked for 3 new tensions in place of PREVIOUS IDEAS. Each new one must be a different tension from every one in PREVIOUS IDEAS, not a rewording of it.${steer ? ' USER STEER is the user\'s direction for what to look for (a moment, a mood, a kind of person): follow it as far as BRIEF allows. It is direction for the search, not the idea itself and not an idea to copy; every tension still traces back to BRIEF (C-M2).' : ' Look somewhere different in BRIEF this time.'}`
    : '';
  const { parsed, version } = await runStage({
    key: 'creative.insight',
    stage: 'Checkpoint 2 – Insight',
    what: 'The ideas',
    call,
    instruction: `Read BRIEF (brief.json; C-M13: never the raw user text). Pick the insight lens (Section 1 scoring), run Prompt A (lens scan), Prompt C (human truth) and Prompt D (tension pick).
${formatBlock(format)}${regenerate}
The app shows Checkpoint 2 itself. Return only JSON between @@JSON@@ and @@END@@:
{"lens": "#, name", "lens_scan": {"list_1_name": "", "list_1": [], "list_2_name": "", "list_2": []},
 "tensions": [{"tension": "", "everyday_example": "", "human_truth": "", "fear": "", "desire": "", "confidence": "High|Med|Low"}]}
"lens" is required: the Script header names it. "tensions" is the top 3, highest first (the first is recommended). Never show raw scores.`,
    input: withCorrection({
      BRIEF: b,
      ...(previous.length ? { 'PREVIOUS IDEAS (shown to the user; write different ones)': previous } : {}),
      ...(steer ? { 'USER STEER': steer } : {}),
    }, correction),
    // the lens goes into every concept built on these and into the Script header, so an answer without one is asked again
    isUsable: (p) => Boolean(p && hasText(p.lens) && Array.isArray(p.tensions) && p.tensions.some((t) => t && t.tension)),
  });
  const p = parsed || {};
  const tensions = (Array.isArray(p.tensions) ? p.tensions : []).slice(0, 3).filter((t) => t && t.tension);
  if (!tensions.length) throw new Error('The Creative Spine returned no customer tensions.');
  if (!hasText(p.lens)) throw Object.assign(new Error('The Creative Spine returned ideas without an insight lens. Try again.'), { status: 502, code: 'INSIGHT_INCOMPLETE' });
  return {
    spineVersion: version,
    lens: String(p.lens || ''),
    lens_scan: p.lens_scan || null,
    tensions: tensions.map((t, i) => ({
      id: `tension_${i + 1}`,
      recommended: i === 0,
      confidence: t.confidence || '',
      everyday_example: String(t.everyday_example || ''),
      insight: contracts.conform(contracts.CONCEPT_TEMPLATE.insight, { lens: p.lens, tension: t.tension, fear: t.fear, desire: t.desire, human_truth: t.human_truth, locked }),
    })),
  };
}

/** Cards for the Ideas screen (title / description / recommended). */
function insightCards(result) {
  return result.tensions.map((t) => ({
    id: t.id,
    title: t.insight.tension,
    description: [t.everyday_example, t.insight.human_truth && `Human truth: ${t.insight.human_truth}`].filter(Boolean).join(' — '),
    angle: result.lens,
    recommended: t.recommended,
    confidence: t.confidence,
    lens: result.lens,
    insight: t.insight,
    spine: 'creative', checkpoint: 2,
  }));
}

// ---------- Section 5b – Existing idea expansion (the idea the user gave on the Brief step) ----------
// The Brief step's "Your own idea" reaches this spine only inside brief.json (Section 1d), never as an input of its
// own and never from what is typed on the Ideas step (that stays steering for Regenerate). A brief.json built before
// the Brief step asked for it has a model-written idea or none; only one the user gave (field_status "prefilled")
// switches the Ideas step to the three versions.
const EXPANSION_VERSIONS = ['Polished', 'Sharper', 'Bolder'];
function briefIdea(brief) {
  const b = contracts.briefForCreative(brief);
  return b.field_status && b.field_status.USER_IDEA === 'prefilled' ? String(b.user_idea || '').trim() : '';
}

/** The stage asked again for the two-character rule. A second ask that fails doesn't lose the good ones of the first. */
async function askAgain(ask, got) {
  try { return (await ask(got.problems)).parsed; } catch (e) {
    if (!got.ok.length) throw e;
    console.warn(`[creative spine] the second ask failed, the ${got.ok.length} good answer(s) of the first are kept:`, e.message);
    return null;
  }
}

async function runIdeaExpansion(input = {}, { call = callClaude } = {}) {
  contracts.assertHandoff('Creative Spine (idea expansion)', input, ALLOWED);
  const { brief, correction = null } = input;
  const steer = String(input.steer || '').trim();
  const previous = (Array.isArray(input.previous) ? input.previous : []).filter(hasText);
  const b = contracts.briefForCreative(brief);
  if (!briefIdea(b)) throw new Error('This brief has no idea of the user\'s to expand.');
  const format = contracts.filmFormatFromBrief(b);
  const regenerate = steer || previous.length
    ? `\nCHANGE REQUESTED (Section 11, regenerate with feedback): write the 3 versions again, different from PREVIOUS VERSIONS.${steer ? ' USER NOTE is a constraint for this pass (e.g. "funnier", "different setting"): apply it to all three, keeping the core of the user\'s idea.' : ''}`
    : '';
  const ask = (twoCharacterCorrection) => runStage({
    key: 'creative.idea_expansion',
    stage: 'Section 5b – Existing idea expansion',
    what: 'The versions of your idea',
    call,
    maxTokens: 6000,
    instruction: `BRIEF.user_idea is the user's own idea from the Brief step (Section 1d). Run Section 5b on it for BRIEF: understand it, keep its core (its central idea, characters and any line the user wrote stay unless they break a Do or Don't or a safety rule), diagnose it with Section 8's criteria, then improve it into exactly 3 versions in this order: Polished (the same idea, only the weak parts fixed), Sharper (a stronger hook and payoff, same story), Bolder (the same insight pushed further: change the route; the film format never changes, it is the user's style, Section 6).
Each version is a complete angle (Section 5) resting on one insight (Section 1): name the lens, the tension and the human truth the idea plays on. Hooks come from the HOOK LIBRARY (Section 3), in brief.language and its script.
${formatBlock(format)}
${TWO_CHARACTERS_BLOCK} If the user's idea has more people, keep its two central people and drop the rest.${regenerate}
Run Prompt B, C-M11 safety and C-M14 Do's and Don'ts on every version. Return only JSON between @@JSON@@ and @@END@@:
{"understood": "one line: the hook, the story and the payoff", "weak": ["", ""],
 "versions": [{"version": "Polished", "what_changed": "one line: what changed and why it should move the primary KPI",
   "insight": {"lens": "#, name", "tension": "", "human_truth": "", "fear": "", "desire": ""},
   "angle": {"id": "u1", "name": "", "route": "", "cast": ["", ""], "plot": "one line that opens with a hook pattern and closes on its payoff",
     "hooks": [{"pattern": "", "library": "", "pulled": "YYYY-MM-DD", "line": "", "visual": "", "super": "", "payoff": ""}, {"pattern": "", "library": "", "pulled": "", "line": "", "visual": "", "super": "", "payoff": ""}],
     "format": "${format}", "mood": "", "rationale": "", "confidence": "High|Med|Low"}}]}
"versions" holds Polished, Sharper and Bolder, in that order. Never show raw scores.`,
    input: withCorrection({
      BRIEF: b, 'HOOK LIBRARY': hookLibraryText(),
      ...(previous.length ? { 'PREVIOUS VERSIONS (shown to the user; write different ones)': previous } : {}),
      ...(steer ? { 'USER NOTE': steer } : {}),
      ...(twoCharacterCorrection ? { 'TWO-CHARACTER CORRECTION (these versions broke the rule; answer again with each built around two people)': twoCharacterCorrection } : {}),
    }, correction),
    isUsable: (p) => Boolean(p && Array.isArray(p.versions) && p.versions.some((v) => v && v.angle && v.angle.name && v.insight && hasText(v.insight.lens) && hasText(v.insight.tension))),
  });
  const keep = (parsed) => {
    const list = (parsed && Array.isArray(parsed.versions) ? parsed.versions : [])
      .filter((v) => v && v.angle && v.angle.name && v.insight && hasText(v.insight.lens) && hasText(v.insight.tension)).slice(0, 3);
    const problems = [];
    const ok = list.filter((v) => { const p = twoCharacterProblems(`Version "${v.version || v.angle.name}"`, castOf(v.angle), angleTexts(v.angle)); problems.push(...p); return !p.length; });
    return { parsed, ok, problems };
  };
  let { parsed, version } = await ask(null);
  let got = keep(parsed);
  if (got.problems.length && got.ok.length < 3) {
    console.log('[creative spine] idea versions asked again for the two-character rule:', got.problems);
    const again = keep(await askAgain(ask, got));
    if (again.ok.length > got.ok.length) got = again;
  }
  // nothing usable came back at all (the model failed or answered off-shape): the same error as the other stages
  if (!got.ok.length && !got.problems.length) throw new Error('The Creative Spine returned no versions of your idea.');
  if (!got.ok.length) throw Object.assign(new Error('Your idea couldn\'t be kept to two characters. Edit "Your own idea" on the Brief step so it plays out between two people.'), { status: 422, code: 'TWO_CHARACTERS' });
  const p = got.parsed || {};
  return {
    spineVersion: version,
    format,
    understood: String(p.understood || ''),
    weak: (Array.isArray(p.weak) ? p.weak : []).filter(hasText).slice(0, 3).map(String),
    versions: got.ok.map((v, i) => {
      const label = EXPANSION_VERSIONS.find((x) => x.toLowerCase() === String(v.version || '').trim().toLowerCase()) || EXPANSION_VERSIONS[i] || `Version ${i + 1}`;
      return {
        version: label,
        what_changed: String(v.what_changed || ''),
        insight: contracts.conform(contracts.CONCEPT_TEMPLATE.insight, { ...v.insight, locked: false }),
        angle: {
          ...contracts.conform(contracts.CONCEPT_TEMPLATE.angles[0], { ...v.angle, id: `u${i + 1}` }),
          format,
          cast: castOf(v.angle),
          mood: String(v.angle.mood || ''),
          rationale: String(v.angle.rationale || v.what_changed || ''),
        },
      };
    }),
  };
}

/** The Ideas screen's cards for the user's own idea: its three versions, each carrying its insight and its angle. */
function ideaExpansionCards(result) {
  return result.versions.map((v, i) => ({
    id: `idea_${v.version.toLowerCase()}`,
    title: `${v.version}: ${v.angle.name}`,
    description: [v.angle.plot, v.what_changed && `What changed: ${v.what_changed}`].filter(Boolean).join(' — '),
    angle: v.insight.lens,
    recommended: i === 0,
    confidence: v.angle.confidence,
    lens: v.insight.lens,
    insight: v.insight,
    version: v.version,
    whatChanged: v.what_changed,
    ideaAngle: v.angle,
    userIdea: true,
    spine: 'creative', section: '5b',
  }));
}

/** The Opening screen for one version of the user's idea: its two hooks, the chosen one first (Section 5b skips angle generation). */
function ideaVersionOpeningCards(card, insight, format) {
  const a = contracts.conform(contracts.CONCEPT_TEMPLATE.angles[0], card && card.ideaAngle);
  if (!a.name || !a.hooks.length) return [];
  const extra = { format, cast: castOf(card.ideaAngle), mood: String((card.ideaAngle && card.ideaAngle.mood) || ''), rationale: String((card.ideaAngle && card.ideaAngle.rationale) || '') };
  return a.hooks.slice(0, 2).map((h, i) => {
    const angle = { ...a, ...extra, hooks: [h, ...a.hooks.filter((x) => x !== h)] };
    return {
      id: `${a.id || 'u'}_h${i + 1}`,
      archetype: `${a.name}${h.pattern ? ` · ${h.pattern}` : ''}`,
      type: a.route,
      hookLine: h.line || a.plot,
      text: h.line || a.plot,
      visualAction: [h.visual, h.payoff && `Ending: ${h.payoff}`].filter(Boolean).join(' — '),
      recommended: i === 0,
      confidence: a.confidence,
      angle,
      insight,
      format,
      userIdea: true,
      spine: 'creative', section: '5b',
    };
  });
}

// ---------- Section 4 – Framing ----------

async function runFraming(input = {}, { call = callClaude } = {}) {
  contracts.assertHandoff('Creative Spine (framing)', input, ALLOWED);
  const { brief, insight } = input;
  const b = contracts.briefForCreative(brief);
  const ins = contracts.conform(contracts.CONCEPT_TEMPLATE.insight, insight);
  const { parsed, version } = await runStage({
    key: 'creative.framing',
    stage: 'Section 4 – Framing',
    what: 'The framings',
    call,
    instruction: `Run Section 4 (Framing) for INSIGHT, using BRIEF only. Return only JSON between @@JSON@@ and @@END@@:
{"framings": [{"framing": "two lines", "why": "one line"}]} — the top 2 of the 3 you write, best first.`,
    input: { BRIEF: b, INSIGHT: ins },
    maxTokens: 2000,
  });
  const framings = (parsed && Array.isArray(parsed.framings) ? parsed.framings : []).slice(0, 2).filter((x) => x && x.framing);
  if (!framings.length) throw new Error('The Creative Spine returned no framings.');
  return { spineVersion: version, framings: framings.map((x) => ({ framing: String(x.framing), why: String(x.why || '') })) };
}

function framingCards(result) {
  return result.framings.map((f, i) => ({ id: `framing_${i + 1}`, title: f.framing.split('\n')[0], description: f.framing, coreIdea: f.framing, recommended: i === 0, framing: f.framing, why: f.why, spine: 'creative', section: 4 }));
}

// ---------- Checkpoint 3 – Angles (Sections 2, 3, 5, 8, 9, 10) ----------

async function runAngles(input = {}, { call = callClaude } = {}) {
  contracts.assertHandoff('Creative Spine (angles)', input, ALLOWED);
  const { brief, insight, framings = null, correction = null } = input;
  const b = contracts.briefForCreative(brief);
  const format = contracts.filmFormatFromBrief(b);
  const ins = contracts.conform(contracts.CONCEPT_TEMPLATE.insight, insight);
  const ask = (twoCharacterCorrection) => runStage({
    key: 'creative.angles',
    stage: 'Checkpoint 3 – Angles',
    what: 'The openings',
    call,
    maxTokens: 7000,
    instruction: `Using INSIGHT, FRAMINGS, the routes (Section 2) and the HOOK LIBRARY (Section 3), run Section 5 and write 5–10 angles for BRIEF.
${formatBlock(format)}
${TWO_CHARACTERS_BLOCK} Never propose a plot with a third person.
Every angle uses this format. Run Prompt B (cliché check), C-M11 safety, C-M14 Do's and Don'ts, C-M15 occasion, then score with Section 8.
Hooks are written in brief.language and its script. Record the pattern, the library and the date pulled.
Return only JSON between @@JSON@@ and @@END@@:
{"angles": [{"id": "a1", "name": "", "route": "", "cast": ["", ""], "plot": "one line that opens with a hook pattern and closes on its payoff",
  "hooks": [{"pattern": "", "library": "", "pulled": "YYYY-MM-DD", "line": "", "visual": "", "super": "", "payoff": ""}, {"pattern": "", "library": "", "pulled": "", "line": "", "visual": "", "super": "", "payoff": ""}],
  "format": "${format}", "mood": "", "rationale": "one line linking it to the primary KPI", "score": 0.0, "confidence": "High|Med|Low"}]}
Best first. Never show raw scores to the user (the app shows the confidence label only).`,
    input: withCorrection({
      BRIEF: b, INSIGHT: ins, FRAMINGS: framings || 'none — write the framings internally (Section 4) first', 'HOOK LIBRARY': hookLibraryText(),
      ...(twoCharacterCorrection ? { 'TWO-CHARACTER CORRECTION (these angles broke the rule; answer again with every angle built around two people)': twoCharacterCorrection } : {}),
    }, correction),
  });
  const keep = (parsed) => {
    const list = (parsed && Array.isArray(parsed.angles) ? parsed.angles : []).filter((a) => a && a.name).slice(0, 10);
    const problems = [];
    const ok = list.filter((a) => { const p = twoCharacterProblems(`Angle "${a.name}"`, castOf(a), angleTexts(a)); problems.push(...p); return !p.length; });
    return { list, ok, problems };
  };
  let { parsed, version } = await ask(null);
  let got = keep(parsed);
  if (got.problems.length) console.log('[creative spine] angles dropped for the two-character rule:', got.problems);
  // A three-person plot is never proposed: those angles are dropped. The stage is asked again (another full,
  // ~75s call) only when fewer than three good angles are left to choose from.
  if (got.problems.length && got.ok.length < 3) {
    const again = keep(await askAgain(ask, got));
    if (again.problems.length) console.log('[creative spine] angles dropped on the second ask:', again.problems);
    if (again.ok.length > got.ok.length) got = again;
  }
  if (!got.list.length) throw new Error('The Creative Spine returned no angles.');
  if (!got.ok.length) throw Object.assign(new Error('Every angle had more than two people in it. Try again, or change the idea so it plays out between two people.'), { status: 422, code: 'TWO_CHARACTERS' });
  const angles = got.ok.map((a, i) => ({
    ...contracts.conform(contracts.CONCEPT_TEMPLATE.angles[0], { ...a, id: a.id || `a${i + 1}` }),
    format,
    cast: castOf(a),
    mood: String(a.mood || ''),
    rationale: String(a.rationale || ''),
  }));
  return { spineVersion: version, format, insight: ins, angles };
}

/** Cards for the Opening screen (archetype / hookLine / visualAction): one card per angle, its first hook. */
function angleCards(result) {
  return result.angles.map((a, i) => {
    const h = a.hooks[0] || {};
    return {
      id: a.id,
      archetype: `${a.name}${h.pattern ? ` · ${h.pattern}` : ''}`,
      type: a.route,
      hookLine: h.line || a.plot,
      text: h.line || a.plot,
      visualAction: [h.visual, h.payoff && `Ending: ${h.payoff}`].filter(Boolean).join(' — '),
      recommended: i === 0,
      confidence: a.confidence,
      angle: a,
      insight: result.insight, // the idea card these angles were built on (Story checks it matches the idea sent)
      format: result.format,
      spine: 'creative', checkpoint: 3,
    };
  });
}

// ---------- Checkpoint 4 – Story & format → concept.json (Sections 6, 7, 9, 10, 12) ----------

async function runConcept(input = {}, { call = callClaude, ideaSource = 'engine' } = {}) {
  contracts.assertHandoff('Creative Spine (concept)', input, ALLOWED);
  const { brief, insight, angle, angles = [] } = input;
  const b = contracts.briefForCreative(brief);
  const format = contracts.filmFormatFromBrief(b);
  const ins = contracts.conform(contracts.CONCEPT_TEMPLATE.insight, insight);
  const chosen = contracts.conform(contracts.CONCEPT_TEMPLATE.angles[0], angle);
  if (!chosen.name && !chosen.hooks.length) throw new Error('Pick an angle first.');
  const angleCast = castOf(angle);
  const ask = (twoCharacterCorrection) => runStage({
    key: 'creative.concept',
    stage: 'Checkpoint 4 – Story & format',
    what: 'The story',
    call,
    instruction: `Build the concept for CHOSEN_ANGLE (Sections 7, 9 and 10) from BRIEF and INSIGHT.
${formatBlock(format)}
${TWO_CHARACTERS_BLOCK}${angleCast.length === 2 ? ' Keep the two people in CHOSEN_ANGLE_CAST.' : ''} The core idea, beats and ending play out between them only.
Lock the ending to the hook (Section 10). Use the length in brief.formats.lengths_s for the beats (Section 7).
Check brief.dos_donts (C-M14) and record the result in dos_donts_check; record how any occasion is used (occasion_use).
Return concept.json (Section 12) between @@JSON@@ and @@END@@ in exactly this shape. In this app the contract has one key Section 12 doesn't list, "cast": the two people (role and a few words each) the app checks against the two-character rule. The app fills brief_id, insight, angles, chosen_angle_id and idea_source itself, so leave them out.
{"cast": ["", ""], "dos_donts_check": [{"rule": "", "status": "met|broken|n/a"}], "occasion_use": {"event": "", "how_shown": "", "donts": []}, "concept": {"core_idea": "", "format": "${format}", "beats": ["", "", "", ""], "hook": {}, "ending_payoff": "", "mood": "", "visual_world": {"time": "", "light": "", "palette": "", "setting": ""}}, "ab_angle_id": null, "compliance_flags": []}`,
    input: {
      BRIEF: b, INSIGHT: ins, CHOSEN_ANGLE: chosen,
      ...(angleCast.length === 2 ? { CHOSEN_ANGLE_CAST: angleCast } : {}),
      ...(twoCharacterCorrection ? { 'TWO-CHARACTER CORRECTION (answer again with the story built around two people)': twoCharacterCorrection } : {}),
    },
  });
  // The concept's own cast, wherever it put it; with none, the chosen angle's two people it was told to keep (a
  // third person in the story is still caught against them).
  const conceptCast = (p) => {
    const own = castOf(p).length ? castOf(p) : castOf(p && p.concept);
    if (own.length || angleCast.length !== 2) return own;
    console.log('[creative spine] concept returned no "cast"; checked against the chosen angle\'s two people');
    return angleCast;
  };
  const conceptProblems = (p) => {
    const c = (p && p.concept) || {};
    // an answer that couldn't be read has no cast either; say so rather than "names 0 people"
    if (!Array.isArray(c.beats) || !c.beats.length) return ['The concept answer could not be read (no beats) — answer again in the shape given.'];
    return twoCharacterProblems('The concept', conceptCast(p), [c.core_idea, ...c.beats, c.ending_payoff, c.hook && c.hook.visual]);
  };
  let { parsed, version } = await ask(null);
  let problems = conceptProblems(parsed);
  if (problems.length) {
    console.log('[creative spine] concept asked again for the two-character rule:', problems);
    const again = await ask(problems);
    parsed = again.parsed;
    version = again.version;
    problems = conceptProblems(parsed);
  }
  if (problems.length) throw Object.assign(new Error(`The story couldn't be kept to two characters: ${problems.join(' ')} Go back and pick another opening.`), { status: 422, code: 'TWO_CHARACTERS' });
  const raw = parsed || {};
  const rawConcept = raw.concept || {};
  // The Script header reads the hook pattern, the ending and the mood from here. Whatever the concept answer leaves
  // blank comes from the chosen angle it was built on (its hook, that hook's payoff — Section 10 — and its mood),
  // so a thin answer can't reach Script with a header field missing.
  const angleHook = chosen.hooks[0] || {};
  const hook = { ...angleHook };
  if (rawConcept.hook && typeof rawConcept.hook === 'object' && !Array.isArray(rawConcept.hook)) {
    for (const [k, v] of Object.entries(rawConcept.hook)) if (hasText(v)) hook[k] = v;
  }
  const concept = contracts.normalizeConcept({
    ...raw,
    brief_id: contracts.contractId(b),
    insight: ins,
    angles: (Array.isArray(angles) && angles.length ? angles : [chosen]),
    chosen_angle_id: chosen.id || 'a1',
    idea_source: ideaSource,
    concept: {
      ...rawConcept,
      format,
      hook,
      ending_payoff: hasText(rawConcept.ending_payoff) ? rawConcept.ending_payoff : (hook.payoff || ''),
      mood: hasText(rawConcept.mood) ? rawConcept.mood : String((angle && angle.mood) || ''),
    },
  });
  if (!concept.concept.beats.length) throw new Error('The Creative Spine returned a concept without beats.');
  return { spineVersion: version, concept };
}

/** /story response: concept.json plus the few fields the studio already reads. */
function storyResponse(result, creativeStyle) {
  const c = result.concept.concept;
  return {
    concept: result.concept,
    format: creativeStyle,
    filmFormat: c.format,
    core_idea: c.core_idea,
    coreIdea: c.core_idea,
    beats: c.beats,
    mood: c.mood,
    ending: c.ending_payoff,
    setting: c.visual_world.setting,
    visualWorld: c.visual_world,
    spine: 'creative', checkpoint: 4, spineVersion: result.spineVersion,
  };
}

module.exports = { runInsight, insightCards, runIdeaExpansion, ideaExpansionCards, ideaVersionOpeningCards, briefIdea, EXPANSION_VERSIONS, runFraming, framingCards, runAngles, angleCards, runConcept, storyResponse, hookLibraryText, HOOK_LIBRARIES };
