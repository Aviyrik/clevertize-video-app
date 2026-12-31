// The rendering provider's name must never reach the UI. The backend still uses it, so the
// frontend source is kept clean and any server text that names it is replaced before display.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const {
  brandSafeMessage, userFacingMessage, mentionsProvider,
  GENERIC_RENDER_ERROR, GENERIC_ERROR, SERVICE_UNAVAILABLE, NETWORK_ERROR, TIMEOUT_ERROR,
} = require('../src/utils/brandSafeText.js');

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
  const p = path.join(dir, d.name);
  return d.isDirectory() ? walk(p) : [p];
});

test('frontend source never names the rendering provider (except the filter itself)', () => {
  const root = path.join(__dirname, '..');
  const files = [
    ...walk(path.join(root, 'src')),
    path.join(root, 'index.html'),
    path.join(root, 'public/index.html'),
  ].filter((f) => /\.(jsx?|css|html|json)$/.test(f) && !f.endsWith(path.join('utils', 'brandSafeText.js')));
  const offenders = files.filter((f) => /magnific/i.test(fs.readFileSync(f, 'utf8')));
  assert.deepEqual(offenders.map((f) => path.relative(root, f)), []);
  // Rendering is simply not talked about: no claim of an in-house or proprietary video engine
  const claims = files.filter((f) => /video engine|in-house/i.test(fs.readFileSync(f, 'utf8')));
  assert.deepEqual(claims.map((f) => path.relative(root, f)), []);
});

test('server messages that name the provider are replaced; others pass through', () => {
  assert.equal(brandSafeMessage('Magnific HTTP 502: {"error":"bad gateway"}'), GENERIC_RENDER_ERROR);
  assert.equal(brandSafeMessage('Magnific flow for 9:16, product=yes, logo=no is not configured'), GENERIC_RENDER_ERROR);
  assert.equal(brandSafeMessage('magnific: queued', 'Rendering…'), 'Rendering…');
  assert.equal(brandSafeMessage('Unsupported aspect ratio "4:5"'), 'Unsupported aspect ratio "4:5"');
  assert.equal(brandSafeMessage(''), '');
  assert.equal(mentionsProvider('Rendering on Freepik'), true);
});

test('every place that shows render errors or statuses goes through the filter', () => {
  const app = fs.readFileSync(path.join(__dirname, '../src/App.jsx'), 'utf8');
  const download = fs.readFileSync(path.join(__dirname, '../src/utils/downloadVideo.js'), 'utf8');
  assert.ok(app.includes('setErrorMessageRaw(userFacingMessage(str))'), 'central error setter filters');
  assert.ok(app.includes('brandSafeMessage(data.status,'), 'render progress status filters');
  assert.ok(download.includes('brandSafeMessage(data.error,'), 'download errors filter');
});

test('the reported Understanding error becomes plain language', () => {
  const reported = 'AI Understanding Spine failed in production: Anthropic: Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.. Downstream generation aborted.';
  assert.equal(userFacingMessage(reported), SERVICE_UNAVAILABLE);
  assert.equal(userFacingMessage(new Error(reported)), SERVICE_UNAVAILABLE, 'an Error is read by its message');
  assert.equal(brandSafeMessage(reported), SERVICE_UNAVAILABLE);
  assert.match(SERVICE_UNAVAILABLE, /something went wrong on our side.*should not have happened.*fixing it/i);
});

