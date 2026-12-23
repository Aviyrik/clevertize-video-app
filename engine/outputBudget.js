/**
 * engine/outputBudget.js — how long an answer may be (max_tokens), by the film's script.
 *
 * Indian scripts cost several times more tokens per character than Latin: three bytes a letter, so up to three tokens
 * a letter, against about a quarter of one in English. A budget that fits an answer in English cuts the same one off
 * mid-JSON in Punjabi, and nothing of it can be read.
 *
 * Only the words the audience hears or reads are in the language (S-M2), so twice the room is enough: ten angles as
 * long as the longest saved ones are about 5,500 tokens of English plus, at worst, 6,000 for their hook lines and
 * supers, inside the 14,000 the angles stage gets. The limit isn't a cost: only the tokens written are paid for. It
 * can't grow much further either, because a reply that long would run into the request timeout (engine/claude.js).
 */
const NON_LATIN_MULTIPLIER = 2;

/** base: the budget that fits the answer in English. script: the film's, as in brief.json's language.script. */
function outputBudget(base, script) {
  return !script || script === 'Latin' ? base : base * NON_LATIN_MULTIPLIER;
}

module.exports = { outputBudget, NON_LATIN_MULTIPLIER };
