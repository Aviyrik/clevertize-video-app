/**
 * engine/briefInputs.js — the Brief Spine v2 inputs the Brief and Settings screens collect (brief.md Section 1).
 * The same list lives in src/utils/briefInputs.js for the browser (it can't require this file); keep the two in step.
 *
 * Every key is optional at this level. A project, draft or business saved before these fields existed has none of
 * them, and that reads as "not given": the Brief Spine marks the field unknown (or infers it, Section 1) and nothing
 * downstream refuses to run because a key is missing.
 */

const crypto = require('crypto');

const TEXT_KEYS = ['videoObjective', 'brandAudience', 'valueProp', 'audienceRegion', 'competitors', 'notes', 'emotion', 'userIdea'];
const LIST_KEYS = ['brandColours', 'brandFonts'];
// videoAudience is "Who should watch it?", typed as the studio's targetAudience (a field older than these)
const BRIEF_INPUT_KEYS = [...TEXT_KEYS, ...LIST_KEYS, 'videoAudience'];

const MAX_TEXT = 1200;
const MAX_ITEMS = 8;

const text = (v) => (typeof v === 'string' ? v.trim().slice(0, MAX_TEXT) : '');

// "Navy, #C5EF34; cream" or ['Navy', '#C5EF34'] → ['Navy', '#C5EF34', 'cream']
function list(v) {
  const raw = Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[,;\n]/) : [];
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    const s = typeof item === 'string' ? item.trim().slice(0, 60) : '';
    if (!s || seen.has(s.toLowerCase())) continue;
    seen.add(s.toLowerCase());
    out.push(s);
    if (out.length >= MAX_ITEMS) break;
  }
  return out;
}

/** The new inputs from a form, a userContext or a stored snapshot, every key present. */
function pickBriefInputs(src) {
  const s = src && typeof src === 'object' ? src : {};
  const out = {};
  for (const k of TEXT_KEYS) out[k] = text(s[k]);
  for (const k of LIST_KEYS) out[k] = list(s[k]);
  // "Who should watch it?" is the studio's targetAudience; a stored snapshot keeps it as videoAudience
  out.videoAudience = text(s.targetAudience !== undefined ? s.targetAudience : s.videoAudience);
  return out;
}

const hasAnyBriefInput = (src) => {
  const n = pickBriefInputs(src);
  return BRIEF_INPUT_KEYS.some((k) => (Array.isArray(n[k]) ? n[k].length : n[k]));
};

/** Stable text of the inputs, for "did they change since the AI Understanding was made". */
function briefInputsSignature(src) {
  const n = pickBriefInputs(src);
  return JSON.stringify(BRIEF_INPUT_KEYS.map((k) => [k, n[k]]));
}

const hashBriefInputs = (src) => crypto.createHash('sha256').update(briefInputsSignature(src)).digest('hex').slice(0, 16);

// Brief Spine Section 5: the funnel stage sets the primary KPI. The first option is the default.
const OBJECTIVE_STAGES = ['Awareness', 'Consideration', 'Conversion', 'Retention', 'Launch'];
const STAGE_KPIS = {
  Awareness: { primary: ['Reach', '3s hold rate', 'ThruPlay / VTR'], secondary: ['Ad recall', 'Brand search lift'] },
  Consideration: { primary: ['CTR', 'Landing page views'], secondary: ['Saves', 'Shares', 'Engagement rate'] },
  Conversion: { primary: ['CPA', 'ROAS', 'CVR'], secondary: ['Add-to-cart', 'CTR'] },
  Retention: { primary: ['Repeat purchase rate', 'CRM CTR'], secondary: ['App opens'] },
  Launch: { primary: ['Reach + CTR'], secondary: ['Waitlist sign-ups', 'Saves'] },
};

const stageOf = (v) => {
  const s = String(v || '').trim().toLowerCase();
  if (!s) return '';
  if (/^retention|re-?engage/.test(s)) return 'Retention';
  return OBJECTIVE_STAGES.find((x) => x.toLowerCase() === s) || '';
};

const kpiKey = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9+]/g, '');

/** The stage's own KPI that matches `name`, else the stage's default primary KPI ('' without a stage). */
function primaryKpiFor(stage, name) {
  const st = stageOf(stage);
  if (!st) return '';
  const options = STAGE_KPIS[st].primary;
  const want = kpiKey(name);
  if (want) {
    const hit = options.find((o) => kpiKey(o) === want || kpiKey(o).includes(want) || (want.length > 2 && want.includes(kpiKey(o))));
    if (hit) return hit;
  }
  return options[0];
}

// The question each field is asked with on screen (brief.md Section 1, B-M23), for lists the user reads.
const FIELD_QUESTIONS = {
  BRAND_NAME: "What's your brand called?",
  PRODUCT: 'What do you sell?',
  BRAND_AUDIENCE: 'Who is it for?',
  VALUE_PROP: 'What makes you different?',
  BRAND_TONE: 'How does your brand sound?',
  URL: 'Your website or social page',
  VIDEO_SUBJECT: 'What do you need a video of?',
  OBJECTIVE: 'What should this video do for you?',
  BUSINESS_PROBLEM: 'What should this video do for you?',
  AUDIENCE: 'Who should watch it?',
  OFFER: 'Is there an offer, launch or event to tie it to?',
  OCCASION: 'Is there an offer, launch or event to tie it to?',
  COMPETITORS: 'Who are your main competitors?',
  PLATFORMS: 'Where will it run?',
  FORMATS: 'How long, and in what size?',
  LANGUAGE: 'In what language?',
  NOTES: 'Anything else we should know?',
  AUDIENCE_REGION: 'Which country or region are your customers in?',
  FORMAT_STYLE: 'Which video style do you want?',
  EMOTION: 'How should viewers feel?',
  USER_IDEA: 'Your own idea',
  BRAND_STYLE: 'Brand fonts and colours',
  OBJECTIVE_STAGE: 'Funnel stage',
  PRIMARY_KPI: 'Primary KPI',
};

module.exports = {
  BRIEF_INPUT_KEYS,
  listOf: list,
  pickBriefInputs,
  hasAnyBriefInput,
  briefInputsSignature,
  hashBriefInputs,
  OBJECTIVE_STAGES,
  STAGE_KPIS,
  stageOf,
  primaryKpiFor,
  FIELD_QUESTIONS,
};