test('outages, internal wording and exception text are replaced; plain messages are kept', () => {
  const outage = [
    'Rate limit exceeded (429). Please slow down.',
    'Monthly quota reached for this key',
    'Overloaded',
    'insufficient credits, top up to continue',
    'Payment required',
  ];
  for (const m of outage) assert.equal(userFacingMessage(m), SERVICE_UNAVAILABLE, m);
  const internal = [
    'AI Understanding Spine output failed schema validation.',
    'Guardrails Spine failed in production: boom',
    'Downstream generation aborted.',
    'Mock understanding data cannot be used in production.',
    "Cannot read properties of undefined (reading 'scenes')",
    'TypeError: x.map is not a function',
    'Unexpected token < in JSON at position 0',
    'HTTP 500: {"error":"boom"}',
    'ANTHROPIC_API_KEY is not set',
    'connect ECONNREFUSED 127.0.0.1:5432',
    'relation "users" does not exist',
    'duplicate key value violates unique constraint "users_pkey"',
    'Generated with claude-opus-5-5',
    'Sent via resend.dev',
    '<!DOCTYPE html><html><body>502</body></html>',
    '[object Object]',
    'undefined',
    '    at callClaude (engine/claude.js:92:11)',
  ];
  for (const m of internal) assert.equal(userFacingMessage(m), GENERIC_ERROR, m);
  assert.equal(userFacingMessage('Failed to fetch'), NETWORK_ERROR);
  assert.equal(userFacingMessage('NetworkError when attempting to fetch resource.'), NETWORK_ERROR);
  assert.equal(userFacingMessage('signal timed out'), TIMEOUT_ERROR);
  assert.equal(userFacingMessage('', 'Could not save.'), 'Could not save.');
  assert.equal(userFacingMessage(undefined, 'Could not save.'), 'Could not save.');
  assert.equal(userFacingMessage('Spine output failed', 'Could not save.'), 'Could not save.', 'the caller chooses the fallback');
  const plain = [
    'That email and password don\'t match. If you signed up with Google, use "Continue with Google".',
    'Unsupported aspect ratio "4:5"',
    'AI Understanding timed out after 65s. Please try again.',
    'Please choose a business first.',
    'Too many feedback submissions. Please wait 30 seconds before trying again.',
    'Please wait 42 seconds before requesting another verification email.',
  ];
  for (const m of plain) assert.equal(userFacingMessage(m), m, m);
});

// Every place in the browser that puts error text on screen: a setter or alert() fed from a response
// (data.error, result.error…) or an exception (err.message) must pass it through the filter.
test('every browser error sink filters server and exception text', () => {
  const root = path.join(__dirname, '..');
  const files = walk(path.join(root, 'src')).filter((f) => /\.jsx?$/.test(f) && !f.endsWith(path.join('utils', 'brandSafeText.js')));
  const SINK = /\b(?:set[A-Z]\w*(?:Error|Msg|Message|Notice)\w*|alert|setToastMessage)\(/;
  const RAW = /\b(?:err|e|error|ex|data|result|res|body|json|payload)\??\.(?:message|error|details?|reason)\b/;
  const offenders = [];
  for (const f of files) {
    // App's own setErrorMessage filters everything it is given (pinned above), so its callers need not
    const centrallyFiltered = f.endsWith(path.join('src', 'App.jsx')) ? /^\s*setErrorMessage\(/ : null;
    fs.readFileSync(f, 'utf8').split(/\r?\n/).forEach((line, i) => {
      if (centrallyFiltered && centrallyFiltered.test(line)) return;
      if (SINK.test(line) && RAW.test(line) && !/userFacingMessage\(|brandSafeMessage\(/.test(line)) {
        offenders.push(`${path.relative(root, f)}:${i + 1}: ${line.trim()}`);
      }
    });
  }
  assert.deepEqual(offenders, []);
  const app = fs.readFileSync(path.join(root, 'src/App.jsx'), 'utf8');
  // The Understanding screen has its own error state; it is the one that leaked
  assert.ok(app.includes("userFacingMessage(err.message, 'Failed to analyze brief. You can try again or edit manually.')"));
  // Error boundaries never print the exception
  assert.ok(!/this\.state\.error\?\.message/.test(app));
  assert.ok(!/this\.state\.error\?\.message/.test(fs.readFileSync(path.join(root, 'src/main.jsx'), 'utf8')));
  // A failed run carries `error` too: polling must reach the failure branch instead of polling forever
  assert.ok(app.includes('if (!data || (data.error && !data.failed)) continue;'));
  // A failed website scan explains the user's own site ("it answered HTTP 404 Not Found"): shown as the server wrote it
  const urlModal = fs.readFileSync(path.join(root, 'src/components/v2/UrlResearchModal.jsx'), 'utf8');
  assert.ok(urlModal.includes('const siteProblem = res.status === 422 && Boolean(data && data.code && data.error);'));
  assert.ok(urlModal.includes('setErrorMsg(err.siteProblem ? err.message : userFacingMessage('));
});
