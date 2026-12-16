// Film languages and their scripts (Brief Spine B-M5, Script Spine S-M2).
// Only the dialogue and voiceover are written in the film's language and its script. Everything else the engine
// writes (titles, summaries, Visual fields, Context Block, frame descriptions, prompts for the image and video
// models) is in English, except writing the model draws inside a scene (a sign, a phone screen, packaging copy),
// which follows the film's language (S-M5).

const FILM_LANGUAGES = ['English', 'Hindi', 'Marathi', 'Bengali', 'Gujarati', 'Punjabi', 'Tamil', 'Telugu', 'Kannada', 'Malayalam'];

// Unicode blocks for each script the app writes dialogue in
const SCRIPT_RANGES = {
  Devanagari: /[ऀ-ॿ]/,
  Bengali: /[ঀ-৿]/,
  Gurmukhi: /[਀-੿]/,
  Gujarati: /[઀-૿]/,
  Tamil: /[஀-௿]/,
  Telugu: /[ఀ-౿]/,
  Kannada: /[ಀ-೿]/,
  Malayalam: /[ഀ-ൿ]/,
};
const INDIC = /[ऀ-ൿ]/;
const LATIN_LETTERS = /[A-Za-z]/;

/**
 * The script a language is written in. Hindi and Marathi (and Hinglish, kept for films made before it left the
 * list) use Devanagari; scriptMode "roman" is the app's romanized test mode for those three.
 */
function scriptOf(language, scriptMode) {
  const l = String(language || 'English').toLowerCase();
  if (/hindi|hinglish|marathi/.test(l)) return scriptMode === 'roman' ? 'Latin' : 'Devanagari';
  if (/bengali|bangla/.test(l)) return 'Bengali';
  if (/punjabi/.test(l)) return 'Gurmukhi';
  if (/gujarati/.test(l)) return 'Gujarati';
  if (/tamil/.test(l)) return 'Tamil';
  if (/telugu/.test(l)) return 'Telugu';
  if (/kannada/.test(l)) return 'Kannada';
  if (/malayalam/.test(l)) return 'Malayalam';
  return 'Latin';
}

/** Text with anything in quotes taken out: the words a scene shows on a sign or screen (S-M5). */
function withoutQuoted(text) {
  return String(text || '')
    .replace(/"[^"]*"|“[^”]*”|‘[^’]*’|«[^»]*»/g, ' ')
    // straight single quotes ('ਅਸਲ ਕੀਮਤ ਨਾਲ'), but not an apostrophe inside a word (Simran's, don't)
    .replace(/(^|[^\p{L}\p{M}\p{N}])'[^'\n]+'(?![\p{L}\p{M}\p{N}])/gu, '$1 ');
}

/** Problems with one spoken line (dialogue, VO, the spoken CTA) for the film's script — the same rule the Script Spine gate applies. */
function spokenLineProblem(line, script, { brand = '' } = {}) {
  let text = String(line || '');
  for (const w of String(brand || '').split(/\s+/).filter(Boolean)) text = text.split(w).join(' ');
  if (!text.trim()) return '';
  if (script === 'Latin') return INDIC.test(text) ? 'is not in English letters' : '';
  const range = SCRIPT_RANGES[script];
  if (!range) return '';
  if (!range.test(text)) return `is not in ${script} script`;
  if (script === 'Devanagari' && LATIN_LETTERS.test(text)) return 'mixes Roman letters into a Devanagari line — write English words as they are spoken, in Devanagari';
  return '';
}

/** Problem with a field that must be in English: any Indian script outside quoted on-screen writing (S-M2). */
/** The unquoted runs of Indic writing in a crew note, so a repair can be told exactly which words to put in English. */
function nonEnglishWords(text) {
  return withoutQuoted(text).match(/[ऀ-ൿ]+(?:[\s,]+[ऀ-ൿ]+)*/g) || [];
}

function englishFieldProblem(text, { allowQuoted = true } = {}) {
  const t = allowQuoted ? withoutQuoted(text) : String(text || '');
  return INDIC.test(t) ? 'is not in English' : '';
}

module.exports = { FILM_LANGUAGES, SCRIPT_RANGES, scriptOf, withoutQuoted, spokenLineProblem, englishFieldProblem, nonEnglishWords };
