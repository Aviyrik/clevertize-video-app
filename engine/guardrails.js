/**
 * engine/guardrails.js
 * Creative Guardrails (Do's & Don'ts): Core Data Model, Source-of-Truth Retrieval,
 * Prompt Formatting, and Reusable Output Validation.
 *
 * Original user instructions live in `project.creativeGuardrails` and are strictly
 * separated from AI-generated interpretations stored in `aiUnderstanding`.
 */

const crypto = require('crypto');

const EMPTY_GUARDRAILS = {
  dos: [],
  donts: [],
  version: 0,
  updatedAt: null,
};

function createGuardrailId(type = 'do') {
  const prefix = type === 'dont' ? 'gr_dont' : 'gr_do';
  return `${prefix}_${crypto.randomBytes(5).toString('hex')}`;
}

function normalizePriority(priority) {
  if (typeof priority === 'string' && priority.trim().toLowerCase() === 'preference') {
    return 'preference';
  }
  return 'critical';
}

function normalizeGuardrailList(items, type = 'do') {
  if (!Array.isArray(items)) return [];
  const seenIds = new Set();
  const seenTexts = new Set();
  const out = [];

  for (const raw of items) {
    let id = '';
    let text = '';
    let priority = 'critical';

    if (typeof raw === 'string') {
      text = raw.trim();
    } else if (raw && typeof raw === 'object') {
      text = String(raw.text || raw.instruction || raw.rule || raw.label || '').trim();
      id = typeof raw.id === 'string' ? raw.id.trim() : '';
      priority = normalizePriority(raw.priority);
    }

    if (!text) continue;
    const textKey = `${text.toLowerCase()}::${priority}`;
    if (seenTexts.has(textKey)) continue;
    seenTexts.add(textKey);

    if (!id || seenIds.has(id)) {
      id = createGuardrailId(type);
    }
    seenIds.add(id);

    out.push({ id, text, priority });
  }

  return out;
}

function guardrailsSignature(g) {
  const dos = (g?.dos || []).map((i) => `${i.id || ''}:${i.priority || 'critical'}:${String(i.text || '').trim()}`);
  const donts = (g?.donts || []).map((i) => `${i.id || ''}:${i.priority || 'critical'}:${String(i.text || '').trim()}`);
  return JSON.stringify({ dos, donts });
}

function guardrailsContentSignature(g) {
  const dos = (g?.dos || []).map((i) => `${i.priority || 'critical'}:${String(i.text || '').trim()}`);
  const donts = (g?.donts || []).map((i) => `${i.priority || 'critical'}:${String(i.text || '').trim()}`);
  return JSON.stringify({ dos, donts });
}

function hashGuardrails(guardrails) {
  const normalized = normalizeCreativeGuardrails(guardrails);
  return crypto.createHash('sha256').update(guardrailsContentSignature(normalized)).digest('hex').slice(0, 16);
}

/**
 * Normalize a creativeGuardrails payload while maintaining stable IDs and versioning.
 * When `existing` is supplied and contents differ, version is automatically incremented.
 */
function normalizeCreativeGuardrails(raw, existing = null) {
  if (!raw || typeof raw !== 'object') {
    if (existing && typeof existing === 'object') {
      return {
        dos: normalizeGuardrailList(existing.dos, 'do'),
        donts: normalizeGuardrailList(existing.donts, 'dont'),
        version: Number(existing.version) || 0,
        updatedAt: existing.updatedAt || null,
      };
    }
    return { dos: [], donts: [], version: 0, updatedAt: null };
  }

  const dos = normalizeGuardrailList(raw.dos, 'do');
  const donts = normalizeGuardrailList(raw.donts, 'dont');
  const candidate = { dos, donts };
  const hasItems = dos.length > 0 || donts.length > 0;

  if (existing && typeof existing === 'object') {
    const normExisting = {
      dos: normalizeGuardrailList(existing.dos, 'do'),
      donts: normalizeGuardrailList(existing.donts, 'dont'),
      version: Number(existing.version) || 0,
      updatedAt: existing.updatedAt || null,
    };

    const changed = guardrailsContentSignature(candidate) !== guardrailsContentSignature(normExisting);
    if (changed) {
      const nextVersion = Math.max(normExisting.version + 1, Number(raw.version) || 0);
      return {
        dos,
        donts,
        version: nextVersion,
        updatedAt: new Date().toISOString(),
      };
    }

    return {
      dos,
      donts,
      version: Math.max(normExisting.version, Number(raw.version) || 0),
      updatedAt: normExisting.updatedAt || raw.updatedAt || null,
    };
  }

  const version = Number(raw.version) > 0 ? Number(raw.version) : (hasItems ? 1 : 0);
  const updatedAt = raw.updatedAt || (hasItems ? new Date().toISOString() : null);
  return { dos, donts, version, updatedAt };
}

