/**
 * What a CleverCut user may read in an error. Shared by the browser (every place that shows an error) and the
 * server (engine/publicErrors.js, which also logs the real cause in full).
 *
 * Users never see:
 *   - the names of the services behind CleverCut (the script writer, the video renderer, email, storage, database);
 *   - billing or account instructions for those services ("credit balance", "Plans & Billing", "quota", "upgrade");
 *   - internal wording or identifiers ("Spine", "in production", "Downstream generation aborted", flow and run ids,
 *     env variable names, HTTP codes, JSON, stack traces, JavaScript or network exception text).
 * Text like that is replaced whole, never patched: it is technical, and a partial edit still reads as a leak.
 */

// Built from pieces so the service names do not appear verbatim in the shipped bundle
const piece = (...parts) => parts.join('');
const VENDORS = [
  piece('mag', 'nific'), piece('free', 'pik'), piece('anth', 'ropic'), piece('cla', 'ude'), piece('open', 'ai'),
  piece('gem', 'ini'), piece('cloud', 'flare'), piece('post', 'gres'), piece('supa', 'base'), piece('res', 'end\\.(?:dev|com)'),
  piece('res', 'end api'),
];
const PROVIDER_PATTERN = new RegExp(`\\b(?:${VENDORS.join('|')})`, 'i');

// The service ran out of credits, hit a quota or a rate limit, or is overloaded: say "temporarily unavailable"
const OUTAGE_PATTERN = new RegExp(
  [
    'credit balance', '\\bcredits?\\b', 'billing', 'purchase', '\\bupgrade\\b', '\\bquota\\b', 'rate[ _-]?limit',
    'too many requests', 'insufficient (?:funds|balance|credit)', 'payment required', 'usage limits?', 'spend(?:ing)? limit',
    'overloaded', '\\b(?:402|429|529)\\b',
  ].join('|'),
  'i'
);

// CleverCut's own credits, in the one sentence engine/credits.js writes: about the user's balance, not a provider's
const OWN_CREDITS_MESSAGE = /^This video needs \d+ CleverCut credits? and you have -?\d+\. Your script is saved\. Have an invite code\? Add it on the Credits page\.$/;

// Internal wording, identifiers and technical exception text
const INTERNAL_PATTERN = new RegExp(
  [
    '\\bspines?\\b', '\\bin production\\b', 'downstream', '\\bmock\\b', 'labelled fallback',
    '\\bHTTP\\s?\\d{3}\\b', 'status code \\d{3}', '\\{\\s*"', '"\\s*:\\s*["{\\[\\dtfn]', // HTTP codes, JSON
    '\\b[A-Z][A-Z0-9]+(?:_[A-Z0-9]+)+\\b', '\\.env\\b', 'process\\.env', 'x-api-key', 'api[ _-]?key', // env names
    '\\b(?:Type|Reference|Syntax|Range)Error\\b', 'Cannot read propert', 'is not a function', 'is not defined',
    'Unexpected token', 'not valid JSON', 'Unexpected end of JSON', 'JSON\\.parse', 'pre-?flight',
    '\\bE(?:CONN\\w+|TIMEDOUT|NOTFOUND|AI_AGAIN|PIPE|HOSTUNREACH)\\b', 'socket hang up', 'fetch failed',
    'The operation was aborted', 'AbortError',
    'relation "', 'duplicate key', 'violates', 'syntax error at', '\\bat \\S+ \\(\\S+:\\d+:\\d+\\)', 'node:internal',
    '\\b(?:usr|proj|run|biz|dl)_[A-Za-z0-9]{6,}', '\\bflow [A-Za-z0-9_-]{8,}', '\\bworkflow run\\b', 'no run id',
    '\\bnull\\b', '\\bundefined\\b', '\\[object Object\\]', '<html', '<!doctype',
  ].join('|'),
  'i'
);

// The browser couldn't reach CleverCut at all, or a request in the browser ran out of time
const NETWORK_PATTERN = /Failed to fetch|NetworkError|Load failed|network connection was lost/i;
const TIMEOUT_PATTERN = /aborted due to timeout|signal timed out|operation timed out|TimeoutError/i;

const GENERIC_ERROR = 'Something went wrong on our side. Please try again in a moment, or contact support if it keeps happening.';
const SERVICE_UNAVAILABLE = 'Something went wrong on our side. This should not have happened. Our team has been told and is fixing it. Please try again in a little while.';
const NETWORK_ERROR = "We couldn't reach CleverCut. Check your internet connection and try again.";
const TIMEOUT_ERROR = 'This is taking longer than it should. Please try again in a moment.';
const GENERIC_RENDER_ERROR = 'Something went wrong while rendering your video. Please try again in a moment.';

function mentionsProvider(text) {
  return typeof text === 'string' && PROVIDER_PATTERN.test(text);
}

/**
 * 'outage' (credits, quota, rate limit, overloaded), 'network' / 'timeout' (failures in the browser), 'internal'
 * (service names, internal wording, technical text) or '' (fine to show).
 */
function leakKind(text) {
  if (typeof text !== 'string' || !text) return '';
  if (OWN_CREDITS_MESSAGE.test(text)) return '';
  if (OUTAGE_PATTERN.test(text)) return 'outage';
  if (NETWORK_PATTERN.test(text)) return 'network';
  if (TIMEOUT_PATTERN.test(text)) return 'timeout';
  if (PROVIDER_PATTERN.test(text) || INTERNAL_PATTERN.test(text)) return 'internal';
  return '';
}

function looksInternal(text) {
  return leakKind(text) !== '';
}

/**
 * The text to show a user for an error: `text` when it is plain language, otherwise a CleverCut message —
 * "temporarily unavailable" for a credit, quota or rate-limit problem, a connection or timeout message for those,
 * else `fallback`.
 */
function userFacingMessage(text, fallback = GENERIC_ERROR) {
  const value = text && typeof text === 'object' ? text.message : text;
  if (typeof value !== 'string' || !value.trim()) return fallback;
  const kind = leakKind(value);
  if (kind === 'outage') return SERVICE_UNAVAILABLE;
  if (kind === 'network') return NETWORK_ERROR;
  if (kind === 'timeout') return TIMEOUT_ERROR;
  if (kind === 'internal') return fallback;
  return value;
}

// Render statuses and errors (kept for its callers): an empty value stays empty.
function brandSafeMessage(text, fallback = GENERIC_RENDER_ERROR) {
  if (!text) return text;
  return looksInternal(text) ? userFacingMessage(text, fallback) : text;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    brandSafeMessage,
    userFacingMessage,
    mentionsProvider,
    looksInternal,
    leakKind,
    GENERIC_ERROR,
    SERVICE_UNAVAILABLE,
    NETWORK_ERROR,
    TIMEOUT_ERROR,
    GENERIC_RENDER_ERROR,
  };
}
