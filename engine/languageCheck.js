/**
 * engine/languageCheck.js — which words are in the film's language and which stay in English (Script Spine S-M2,
 * Creative Spine C-M25, Brief Spine B-M5).
 *
 * In the film's language, in its own script: what the audience hears or reads in the film — dialogue, VO, supers,
 * callouts, disclaimers and captions, and a hook's line and super. Everything else the engine writes is in English:
 * titles, summaries and labels the app shows, the script header, the Context Block, Visual fields, frame descriptions,
 * Sound Design and Editing Notes.
 *
 * The rule checks here cost nothing. ensureEnglish() repairs an answer that broke the rule before anyone sees it: a
 * name given as "<native> (English)" keeps its English, anything else goes back in one small request holding only the
 * wrong fields, never the whole stage again.
 */

const { callClaude } = require('./claude');
const { outputBudget } = require('./outputBudget');
const { parseJSONBlock } = require('./parse');
const { SCRIPT_LETTERS, INDIAN_LETTERS } = require('../src/utils/languages.js');

const ANY_LETTER = /\p{L}/u;
const LATIN_LETTER = /[A-Za-z]/;

/** Text without what it quotes: a spoken line or screen text named inside an English field may be in the language. */
function withoutQuoted(text) {
  return String(text || '')
    .replace(/"[^"]*"|“[^”]*”|«[^»]*»/g, ' ')
    // single quotes need a boundary on both sides, so the apostrophe in "don't" never opens a quote
    .replace(/(^|[\s:(,;/—–-])(?:'[^\n]*?'|‘[^\n]*?’)(?=[\s.,;:)!?/—–-]|$)/g, '$1 ');
}

/** Text without the brand and product names, which keep their own spelling in any language. */
function withoutNames(text, names = []) {
  let t = String(text || '');
  const parts = (Array.isArray(names) ? names : [names]).flatMap((n) => String(n || '').split(/\s+/)).filter(Boolean);
  for (const w of [...new Set(parts)].sort((a, b) => b.length - a.length)) {
    const esc = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // a one or two letter word in a name ("A One Store") is only taken out where it stands alone
    t = t.replace(new RegExp(w.length > 2 ? esc : `(?<![\\p{L}\\p{M}])${esc}(?![\\p{L}\\p{M}])`, 'giu'), ' ');
  }
  return t;
}

/** Is this field, which must be in English, written in another script? quoted: false for names and titles. */
function notEnglish(text, { names = [], quoted = true } = {}) {
  const t = withoutNames(quoted ? withoutQuoted(text) : text, names);
  return INDIAN_LETTERS.test(t);
}

