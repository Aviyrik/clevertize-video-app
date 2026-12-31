const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const routes = require('../src/utils/appRoutes.js');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

test('website addresses are public pages, and never screens of the app', () => {
  for (const p of routes.SITE_PATHS) {
    assert.ok(routes.isSitePath(p), p);
    assert.ok(routes.isSitePath(`${p}/`), `${p}/`);
    assert.ok(!routes.isKnownAppPath(p), `${p} must not be an app screen`);
  }
  for (const p of ['/', '/studio', '/login', '/admin', '/industries/unknown', '/guides/../server']) assert.ok(!routes.isSitePath(p), p);
});

test('website: the pages payment companies ask for all exist, and policies name a working contact', () => {
  for (const p of ['/about', '/contact', '/pricing', '/terms', '/privacy', '/refunds']) assert.ok(routes.isSitePath(p), p);
  const legal = read('src/site/legal.js');
  assert.ok(!/clevercut\.ai/.test(legal), 'the old addresses at clevercut.ai do not exist');
  assert.ok(legal.includes('clevercut.app/contact'));
});

test('website: no email address, phone number or street address is shown', () => {
  for (const f of [...fs.readdirSync(path.join(root, 'src/site')).map((x) => `src/site/${x}`), 'src/landing/LandingPage.jsx']) {
    assert.ok(!/mailto:|tel:|@clevertize\.com|\+91|WeWork|Residency Road/i.test(read(f)), f);
  }
});

test('website: the admin page is never mentioned', () => {
  for (const f of fs.readdirSync(path.join(root, 'src/site'))) assert.ok(!read(`src/site/${f}`).includes('/admin'), f);
});

test('website: photos and pictures used on the pages are in the project', () => {
  const names = [...read('src/site/industries.js').matchAll(/photo: '([^']+)'/g)].map((m) => m[1]);
  assert.equal(names.length, 6);
  for (const n of names) for (const f of [`${n}.webp`]) assert.ok(fs.existsSync(path.join(root, 'public/photos', f)), f);
});

test('website: covers every business category in the app, and the option to add your own', async () => {
  const app = [...read('src/components/v2/UrlResearchModal.jsx').match(/STANDARD_BUSINESS_CATEGORIES = \[([\s\S]*?)\]/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  const site = [...read('src/site/categories.js').matchAll(/^  \['([^']+)', '[^']+', '([a-z-]+)'\]/gm)];
  assert.deepEqual([...site.map((m) => m[1]), 'Other Local Business'], app);
  assert.ok(read('src/site/pages.jsx').includes('id="your-own"') && read('src/components/v2/BusinessOnboardingModal.jsx').includes("shortTitle: 'Other / Custom Business'"));
  // the five brands at the top of the home page are five different categories
  const brands = [...read('src/landing/LandingPage.jsx').matchAll(/^  \['hero-[a-z]+', .*'([a-z-]+)'\],$/gm)].map((m) => m[1]);
  assert.equal(new Set(brands).size, 5);
  for (const b of brands) assert.ok(site.some((m) => m[2] === b), b);
});

test('website: every picture has one job, and no picture is left over', () => {
  const plans = [...read('src/data/plans.js').matchAll(/photo: '([^']+)'/g)].map((m) => m[1]);
  const guides = [...read('src/site/guides.jsx').matchAll(/photo: '([^']+)'/g)].map((m) => m[1]);
  const trades = [...read('src/site/industries.js').matchAll(/photo: '([^']+)'/g)].map((m) => m[1]);
  const home = read('src/landing/LandingPage.jsx');
  const fixed = [...home.matchAll(/'(hero-[a-z]+)'/g), ...home.matchAll(/\/photos\/([a-z-]+?)(?:-800)?\.webp/g), ...home.matchAll(/`\/photos\/([a-z]+)\$/g), ...read('src/site/pages.jsx').matchAll(/"\/photos\/([a-z-]+)\.webp"/g)].map((m) => m[1]);
  const all = [...plans, ...guides, ...trades, ...fixed, 'month-starter', 'month-growth', 'month-studio'];
  assert.equal(new Set(all).size, all.length, 'a picture is used in two places');
  const files = fs.readdirSync(path.join(root, 'public/photos')).map((n) => n.replace(/(-800)?\.webp$/, ''));
  assert.deepEqual([...new Set(files)].sort(), [...all].sort());
});

test('server: website pages answer 200 and may be listed; app screens may not', async () => {
  const app = require('../server.js');
  const server = (app.app || app).listen(0);
  try {
    const at = (p) => fetch(`http://127.0.0.1:${server.address().port}${p}`);
    if (!fs.existsSync(path.join(root, 'dist/index.html'))) return; // nothing to serve until the first build
    for (const p of ['/', '/pricing', '/industries']) {
      const res = await at(p);
      assert.equal(res.status, 200, p);
      assert.equal(res.headers.get('x-robots-tag'), null, p);
    }
    for (const p of ['/studio', '/login']) assert.equal((await at(p)).headers.get('x-robots-tag'), 'noindex', p);
    assert.equal((await at('/industries/unknown')).status, 404);
  } finally {
    server.close();
  }
});

test('website: says what the app really does before a video is made', () => {
  const text = ['src/landing/Story.jsx', 'src/landing/LandingPage.jsx', 'src/site/pages.jsx', 'index.html'].map(read).join('\n');
  // a script is read in words: the app has no scene pictures or previews before the video
  assert.ok(!/see (every|each) scene|videos\/scene-|storyboard/i.test(text), 'no page may say or show that scenes can be seen first');
  assert.match(text, /no pictures or previews/);
  // the checks run in Director Mode and on pasted scripts, not on Simple Studio's three
  assert.ok(!/18[- ]point|18 points|points on every script/i.test(text), 'no numbered check on every script');
  // Simple Studio has no line editor
  assert.ok(!/change any line/i.test(text), 'editing lines is Director Mode only');
  assert.ok(!/high-converting|broadcast|guaranteed/i.test(text), 'no unproven promises');
});

test('pricing: plans are complete, yearly costs less, and Subscribe says payments are not open', async () => {
  const { PLANS } = await import('../src/data/plans.js');
  for (const p of PLANS.filter((x) => x.monthly)) {
    assert.ok(p.credits > 0 && p.yearly < p.monthly && p.extra > p.monthly / p.credits, p.id);
    assert.ok(p.gets.some((g) => g.includes(p.extra.toLocaleString('en-IN'))), `${p.id}: the extra price in the list matches`);
  }
  assert.match(read('src/components/v2/SubscribeModal.jsx'), /Subscriptions are coming soon/);
  assert.match(read('src/components/v2/SubscribeModal.jsx'), /nothing has been charged/);
});

test('website: never promises a free video, because a new account starts with 0 credits', () => {
  const text = ['src/landing/LandingPage.jsx', 'src/site/pages.jsx', 'src/site/Pricing.jsx', 'src/data/plans.js', 'index.html'].map(read).join('\n');
  assert.ok(!/first video (is )?free|start with a free video|1 video, once/i.test(text));
  assert.match(text, /starts with 0/);
});
