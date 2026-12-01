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

// One retry when the answer can't be read; no canned fallback ideas (C-M2: every idea traces back to the brief).
async function runStage({ stage, instruction, input, call, maxTokens = 5000, isUsable = (p) => Boolean(p && typeof p === 'object' && Object.keys(p).length) }) {
  const spine = loadSpine('creative');
  const req = {
    system: `${spine.text}\n\n=== RUN NOW (CleverCut app) — ${stage} ===\n${instruction}`,
    content: Object.entries(input).map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`).join('\n\n'),
    maxTokens,
    thinking: false,
  };
  let parsed = null;
  for (let attempt = 0; attempt < 2 && !isUsable(parsed); attempt++) {
    try { parsed = parseJSONBlock(await call(req)); } catch (e) {
      if (e.configMissing) throw e;
      parsed = null;
    }
  }
  return { parsed, version: spine.version };
}

// 'correction': the app's Creative Guardrails check (Do's and Don'ts from brief.json) asking for one repair pass
// 'user_idea': the idea the user wrote themselves (Section 5b, brief.user_idea)
// 'steer' / 'previous': Regenerate at Checkpoint 2 — the user's direction for new ideas, and the ones shown
const ALLOWED = ['brief', 'insight', 'framings', 'angle', 'angles', 'locked', 'correction', 'user_idea', 'steer', 'previous'];
const withCorrection = (input, correction) => (correction ? { ...input, 'GUARDRAIL CORRECTION (brief.dos_donts were broken; fix and answer again)': correction } : input);
const hasText = (v) => Boolean(String(v || '').trim());

// Section 5b: a user's own idea keeps its core through every stage after Checkpoint 2
const USER_IDEA_RULE = 'USER_IDEA is the idea the user wrote themselves (Section 5b, "Keep the core"): its central situation, its people and any line they wrote stay, unless they break a Do or Don\'t or a safety rule. Build on it; never swap it for a different idea.';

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
    stage: 'Checkpoint 2 – Insight',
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

// ---------- Checkpoint 2 for the user's own idea (Section 5b "Understand it" + Section 1) ----------
// A typed idea arrives with no insight. This finds the one behind it — the lens, the customer tension it plays on,
// the human truth, the fear and the desire — the same fields Checkpoint 2 gives a generated idea, so the idea goes
// through Angles, Story and Script exactly as a picked one does.
async function runIdeaInsight(input = {}, { call = callClaude } = {}) {
  contracts.assertHandoff('Creative Spine (own idea)', input, ALLOWED);
  const { brief, correction = null } = input;
  const idea = String(input.user_idea || '').trim();
  if (!idea) throw Object.assign(new Error('Write your idea first.'), { status: 400 });
  const b = contracts.briefForCreative(brief);
  const format = contracts.filmFormatFromBrief(b);
  const { parsed, version } = await runStage({
    stage: 'Checkpoint 2 – Insight (own idea)',
    call,
    maxTokens: 1500,
    instruction: `The user wrote their own idea (USER_IDEA, brief.user_idea). Run Section 5b "Understand it": restate it in one line (the hook, the story, the payoff). Then find the insight it rests on, using Section 1 with BRIEF: pick the lens that fits this idea best (Section 1 scoring), and name the customer tension it plays on, the human truth it shows (Prompt C), and the fear and the desire behind it. Trace each to BRIEF (C-M2).
${USER_IDEA_RULE} Describe the insight behind the user's idea; don't replace the idea with a different one.
${formatBlock(format)}
Return only JSON between @@JSON@@ and @@END@@:
{"idea": "the user's idea restated in one line", "lens": "#, name", "tension": "", "fear": "", "desire": "", "human_truth": ""}
"lens" and "tension" are required.`,
    input: withCorrection({ BRIEF: b, USER_IDEA: idea }, correction),
    isUsable: (p) => Boolean(p && hasText(p.lens) && hasText(p.tension)),
  });
  const p = parsed || {};
  if (!hasText(p.lens) || !hasText(p.tension)) {
    throw Object.assign(new Error('We couldn’t work out the insight behind your idea. Try again, or add a little more about who it’s for and what happens.'), { status: 502, code: 'INSIGHT_INCOMPLETE' });
  }
  return {
    spineVersion: version,
    idea,
    restated: String(p.idea || ''),
    insight: contracts.conform(contracts.CONCEPT_TEMPLATE.insight, { lens: p.lens, tension: p.tension, fear: p.fear, desire: p.desire, human_truth: p.human_truth, locked: false }),
  };
}

// ---------- Section 4 – Framing ----------

async function runFraming(input = {}, { call = callClaude } = {}) {
  contracts.assertHandoff('Creative Spine (framing)', input, ALLOWED);
  const { brief, insight } = input;
  const b = contracts.briefForCreative(brief);
  const ins = contracts.conform(contracts.CONCEPT_TEMPLATE.insight, insight);
  const { parsed, version } = await runStage({
    stage: 'Section 4 – Framing',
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
  const userIdea = String(input.user_idea || '').trim();
  const b = contracts.briefForCreative(brief);
  const format = contracts.filmFormatFromBrief(b);
  const ins = contracts.conform(contracts.CONCEPT_TEMPLATE.insight, insight);
  const ask = (twoCharacterCorrection) => runStage({
    stage: 'Checkpoint 3 – Angles',
    call,
    maxTokens: 7000,
    instruction: `Using INSIGHT, FRAMINGS, the routes (Section 2) and the HOOK LIBRARY (Section 3), run Section 5 and write 5–10 angles for BRIEF.${userIdea ? `\n${USER_IDEA_RULE} Every angle tells USER_IDEA: vary the route, the hook and the payoff around it, not the idea.` : ''}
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
      BRIEF: b, INSIGHT: ins, ...(userIdea ? { USER_IDEA: userIdea } : {}), FRAMINGS: framings || 'none — write the framings internally (Section 4) first', 'HOOK LIBRARY': hookLibraryText(),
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
    const again = keep((await ask(got.problems)).parsed);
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
  return { spineVersion: version, format, insight: ins, angles, ...(userIdea ? { userIdea } : {}) };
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
      insight: result.insight,
      // the typed idea these angles were built on: Story reuses this card's insight only for the same idea
      ...(result.userIdea ? { userIdea: result.userIdea } : {}),
      format: result.format,
      spine: 'creative', checkpoint: 3,
    };
  });
}

