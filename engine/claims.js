// Claims in a script that the shop never made. A script may only say what the brief says: a hallmark, a guarantee, a
// price or a deadline that isn't in it can cost the shop money or break advertising rules. This finds the wording that
// needs proof and isn't in the shop's own words. It is a word check: it can't judge every sentence, so people still read.
const DEADLINE = /\b(today only|last (day|chance|few)|only \d+ left|limited stock)\b|\b(ends|till|until|by|before) (tonight|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/gi;
// any date or last day in the brief backs the ways a script can say it
const HAS_DATE = /\b(last (day|date)|till|until|ends?|by the|before|today|tomorrow|weekend|this (week|month)|\d{1,2}(st|nd|rd|th)|(mon|tues|wednes|thurs|fri|satur|sun)day)\b/i;
const PROOF_WORDS = [
  /\bBIS\b|\bhall-?mark\w*|\b916\b|हॉलमार्क/gi,
  /\bpure\b(?!\s+(joy|love|magic|happiness|bliss|comfort|fun|delight|chaos|relief))|\bpurity\b|शुद्ध/gi,
  /\bcertifi(ed|cate|cates|cation)\b|सर्टिफाइड|प्रमाणित/gi,
  /\bguarante\w+|\bwarrant(y|ies)\b|गारंटी|वारंटी/gi,
  /\bFSSAI\b|\bdermatolog\w+|\bclinically\b|\bdoctor[- ](recommended|approved)\b|\bchemical[- ]free\b|\borganic\b/gi,
  /\baward[- ]winning\b|\bno\.?\s*1\b|\bnumber one\b|\btrusted by\b|\bcheapest\b|\blowest price\w*|नंबर\s*(1|वन)|सबसे सस्त\S*/gi,
  /\bsame[- ]day\b|\bfree (home )?(delivery|shipping|consultation|trial|gift|alteration\w*)\b|\bcash ?back\b|\bno[- ]cost emi\b|\bzero[- ]cost emi\b/gi,
  DEADLINE,
];
// Figures: a price, a percentage, a count of years or customers. The number itself has to be in the brief.
const FIGURES = /(?:₹|\brs\.?\s?|\binr\s?)\s?\d[\d,]*|\d+(?:\.\d+)?\s?%|\b\d[\d,]*\+?\s?(?:years|customers|families|stores|branches|reviews)\b/gi;
const digits = (s) => String(s).replace(/[^\d.]/g, "").replace(/^\.+|\.+$/g, "");

/** The claims in `text` that `source` (the shop's own words) doesn't back, each once, as written. */
function unsupportedClaims(text, source) {
  const t = String(text || "");
  const s = String(source || "");
  const found = new Map();
  for (const re of PROOF_WORDS) {
    if (s.match(re) || (re === DEADLINE && HAS_DATE.test(s))) continue;
    for (const m of t.match(re) || []) found.set(m.trim().toLowerCase(), m.trim());
  }
  const known = new Set((s.match(/\d[\d,.]*/g) || []).map(digits));
  for (const m of t.match(FIGURES) || []) if (!known.has(digits(m))) found.set(m.trim().toLowerCase(), m.trim());
  return [...found.values()];
}

module.exports = { unsupportedClaims };