function hasActiveGuardrails(guardrails) {
  if (!guardrails || typeof guardrails !== 'object') return false;
  return (Array.isArray(guardrails.dos) && guardrails.dos.length > 0) ||
         (Array.isArray(guardrails.donts) && guardrails.donts.length > 0);
}

/**
 * Safely merge modern structured creativeGuardrails with legacy constraints/avoid string arrays.
 */
function mergeGuardrailsWithLegacy(guardrails, constraints = [], avoid = []) {
  const base = normalizeCreativeGuardrails(guardrails);
  const dos = [...base.dos];
  const donts = [...base.donts];
  const existingDoTexts = new Set(dos.map((d) => d.text.toLowerCase()));
  const existingDontTexts = new Set(donts.map((d) => d.text.toLowerCase()));

  for (const c of Array.isArray(constraints) ? constraints : []) {
    const clean = String(c || '').trim();
    if (clean && !existingDoTexts.has(clean.toLowerCase())) {
      dos.push({ id: createGuardrailId('do'), text: clean, priority: 'critical' });
      existingDoTexts.add(clean.toLowerCase());
    }
  }

  for (const a of Array.isArray(avoid) ? avoid : []) {
    const clean = String(a || '').trim();
    if (clean && !existingDontTexts.has(clean.toLowerCase())) {
      donts.push({ id: createGuardrailId('dont'), text: clean, priority: 'critical' });
      existingDontTexts.add(clean.toLowerCase());
    }
  }

  return {
    dos,
    donts,
    version: base.version || ((dos.length || donts.length) ? 1 : 0),
    updatedAt: base.updatedAt || ((dos.length || donts.length) ? new Date().toISOString() : null),
  };
}

/**
 * Reliable Backend Source of Truth for retrieving a project's Creative Guardrails.
 * Verifies authenticated ownership before returning project-level guardrails.
 */
async function resolveProjectGuardrails({
  db,
  projectId,
  userId,
  fallbackGuardrails = null,
  constraints = [],
  avoid = [],
  requireOwnedProject = false,
} = {}) {
  let project = null;
  let sourceGuardrails = null;

  if (projectId && db) {
    if (!userId) {
      throw Object.assign(new Error('Authentication required for project guardrails.'), { status: 401 });
    }
    project = await db.getProjectById(projectId, userId);
    if (!project) {
      if (requireOwnedProject) {
        throw Object.assign(new Error('Project not found or not owned by authenticated user.'), { status: 403 });
      }
      if (typeof db.projectExists === 'function' && await db.projectExists(projectId)) {
        throw Object.assign(new Error('Project not found or not owned by authenticated user.'), { status: 403 });
      }
    } else {
      sourceGuardrails = project.creativeGuardrails || (project.creativeDNA && project.creativeDNA.creativeGuardrails) || null;
    }
  }

  const effective = sourceGuardrails && hasActiveGuardrails(sourceGuardrails)
    ? normalizeCreativeGuardrails(sourceGuardrails)
    : (fallbackGuardrails ? normalizeCreativeGuardrails(fallbackGuardrails) : normalizeCreativeGuardrails(sourceGuardrails));

  const merged = mergeGuardrailsWithLegacy(effective, constraints, avoid);
  return { guardrails: merged, project };
}

/**
 * Formats Creative Guardrails for LLM prompts cleanly without duplicating rules.
 */