// ---------- Checkpoint 4 – Story & format → concept.json (Sections 6, 7, 9, 10, 12) ----------

async function runConcept(input = {}, { call = callClaude, ideaSource = 'engine' } = {}) {
  contracts.assertHandoff('Creative Spine (concept)', input, ALLOWED);
  const { brief, insight, angle, angles = [] } = input;
  const userIdea = String(input.user_idea || '').trim();
  const b = contracts.briefForCreative(brief);
  const format = contracts.filmFormatFromBrief(b);
  const ins = contracts.conform(contracts.CONCEPT_TEMPLATE.insight, insight);
  const chosen = contracts.conform(contracts.CONCEPT_TEMPLATE.angles[0], angle);
  if (!chosen.name && !chosen.hooks.length) throw new Error('Pick an angle first.');
  const angleCast = castOf(angle);
  const ask = (twoCharacterCorrection) => runStage({
    stage: 'Checkpoint 4 – Story & format',
    call,
    instruction: `Build the concept for CHOSEN_ANGLE (Sections 7, 9 and 10) from BRIEF and INSIGHT.${userIdea ? `\n${USER_IDEA_RULE} The core idea is USER_IDEA, told through CHOSEN_ANGLE.` : ''}
${formatBlock(format)}
${TWO_CHARACTERS_BLOCK}${angleCast.length === 2 ? ' Keep the two people in CHOSEN_ANGLE_CAST.' : ''} The core idea, beats and ending play out between them only.
Lock the ending to the hook (Section 10). Use the length in brief.formats.lengths_s for the beats (Section 7).
Check brief.dos_donts (C-M14) and record the result in dos_donts_check; record how any occasion is used (occasion_use).
Return concept.json (Section 12) between @@JSON@@ and @@END@@ in exactly this shape. In this app the contract has one key Section 12 doesn't list, "cast": the two people (role and a few words each) the app checks against the two-character rule. The app fills brief_id, insight, angles, chosen_angle_id and idea_source itself, so leave them out.
{"cast": ["", ""], "dos_donts_check": [{"rule": "", "status": "met|broken|n/a"}], "occasion_use": {"event": "", "how_shown": "", "donts": []}, "concept": {"core_idea": "", "format": "${format}", "beats": ["", "", "", ""], "hook": {}, "ending_payoff": "", "mood": "", "visual_world": {"time": "", "light": "", "palette": "", "setting": ""}}, "ab_angle_id": null, "compliance_flags": []}`,
    input: {
      BRIEF: b, INSIGHT: ins, ...(userIdea ? { USER_IDEA: userIdea } : {}), CHOSEN_ANGLE: chosen,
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

module.exports = { runInsight, insightCards, runIdeaInsight, runFraming, framingCards, runAngles, angleCards, runConcept, storyResponse, hookLibraryText, HOOK_LIBRARIES };
