// The film languages both studios offer: exactly these ten (Brief Spine B-M5, Script Spine S-M2), each in its own
// script. One list for the browser and the engine, so the two studios, the script importer and brief.json's
// language.script can't drift apart.
const FILM_LANGUAGE_SCRIPTS = {
  English: 'Latin',
  Hindi: 'Devanagari',
  Marathi: 'Devanagari',
  Tamil: 'Tamil',
  Telugu: 'Telugu',
  Kannada: 'Kannada',
  Malayalam: 'Malayalam',
  Bengali: 'Bengali',
  Odia: 'Odia',
  Punjabi: 'Gurmukhi',
};
const FILM_LANGUAGES = Object.keys(FILM_LANGUAGE_SCRIPTS);

// The letters of each script. The danda (। ॥) is left out of Devanagari: Punjabi, Bengali and Odia use it too.
// Gujarati is no longer offered; it stays here so a film made in it still opens and is still checked.
const SCRIPT_LETTERS = {
  Devanagari: /[\u0900-\u0963\u0966-\u097F]/,
  Bengali: /[\u0980-\u09FF]/,
  Gurmukhi: /[\u0A00-\u0A7F]/,
  Gujarati: /[\u0A80-\u0AFF]/,
  Odia: /[\u0B00-\u0B7F]/,
  Tamil: /[\u0B80-\u0BFF]/,
  Telugu: /[\u0C00-\u0C7F]/,
  Kannada: /[\u0C80-\u0CFF]/,
  Malayalam: /[\u0D00-\u0D7F]/,
};
const INDIAN_LETTERS = /[\u0900-\u0963\u0966-\u0D7F]/;

/**
 * The script a language is written in. Names from before the ten (Hinglish, Gujarati) keep theirs, so a saved film
 * still works. scriptMode "roman" is the app's romanized test mode for Hindi and Marathi.
 */
function scriptOf(language, scriptMode) {
  const l = String(language || 'English').trim().toLowerCase();
  if (/hindi|hinglish|marathi/.test(l)) return scriptMode === 'roman' ? 'Latin' : 'Devanagari';
  if (/gujarati/.test(l)) return 'Gujarati';
  if (/bangla/.test(l)) return 'Bengali';
  if (/oriya/.test(l)) return 'Odia';
  const name = FILM_LANGUAGES.find((x) => l.includes(x.toLowerCase()));
  return name ? FILM_LANGUAGE_SCRIPTS[name] : 'Latin';
}

/** The options for a language picker: the ten, plus a saved film's own older choice so its setting still shows. */
function languageOptions(current) {
  return !current || FILM_LANGUAGES.includes(current) ? FILM_LANGUAGES : [current, ...FILM_LANGUAGES];
}

/** The film language of a script the user pasted: always one of the ten (Hindi typed in Roman letters is Hindi). */
function detectFilmLanguage(text, fallback = 'English') {
  if (!text || typeof text !== 'string') return fallback;
  const own = FILM_LANGUAGES.find((l) => !['Latin', 'Devanagari'].includes(FILM_LANGUAGE_SCRIPTS[l]) && SCRIPT_LETTERS[FILM_LANGUAGE_SCRIPTS[l]].test(text));
  if (own) return own;
  if (SCRIPT_LETTERS.Devanagari.test(text)) return /(?:आहे|नाही|कसा|बघा|कशी|झाला|झाली|खूप|नक्की)/.test(text) ? 'Marathi' : 'Hindi';
  if (/\b(?:kya|hai|nahi|karo|dekho|apna|bhaiya|bhai|yaar|acha|theek|chahiye|pe|wala|wali|dost)\b/i.test(text)) return 'Hindi';
  return fallback || 'English';
}

// Support both CommonJS (the server and the Node.js test runner) and ES Modules (Vite)
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { FILM_LANGUAGES, FILM_LANGUAGE_SCRIPTS, SCRIPT_LETTERS, INDIAN_LETTERS, scriptOf, languageOptions, detectFilmLanguage };
}
