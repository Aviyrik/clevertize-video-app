const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const memory = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};
// The helper is written for the browser build: load it as a module from its text
const load = () => import(`data:text/javascript;base64,${Buffer.from(read('src/utils/landingStart.js')).toString('base64')}`);

test('landing start: kept through sign-in, then gone; stale, empty and unknown ones are ignored', async () => {
  global.localStorage = memory();
  const s = await load();
  assert.equal(s.waitingLandingStart(), null);
  s.keepLandingStart('brief', '  Silk sarees, 20% off  ');
  assert.deepEqual(s.waitingLandingStart(), { kind: 'brief', text: 'Silk sarees, 20% off' });
  s.forgetLandingStart();
  assert.equal(s.waitingLandingStart(), null);
  assert.equal(s.keepLandingStart('video', 'x'), false);
  s.keepLandingStart('script', '   ');
  assert.equal(s.waitingLandingStart(), null);
  localStorage.setItem('clevercut_landing_start', JSON.stringify({ kind: 'brief', text: 'old', at: Date.now() - 25 * 3600 * 1000 }));
  assert.equal(s.waitingLandingStart(), null);
  localStorage.setItem('clevercut_landing_start', '{broken');
  assert.equal(s.waitingLandingStart(), null);
  delete global.localStorage;
});

test('landing start: website links are tidied and anything else is refused', async () => {
  const { cleanWebsiteLink } = await load();
  assert.equal(cleanWebsiteLink('yourshop.in'), 'https://yourshop.in/');
  assert.equal(cleanWebsiteLink(' http://shop.example.com/sale '), 'http://shop.example.com/sale');
  for (const bad of ['', 'my shop', 'sarees', 'javascript:alert(1)', 'ftp://a.in', 'https://user@a.in']) assert.equal(cleanWebsiteLink(bad), '', bad);
});

test('landing page: offers the three starts, uses design tokens, and never calls the server', () => {
  const page = read('src/landing/LandingPage.jsx');
  for (const kind of ['brief', 'url', 'script']) assert.ok(page.includes(`kind: '${kind}'`), kind);
  assert.ok(!/fetch\(|\/api\//.test(page), 'nothing is sent before sign-in');
  assert.ok(!/#[0-9a-f]{3,8}\b/i.test(read('src/landing/landing.css') + read('src/site/site.css')), 'colours come from the --cc-* tokens');
  const app = read('src/App.jsx');
  assert.ok(app.includes('<LandingPage'));
  assert.ok(app.includes('waitingLandingStart()') && app.includes('forgetLandingStart()'));
});

test('/login is a real address, and is the hub once signed in', () => {
  const routes = require('../src/utils/appRoutes.js');
  assert.ok(routes.isKnownAppPath('/login'));
  assert.ok(routes.isLoginPath('/login/'));
  assert.equal(routes.viewForPath('/login'), 'hub');
  assert.equal(routes.initialViewForPath('/login'), 'hub');
});
