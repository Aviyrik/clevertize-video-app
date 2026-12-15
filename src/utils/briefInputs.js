// The Brief Spine v2 inputs the Brief and Settings screens collect (engine/spines/brief.md Section 1).
// Browser copy of engine/briefInputs.js: keep the key list, the clean-up and the signature identical, because the
// server compares the signature recorded on the AI Understanding with the one the studio sends.

const TEXT_KEYS = ['videoObjective', 'brandAudience', 'valueProp', 'audienceRegion', 'competitors', 'notes', 'emotion', 'userIdea'];
const LIST_KEYS = ['brandColours', 'brandFonts'];
// videoAudience is "Who should watch it?", typed as the studio's targetAudience (a field older than these)
export const BRIEF_INPUT_KEYS = [...TEXT_KEYS, ...LIST_KEYS, 'videoAudience'];

const MAX_TEXT = 1200;
const MAX_ITEMS = 8;

const text = (v) => (typeof v === 'string' ? v.trim().slice(0, MAX_TEXT) : '');

export function listOf(v) {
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

/** The new inputs from a userContext or a stored snapshot, every key present. */
export function pickBriefInputs(src) {
  const s = src && typeof src === 'object' ? src : {};
  const out = {};
  for (const k of TEXT_KEYS) out[k] = text(s[k]);
  for (const k of LIST_KEYS) out[k] = listOf(s[k]);
  // "Who should watch it?" is the studio's targetAudience; a stored snapshot keeps it as videoAudience
  out.videoAudience = text(s.targetAudience !== undefined ? s.targetAudience : s.videoAudience);
  return out;
}

/** Every new input at its empty value: what a project saved before these fields existed reads as. */
export const EMPTY_BRIEF_INPUTS = Object.freeze(pickBriefInputs({}));

/** Stable text of the inputs, for "did they change since the AI Understanding was made". */
export function briefInputsSignature(src) {
  const n = pickBriefInputs(src);
  return JSON.stringify(BRIEF_INPUT_KEYS.map((k) => [k, n[k]]));
}

// The five funnel stages and each one's primary KPIs (Brief Spine B-M14), as engine/briefInputs.js holds them, for the
// Understanding screen's "check what we filled in" list.
export const OBJECTIVE_STAGES = ['Awareness', 'Consideration', 'Conversion', 'Retention', 'Launch'];
export const STAGE_PRIMARY_KPIS = {
  Awareness: ['Reach', '3s hold rate', 'ThruPlay / VTR'],
  Consideration: ['CTR', 'Landing page views'],
  Conversion: ['CPA', 'ROAS', 'CVR'],
  Retention: ['Repeat purchase rate', 'CRM CTR'],
  Launch: ['Reach + CTR'],
};
