/**
 * engine/models.js — which Claude model each stage uses. The only place a model is named.
 *
 * To change one without touching code, set it in the environment and restart (read on every call, first one set wins):
 *   ANTHROPIC_MODEL_<STAGE>   one stage: ANTHROPIC_MODEL_UNDERSTANDING, ANTHROPIC_MODEL_CREATIVE_ANGLES
 *   ANTHROPIC_MODEL_CHEAP     every "cheap" stage. Set it to the strong model to undo the routing.
 *   ANTHROPIC_MODEL           every "strong" stage
 * The usage log prints the model on every call and splits each run's total by stage and model (engine/usageLog.js).
 *
 * Prices per million tokens, input / output (platform.claude.com/docs, pricing page, 23 Dec 2026):
 *   claude-sonnet-4-6  $3.00 / $15.00
 *   claude-haiku-5-5   $0.10 / $0.50 for a prompt up to 100,000 tokens, $0.50 / $2.50 above that
 */
const TIERS = {
  strong: { env: 'ANTHROPIC_MODEL', model: 'claude-sonnet-4-6' },
  cheap: { env: 'ANTHROPIC_MODEL_CHEAP', model: 'claude-haiku-5-5' },
};

const STAGES = {
  // reading and sorting what is already there
  understanding: 'cheap',
  guardrails: 'cheap',
  website_scan: 'cheap',
  festival_calendar: 'cheap',
  // brief.json: every later stage is built on it
  brief: 'strong',
  research: 'strong',
  // ideas, openings and the story
  'creative.insight': 'strong',
  'creative.idea_expansion': 'strong',
  'creative.framing': 'strong',
  'creative.angles': 'strong',
  'creative.concept': 'strong',
  // scripts, and the words in the film's language
  'script.write': 'strong',
  'script.repair': 'strong',
  'script.rewrite_scene': 'strong',
  'script.import': 'strong',
  'script.import_repair': 'strong',
  'simple.packages': 'strong',
  'language.fix': 'strong',
  // older routes, and the functions kept for them
  'session.direction': 'strong',
  'session.plot': 'strong',
  'session.story': 'strong',
  'session.script': 'strong',
  'pipeline.script': 'strong',
  'legacy.research': 'strong',
  'legacy.directions': 'strong',
  'legacy.hooks': 'strong',
  'legacy.plots': 'strong',
  'legacy.story': 'strong',
  'legacy.script': 'strong',
  'legacy.rewrite_scene': 'strong',
  'legacy.import_script': 'strong',
};

const fromEnv = (name) => (process.env[name] || '').trim();
const envName = (stage) => `ANTHROPIC_MODEL_${String(stage).toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`;

/** The model for a stage; one that isn't listed gets the strong one. */
function modelFor(stage) {
  const tier = TIERS[STAGES[stage]] || TIERS.strong;
  return (stage && fromEnv(envName(stage))) || fromEnv(tier.env) || tier.model;
}

// These think before they answer unless told not to, and the thinking is paid for and counts against max_tokens: a
// 1,000-token answer could be cut off before its first word. Models up to 4.8 don't think unless asked, and the others
// after them (Sonnet 5.5, Opus 5.5 and later) refuse to have it turned off, so nothing is sent for either.
const THINKS_UNLESS_TOLD = /^claude-(?:haiku-5-5|sonnet-5|opus-5)(?:-\d{8})?$/;
const thinkingOff = (model) => (THINKS_UNLESS_TOLD.test(model) ? { type: 'disabled' } : null);

// Budgets were set on Claude 4.6. Models after it count about 30% more tokens for the same text, so the same answer needs
// a higher limit to fit (with a little to spare: only the tokens written are paid for).
const COUNTS_AS_4_6 = /^claude-(?:3|haiku-4|sonnet-4|opus-4-(?![78](?:\D|$)))/;
const tokenLimit = (model, maxTokens) => (COUNTS_AS_4_6.test(model) ? maxTokens : Math.ceil(maxTokens * 1.4));

/** One line for the server's start-up log: which model does what, and the stages set on their own. */
function describe() {
  const models = {};
  for (const stage of Object.keys(STAGES)) (models[modelFor(stage)] = models[modelFor(stage)] || []).push(stage);
  const main = modelFor();
  return [`${main} for everything else`, ...Object.entries(models).filter(([m]) => m !== main).map(([m, s]) => `${m} for ${s.join(', ')}`)].reverse().join('; ');
}

module.exports = { STAGES, TIERS, modelFor, envName, thinkingOff, tokenLimit, describe };