function formatGuardrailsPromptBlock(guardrails, interpreted = null) {
  const norm = normalizeCreativeGuardrails(guardrails);
  if (!hasActiveGuardrails(norm) && !interpreted) return '';

  const lines = ['CREATIVE GUARDRAILS (USER-DEFINED MANDATES & RESTRICTIONS):'];

  if (norm.dos.length > 0) {
    lines.push('MUST FOLLOW (DOs):');
    norm.dos.forEach((d) => {
      const tag = d.priority === 'preference' ? '[PREFERENCE]' : '[CRITICAL MANDATORY]';
      lines.push(`- ${tag} ${d.text}`);
    });
  }

  if (norm.donts.length > 0) {
    lines.push('MUST AVOID (DON\'Ts):');
    norm.donts.forEach((d) => {
      const tag = d.priority === 'preference' ? '[PREFERENCE AVOID]' : '[CRITICAL PROHIBITION]';
      lines.push(`- ${tag} ${d.text}`);
    });
  }

  if (interpreted && Array.isArray(interpreted.conflicts) && interpreted.conflicts.length > 0) {
    lines.push('INTERPRETED CONFLICTS / NOTES:');
    interpreted.conflicts.forEach((c) => {
      lines.push(`- [CONFLICT: ${c.description}] ${c.resolution_hint || ''}`);
    });
  }

  return lines.join('\n');
}

const VISUAL_KEYWORD_RE = /\b(visual|visuals|scene|scenes|background|backdrop|color|colour|red|blue|green|yellow|black|white|purple|orange|outfit|clothes|clothing|wardrobe|camera|shot|frame|framing|close-up|closeup|logo|lighting|bright|dark|indoor|outdoor|smiling|hands?|table|counter|packaging|bottle|box|show\s+the|display)\b/i;

function isVisualGuardrail(text = '') {
  return VISUAL_KEYWORD_RE.test(String(text || ''));
}

const DIRECTIVE_PREFIX_RE = /^(?:strictly\s+)?(?:do\s+not|don['’]?t|never|avoid|must\s+not|should\s+not|prohibit|no|without)\s+(?:ever\s+)?(?:mention(?:ing)?|use|using|say(?:ing)?|include|including|show(?:ing)?|display(?:ing)?|feature|featuring|reference|referencing|talk(?:ing)?\s+about|make|making|claim(?:ing)?|put(?:ting)?|add(?:ing)?|have|having)?\s*/i;

// Quoted words in a Do or Don't are exact. An apostrophe ("Don't", "brand's") is not a quotation mark.
const QUOTED_RE = /["“`]([^"”`]{2,80})["”`]|(?<![\p{L}\p{N}])['‘]([^'’‘]{2,80})['’](?![\p{L}\p{N}])/gu;
const quotedIn = (raw) => [...raw.matchAll(QUOTED_RE)].map((m) => (m[1] || m[2]).trim()).filter(Boolean);

const GENERIC_FILLER_TOKENS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'your', 'our', 'about', 'into',
  'like', 'such', 'any', 'all', 'must', 'should', 'always', 'mention', 'include',
  'feature', 'highlight', 'emphasize', 'ensure', 'keep', 'make', 'state', 'show',
  'clearly', 'explicitly', 'tone', 'style', 'message', 'talking', 'point', 'points',
  'brand', 'brands', 'product', 'products', 'service', 'services', 'offer', 'video',
  'film', 'scene', 'scenes', 'avoid', 'never', 'competitor', 'words', 'word', 'phrase',
  'phrases', 'claims', 'claim', 'visual', 'visuals', 'styles', 'restricted', 'topics',
  'unwanted', 'exaggerated', 'unverified', 'mandatory', 'required', 'approved',
  // Meta style/format/language/dialogue descriptors (enforced via prompt guidance, not literal text quotes)
  'dialogue', 'dialogues', 'voiceover', 'script', 'pacing', 'energy', 'vibe', 'mood',
  'natural', 'conversational', 'relatable', 'authentic', 'warm', 'friendly', 'upbeat',
  'vibrant', 'festive', 'crisp', 'short', 'punchy', 'simple', 'clear', 'clean', 'modern',
  'emotional', 'heartfelt', 'humorous', 'funny', 'witty', 'confident', 'respectful',
  'polite', 'casual', 'formal', 'energetic', 'positive', 'lighthearted',
  'hindi', 'english', 'hinglish', 'marathi', 'tamil', 'telugu', 'kannada', 'gujarati',
  'bengali', 'malayalam', 'punjabi',
]);

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ---------- Don'ts: which words a rule bans ----------
// A Don't is checked by looking for its words in the script, so only words the rule actually names can be banned: a
// brand, a quoted phrase, an amount, a plain item ("alcohol", "smoking or drugs"). A rule that describes something
// ("Don't show any other brand's name", "Don't show a messy kitchen") names no such word. Its everyday words ("other",
// "name", "kitchen") turn up in every good script, so it is left to the writer, who gets every rule in full.

