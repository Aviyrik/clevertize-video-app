// The film languages both studios offer (Brief Spine B-M5). Only the dialogue and voiceover are written in the
// chosen language, each in its own script: Devanagari for Hindi and Marathi, Gurmukhi for Punjabi, the rest in their
// own. The engine's copy of this list and the script names are in engine/languages.js.
export const FILM_LANGUAGES = ['English', 'Hindi', 'Marathi', 'Bengali', 'Gujarati', 'Punjabi', 'Tamil', 'Telugu', 'Kannada', 'Malayalam'];

/** The options for a language picker: the list, plus a film's own older choice (e.g. Hinglish) so it still shows. */
export function languageOptions(current) {
  return !current || FILM_LANGUAGES.includes(current) ? FILM_LANGUAGES : [current, ...FILM_LANGUAGES];
}