// Codes that stay in Latin letters in any language's on-screen text (small print mostly): never words to translate
const CODES = /(?<![A-Za-z])(?:T\s?&\s?C(?:'?s)?|FSSAI|EMI|UPI|GST|OTP|COD|BIS|ISI|ISO|RERA|SEBI|IRDAI|AMFI|www\.\S+|\S+\.(?:com|in|co|org|net)\b\S*)(?![A-Za-z])/gi;

/**
 * What is wrong with words the audience hears or reads, for a film in this script: '' when nothing is.
 * onScreen: supers, callouts and disclaimers, where a code such as T&C or FSSAI may stay in Latin letters.
 */
function lineProblem(text, script, { names = [], onScreen = false } = {}) {
  let t = withoutNames(text, names);
  if (onScreen) t = t.replace(CODES, ' ');
  if (!ANY_LETTER.test(t)) return ''; // a figure, or only the brand's name
  if (!script || script === 'Latin') return INDIAN_LETTERS.test(t) ? 'is not in Latin script' : '';
  const own = SCRIPT_LETTERS[script];
  if (!own) return '';
  if (!own.test(t)) return `is not in ${script}`;
  if (LATIN_LETTER.test(t)) return `mixes Roman letters into a ${script} line — write English words as spoken, in ${script}`;
  const other = Object.keys(SCRIPT_LETTERS).find((k) => k !== script && SCRIPT_LETTERS[k].test(t));
  return other ? `mixes ${other} letters into a ${script} line` : '';
}

/** "ਖਾਲੀ ਹੱਥ ਨਾ ਜਾਈਂ (Don't Show Up Empty-Handed)" → "Don't Show Up Empty-Handed"; '' when there is no English gloss. */
function englishGloss(text) {
  const t = String(text || '').trim();
  const inside = t.match(/^(.*?)\s*[([]([^()[\]]{2,160})[)\]]\s*$/s);
  if (inside && INDIAN_LETTERS.test(inside[1]) && !INDIAN_LETTERS.test(inside[2]) && LATIN_LETTER.test(inside[2])) return inside[2].trim();
  const parts = t.split(/\s+[|/–—-]\s+/);
  const english = parts.filter((p) => LATIN_LETTER.test(p) && !INDIAN_LETTERS.test(p));
  return parts.length === 2 && english.length === 1 ? english[0].trim() : '';
}

// names, titles and one-word labels: no quoted exception (a title in quotes is still a title)
const TITLE_KEYS = new Set(['name', 'title', 'mood', 'route', 'pattern', 'library', 'lens', 'confidence']);

/** Every string in `value` that must be English and isn't: [{ holder, key, text, path, title }]. skip: keys left alone. */
function wrongFields(value, { skip = [], names = [] } = {}) {
  const left = new Set(skip);
  const out = [];
  const visit = (holder, key, path) => {
    const v = holder[key];
    const label = [...path].reverse().find((k) => typeof k === 'string');
    if (typeof v === 'string') {
      const title = TITLE_KEYS.has(label);
      if (notEnglish(v, { names, quoted: !title })) out.push({ holder, key, text: v, path: path.join('.'), title });
    } else if (v && typeof v === 'object') {
      for (const k of Object.keys(v)) if (!left.has(k)) visit(v, Array.isArray(v) ? Number(k) : k, [...path, Array.isArray(v) ? Number(k) : k]);
    }
  };
  visit({ value }, 'value', []);
  return out;
}

const FIX_PROMPT = `You correct the language of single fields from an ad script tool. Each item has the text and the language it must be in.
- "English": write it in plain, natural English. A line quoted inside it (a spoken line, or words on a screen) stays exactly as it is, inside its quotes.
- Any other language: write it as a person from there would really say it, in the script given, including everyday English words, spelled as they are spoken in that script. Never translate word for word.
Keep the meaning, the length, every number and all names. Keep a speaker's name and colon at the start of a line as they are. Add nothing.
Return only JSON between @@JSON@@ and @@END@@: {"1": "corrected text", "2": "corrected text"}, one entry for every item.`;

/**
 * One small request that corrects single fields. items: [{ text, want }]; answers a list of strings ('' = no answer).
 * script: the film's, when some of them are to be written in it.
 */
async function fixFields(items, { call = callClaude, what, script = 'Latin' } = {}) {
  const raw = await call({
    stage: 'language.fix',
    what,
    system: FIX_PROMPT,
    content: `ITEMS: ${JSON.stringify(Object.fromEntries(items.map((it, i) => [i + 1, { must_be_in: it.want, text: it.text }])))}`,
    maxTokens: outputBudget(4000, script),
    thinking: false,
  });
  let got = {};
  try { got = parseJSONBlock(raw) || {}; } catch (_) { got = {}; }
  return items.map((_, i) => String(got[i + 1] || '').trim());
}

/** The answer still breaks the language rule after a correction: said plainly, never as "nothing came back". */
function languageError(what) {
  return Object.assign(new Error(`${what} came back in the wrong language. Nothing you entered is lost. Please try again.`), { status: 422, code: 'LANGUAGE_CHECK_FAILED' });
}

/**
 * Corrects, in place, every field of a stage's answer that must be English and isn't, and returns the answer.
 * what: how the error names it ("The ideas"). Throws languageError when a field is still wrong after the correction.
 */
async function ensureEnglish(value, { what = 'The answer', skip = [], names = [], call = callClaude } = {}) {
  if (!value || typeof value !== 'object') return value;
  const find = () => wrongFields(value, { skip, names });
  for (const w of find()) { const gloss = w.title && englishGloss(w.text); if (gloss) w.holder[w.key] = gloss; }
  const wrong = find();
  if (!wrong.length) return value;
  console.log(`[language] ${what}: ${wrong.length} field(s) not in English, corrected: ${wrong.slice(0, 6).map((w) => w.path).join(', ')}`);
  const fixed = await fixFields(wrong.map((w) => ({ text: w.text, want: 'English' })), { call, what });
  wrong.forEach((w, i) => { if (fixed[i]) w.holder[w.key] = fixed[i]; });
  const left = find();
  if (left.length) {
    console.warn(`[language] ${what}: still not in English after the correction: ${left.map((w) => w.path).join(', ')}`);
    throw languageError(what);
  }
  return value;
}

module.exports = { withoutQuoted, withoutNames, notEnglish, lineProblem, englishGloss, wrongFields, fixFields, ensureEnglish, languageError };