// Words that say which one or what kind of thing, on top of GENERIC_FILLER_TOKENS; no rule bans them by themselves
const NOT_A_NAME = new Set([
  'other', 'others', 'another', 'else', 'rival', 'rivals', 'competing', 'competitors', 'name', 'names', 'named', 'logo',
  'logos', 'branding', 'company', 'companies', 'shop', 'shops', 'store', 'stores', 'language', 'languages', 'people',
  'person', 'persons', 'character', 'characters', 'thing', 'things', 'anything', 'something', 'stuff', 'term', 'terms',
  'a', 'an', 'of', 'or', 'in', 'on', 'to', 'us', 'it', 'its', 'their', 'his', 'her',
]);
const wordsOf = (s) => String(s || '').split(/\s+/).map((w) => w.replace(/^[^\p{L}\p{N}#₹$€£]+|[^\p{L}\p{N}\p{M}%]+$/gu, '')).filter(Boolean);
const isEveryday = (w) => {
  const low = w.toLowerCase().replace(/['’]s$/, '');
  return GENERIC_FILLER_TOKENS.has(low) || NOT_A_NAME.has(low);
};
const namesNothing = (s) => wordsOf(s).every(isEveryday);
const isNameLike = (s) => wordsOf(s).every((w) => /^\p{Lu}/u.test(w));

const RULE_VERBS = "mention|use|say|show|include|display|feature|reference|claim|promise|promote|talk\\s+about";
// "No alcohol. No smoking", "Don't mention Tanishq or show party scenes" → one rule each
const RULE_SPLIT_RE = new RegExp(`[;\\n]+|\\.\\s+(?=\\p{Lu})|\\s*(?:,|\\bor\\b|\\band\\b)+\\s*(?=(?:don['’]?t|do\\s+not|never|no|avoid|${RULE_VERBS})\\s)`, 'iu');
const LEADING_VERB_RE = new RegExp(`^(?:${RULE_VERBS})\\s+`, 'i');
const COMPARE_RE = /^compar(?:e|ing)\s+(?:(?:us|it|ourselves|this|our\s+\S+)\s+)?(?:with|to|against)\s+/i;
// "at all", "in the ad", "because they copy us" don't change what is banned
const TRAILING_RE = /\s*(?:\b(?:in\s+(?:the|this|my|our|any)\s+(?:video|ad|film|script|dialogue|scenes?)|during\s+the\s+(?:video|ad|film)|at\s+all|anywhere|ever|please)\b|\bbecause\b.*)\s*[.!]*$/i;
// "words like cheap", "brands such as Tanishq" name what follows; "look like a hospital" doesn't
const EXAMPLES_RE = /^(?:\S+\s+){0,3}?\S*(?<!\b(?:look|looks|looking|sound|sounds|feel|feels|act|seem|seems|smell|behave|is|be|something|anything))\s+(?:like|such\s+as|including|called|named)\s+(?=\S)/i;
const WORD_INTRO_RE = /^(?:words?|phrases?|terms?)\s+(?=\S)/i;
const NAME_INTRO_RE = /^(?:competitors?|rivals?|brands?|company|shop|store)\s+(?=\p{Lu})/u;
const NAME_THEN_KIND_RE = /^(\p{Lu}[^\s]*(?:\s+\p{Lu}[^\s]*)*)\s+(?:brand|company|store|shop|outlet|app)$/u;
const ARTICLE_RE = /^(?:any|the|a|an|our|your|such)\s+/i;
// "above 20%", "unless it's ₹299": the amount is a limit or an exception, not the thing that is banned
const LIMIT_RE = /\b(?:above|below|over|under|more|less|than|unless|except|only|until|before|after|between|within|without|if)\b/i;
const AMOUNT_RE = /[₹$€£]\s?\d(?:[\d,.]*\d)?|\d+(?:\.\d+)?\s?%|#\d+/g;

const stripArticles = (s) => { let t = s; while (ARTICLE_RE.test(t)) t = t.replace(ARTICLE_RE, ''); return t; };

/** The things one rule names, each as it would be said ("Tanishq", "artificial syrups"); [] for a description. */
function namedInRule(rule) {
  let text = rule.replace(DIRECTIVE_PREFIX_RE, '').replace(LEADING_VERB_RE, '').replace(COMPARE_RE, '').trim();
  while (TRAILING_RE.test(text)) text = text.replace(TRAILING_RE, '').trim();
  text = stripArticles(text).replace(EXAMPLES_RE, '');
  text = stripArticles(text).replace(WORD_INTRO_RE, '').replace(NAME_INTRO_RE, '');

  const parts = text.split(/\s*(?:,|\/|\bor\b|\band\b)\s*/i)
    .map((p) => stripArticles(p.trim()).replace(NAME_INTRO_RE, '').replace(NAME_THEN_KIND_RE, '$1'))
    .map((p) => p.replace(/^[^\p{L}\p{N}#₹$€£]+|[^\p{L}\p{N}\p{M}%]+$/gu, ''))
    // "other shops", "rival stores" say which ones, not a word to look for
    .filter((p) => p.length >= 2 && !namesNothing(p) && !/^(?:other|another|rival|competing|competitors?['’]?s?)\s/i.test(p));
  // "dark and gloomy lighting", "red or green backgrounds": the lone word only describes, so it isn't banned by itself
  const describes = parts.some((p) => wordsOf(p).length > 1 && !isNameLike(p));
  return parts.filter((p) => !describes || wordsOf(p).length > 1);
}

/**
 * Extracts prohibited phrases and terms from a "Don't" instruction string.
 */
function extractProhibitedTargets(dontText = '', spineRule = null) {
  const raw = String(dontText || '').trim();
  if (!raw) return { phrases: [], terms: [] };

  // 1. Quoted words are exactly what the user bans
  const phrases = quotedIn(raw);
  const terms = new Set();

  // 2. Spine-supplied forbidden terms if available
  if (spineRule && Array.isArray(spineRule.forbidden_terms)) {
    for (const ft of spineRule.forbidden_terms) {
      const cleanFt = String(ft || '').trim();
      if (cleanFt && !namesNothing(cleanFt)) {
        phrases.push(cleanFt);
        terms.add(cleanFt.toLowerCase());
      }
    }
  }

  // 3. What each rule in the text names
  for (const rule of raw.split(RULE_SPLIT_RE).map((r) => r.trim()).filter(Boolean)) {
    for (const named of namedInRule(rule)) {
      phrases.push(named);
      if (wordsOf(named).length === 1) terms.add(named.toLowerCase());
    }
    if (!LIMIT_RE.test(rule)) for (const m of rule.matchAll(AMOUNT_RE)) phrases.push(m[0]);

    // Claims a rule bans in any wording
    const bare = rule.replace(DIRECTIVE_PREFIX_RE, '').trim();
    if (/^competitors?\b[\s.!]*(?:at\s+all|in\s+the\s+\w+)?[\s.!]*$/i.test(bare)) terms.add('competitor');
    if (/\b(?:is|are|it['’]s|as|for)\s+free[.!]*$/i.test(bare)) terms.add('free');
    if (/^(?:any\s+)?discounts?[.!]*$/i.test(bare)) terms.add('discount');
    if (/#\s*1\b|\bno\.?\s*1\b|\bnumber\s*(?:one|1)\b/i.test(rule)) phrases.push('#1', 'No. 1', 'Number 1', 'Number one');
    if (/100\s*%/.test(bare)) phrases.push('100%');
    if (/\bguarantee/i.test(bare)) terms.add('guaranteed');
    if (/\bcures?\b/i.test(bare)) terms.add('cure');
  }

  return {
    phrases: [...new Set(phrases)].filter((p) => !GENERIC_FILLER_TOKENS.has(p.toLowerCase())),
    terms: [...terms],
  };
}

/** The first banned phrase or term in a text, as the text writes it. Whole words only: "₹500" is not in "₹5000". */
function matchTargetInText(text, phrases = [], terms = []) {
  if (!text || typeof text !== 'string') return null;
  const find = (target, plural) => {
    const body = target.split(/\s+/).map(escapeRegex).join('\\s+');
    const m = text.match(new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${body}${plural}(?![\\p{L}\\p{M}\\p{N}])`, 'iu'));
    return m ? m[0] : null;
  };
  for (const [list, min, plural] of [[phrases, 2, ''], [terms, 3, 's?']]) {
    for (const t of list) {
      const clean = String(t || '').trim();
      const hit = clean.length >= min ? find(clean, plural) : null;
      if (hit) return hit;
    }
  }
  return null;
}

/**
 * Evaluates whether a "Do" requirement is reflected in generated text/prompts.
 */
function checkDoSatisfaction(doItem, combinedText, visualPromptsText = '', spineRule = null) {
  const raw = String(doItem.text || '').trim();
  const isVisual = spineRule?.scope === 'visual' || isVisualGuardrail(raw);

  // Extract concrete literals (quoted strings, percentages, numbers, brand/offer words)
  const quoted = quotedIn(raw);
  const numbers = raw.match(/(?:₹|\$|#)?\d+(?:[.,]\d+)?%?/g) || [];

  const targetCorpus = isVisual && visualPromptsText
    ? `${combinedText}\n${visualPromptsText}`
    : combinedText;
  const targetLower = targetCorpus.toLowerCase();

  // Check spine keywords if supplied
  const keywords = new Set();
  if (spineRule && Array.isArray(spineRule.check_keywords)) {
    spineRule.check_keywords.forEach((k) => {
      if (k && String(k).trim().length >= 2) keywords.add(String(k).trim().toLowerCase());
    });
  }

  // Extract content tokens from user text
  const stripped = raw.replace(/^(?:must\s+|always\s+|please\s+)?(?:mention|include|highlight|emphasize|state|feature|show|add|use|keep|ensure)\s+(?:that\s+|the\s+)?/i, '').trim();
  const tokens = stripped.match(/[#₹$€£]?\d+(?:\.\d+)?%?|[A-Za-z0-9\u0900-\u097F]{3,}/g) || [];
  for (const tok of tokens) {
    const low = tok.toLowerCase();
    if (!GENERIC_FILLER_TOKENS.has(low)) {
      keywords.add(low);
    }
  }

  // Language directive check (e.g. "Keep natural Hindi dialogue")
  if (/\b(?:hindi|marathi)\b/i.test(raw) && !/[\u0900-\u097F]/.test(targetCorpus) && !targetLower.includes('hindi') && !targetLower.includes('marathi')) {
    return { satisfied: false, isVisual, reason: 'Expected Hindi/Marathi Devanagari content in script.' };
  }

  // Must match quoted strings & exact numbers if specified
  for (const q of quoted) {
    if (!targetLower.includes(q.toLowerCase())) {
      return { satisfied: false, isVisual, reason: `Required phrase "${q}" does not appear in output.` };
    }
  }
  for (const n of numbers) {
    if (!targetLower.includes(n.toLowerCase())) {
      return { satisfied: false, isVisual, reason: `Required value "${n}" does not appear in output.` };
    }
  }

  const kwList = [...keywords];
  if (kwList.length === 0) {
    return { satisfied: true, isVisual };
  }

  const hits = kwList.filter((k) => targetLower.includes(k));
  // If short phrase (1-2 keywords), require at least 1 hit; for longer sentences require >= 35% of meaningful keywords (min 1)
  const requiredHits = kwList.length <= 2 ? 1 : Math.max(1, Math.ceil(kwList.length * 0.35));
  if (hits.length >= requiredHits) {
    return { satisfied: true, isVisual, matchedTerms: hits };
  }

  return {
    satisfied: false,
    isVisual,
    reason: `Key requirement elements (${kwList.slice(0, 4).join(', ')}) were not reflected.`,
  };
}

/**
 * Reusable Guardrails Validator across generated stages (Directions, Hooks, Plots, Story, Script, Packages, Video Prompts).
 * Distinguishes automated text/prompt checks from visual human-review requirements.
 */
function validateOutputAgainstGuardrails({
  outputText = '',
  visualPromptText = '',
  stage = 'script',
  guardrails = null,
  interpretedGuardrails = null,
} = {}) {
  const norm = normalizeCreativeGuardrails(guardrails);
  const analysis = interpretedGuardrails || {};
  const hasRules = hasActiveGuardrails(norm);
  const hasAnalysisIssues =
    (Array.isArray(analysis.conflicts) && analysis.conflicts.length > 0) ||
    (Array.isArray(analysis.unsupported_claims) && analysis.unsupported_claims.length > 0);

  if (!hasRules && !hasAnalysisIssues) {
    return {
      stage,
      checkedAt: new Date().toISOString(),
      hasGuardrails: false,
      guardrailsVersion: norm.version || 0,
      overallStatus: 'compliant',
      hasCriticalViolation: false,
      automatedChecks: {
        passed: true,
        scope: 'text_and_prompt_metadata',
        criticalViolations: [],
        warnings: [],
        satisfiedDos: [],
        violatedDonts: [],
        conflicts: [],
        unsupportedClaims: [],
      },
      visualReviewRequired: [],
    };
  }

  const combinedText = String(outputText || '').trim();
  const combinedVisual = String(visualPromptText || '').trim();
  const fullCheckCorpus = combinedVisual ? `${combinedText}\n${combinedVisual}` : combinedText;

  const criticalViolations = [];
  const warnings = [];
  const satisfiedDos = [];
  const violatedDonts = [];
  const visualReviewRequired = [];

  const normDosMap = new Map((analysis.normalized_dos || []).map((x) => [x.id, x]));
  const normDontsMap = new Map((analysis.normalized_donts || []).map((x) => [x.id, x]));

  // 1. Validate Do's
  // During early ideation stages (directions/hooks/plots), missing a specific offer CTA might only become concrete in script stage;
  // therefore during script/simple-packages/render-scenes stages we enforce missing mandatory Dos strictly as critical violations if priority === 'critical',
  // while ideation stages flag them as warnings unless an explicit contradiction occurs.
  const strictMandatoryStage = ['script', 'rewrite', 'simple_packages', 'storyboard', 'video_prompt'].includes(stage);

  for (const doItem of norm.dos) {
    const spineRule = normDosMap.get(doItem.id) || null;
    const isVisual = spineRule?.scope === 'visual' || isVisualGuardrail(doItem.text);
    const check = checkDoSatisfaction(doItem, combinedText, combinedVisual, spineRule);

    if (isVisual) {
      visualReviewRequired.push({
        id: doItem.id,
        type: 'do',
        text: doItem.text,
        priority: doItem.priority,
        injectedIntoPrompt: Boolean(combinedVisual || combinedText),
        reason: 'Visual elements cannot be verified by text-only validation alone. Constraint was injected into generation prompts; verify visually after rendering.',
      });
    }

    if (check.satisfied) {
      satisfiedDos.push({ id: doItem.id, text: doItem.text, priority: doItem.priority });
    } else if (doItem.priority === 'critical' && strictMandatoryStage && !isVisual) {
      criticalViolations.push({
        id: doItem.id,
        type: 'missing_mandatory_do',
        ruleText: doItem.text,
        priority: 'critical',
        explanation: `Mandatory instruction "${doItem.text}" is missing or insufficiently reflected (${check.reason}).`,
      });
    } else if (doItem.priority === 'critical' && strictMandatoryStage && isVisual && combinedText.length > 0 && check.reason) {
      // Visual critical rule: check text/visual description; if absent from scene visual description warn clearly, and require human review
      warnings.push({
        id: doItem.id,
        type: 'visual_do_needs_review',
        ruleText: doItem.text,
        priority: doItem.priority,
        explanation: `Visual instruction "${doItem.text}" could not be confirmed in scene text (${check.reason}). Review generated scenes or video visuals.`,
      });
    } else {
      warnings.push({
        id: doItem.id,
        type: 'unconfirmed_preference_or_early_stage',
        ruleText: doItem.text,
        priority: doItem.priority,
        explanation: `Instruction "${doItem.text}" was not explicitly detected at stage "${stage}".`,
      });
    }
  }

  // 2. Validate Don'ts (Prohibited Content Checks)
  for (const dontItem of norm.donts) {
    const spineRule = normDontsMap.get(dontItem.id) || null;
    const isVisual = spineRule?.scope === 'visual' || isVisualGuardrail(dontItem.text);
    const { phrases, terms } = extractProhibitedTargets(dontItem.text, spineRule);

    if (isVisual) {
      visualReviewRequired.push({
        id: dontItem.id,
        type: 'dont',
        text: dontItem.text,
        priority: dontItem.priority,
        injectedIntoPrompt: Boolean(combinedVisual || combinedText),
        reason: 'Prohibited visual elements cannot be guaranteed absent by text-only validation alone. Negative constraint was passed into generation; verify rendered video frames manually.',
      });
    }

    // Check only the actual output text (avoid scanning the guardrail block if caller keeps them separate)
    const matched = matchTargetInText(fullCheckCorpus, phrases, terms);
    if (matched) {
      const violation = {
        id: dontItem.id,
        type: 'prohibited_content_detected',
        ruleText: dontItem.text,
        matchedFragment: matched,
        priority: dontItem.priority,
        explanation: `Output contains "${matched}", which violates your Must Avoid rule: "${dontItem.text}".`,
      };
      violatedDonts.push(violation);

      if (dontItem.priority === 'critical') {
        criticalViolations.push(violation);
      } else {
        warnings.push(violation);
      }
    }
  }

  const conflicts = Array.isArray(analysis.conflicts) ? analysis.conflicts : [];
  const unsupportedClaims = Array.isArray(analysis.unsupported_claims) ? analysis.unsupported_claims : [];

  for (const c of conflicts) {
    if (c.severity === 'critical') {
      criticalViolations.push({
        id: c.id || 'conflict',
        type: 'conflicting_guardrails',
        ruleText: c.description,
        priority: 'critical',
        explanation: `${c.description}${c.resolution_hint ? ` Suggestion: ${c.resolution_hint}` : ''}`,
      });
    } else {
      warnings.push({
        id: c.id || 'conflict',
        type: 'conflicting_guardrails',
        ruleText: c.description,
        priority: 'preference',
        explanation: `${c.description}${c.resolution_hint ? ` Suggestion: ${c.resolution_hint}` : ''}`,
      });
    }
  }

  for (const u of unsupportedClaims) {
    warnings.push({
      id: u.id || 'unsupported_claim',
      type: 'unsupported_claim',
      ruleText: u.text || u.claim,
      priority: 'preference',
      explanation: u.reason || `Claim "${u.text || u.claim}" is not verified in the submitted brief and requires confirmation.`,
    });
  }

  const hasCriticalViolation = criticalViolations.length > 0;
  const overallStatus = hasCriticalViolation
    ? 'violation'
    : (warnings.length > 0 || conflicts.length > 0 || unsupportedClaims.length > 0)
    ? 'compliant_with_warnings'
    : 'compliant';

  return {
    stage,
    checkedAt: new Date().toISOString(),
    hasGuardrails: hasRules,
    guardrailsVersion: norm.version || 0,
    overallStatus,
    hasCriticalViolation,
    automatedChecks: {
      passed: !hasCriticalViolation,
      scope: 'text_and_prompt_metadata',
      criticalViolations,
      warnings,
      satisfiedDos,
      violatedDonts,
      conflicts,
      unsupportedClaims,
    },
    visualReviewRequired,
  };
}

module.exports = {
  EMPTY_GUARDRAILS,
  createGuardrailId,
  normalizePriority,
  normalizeGuardrailList,
  normalizeCreativeGuardrails,
  guardrailsSignature,
  guardrailsContentSignature,
  hashGuardrails,
  hasActiveGuardrails,
  mergeGuardrailsWithLegacy,
  resolveProjectGuardrails,
  formatGuardrailsPromptBlock,
  isVisualGuardrail,
  extractProhibitedTargets,
  validateOutputAgainstGuardrails,
};
