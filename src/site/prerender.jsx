/**
 * Runs after the website is built (npm run build). Writes every public page as finished HTML, with its own title,
 * description and share details, plus sitemap.xml and robots.txt. The server sends these files (server.js).
 */
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import LandingPage from '../landing/LandingPage.jsx';
import SitePage from './SitePage.jsx';
import { HOME, PAGES, structuredData } from './pages.jsx';
import { SITE_URL } from './company.js';
import { SITE_PATHS } from '../utils/appRoutes.js';

const missing = [...SITE_PATHS.filter((p) => !PAGES.some((x) => x.path === p)), ...PAGES.filter((x) => !SITE_PATHS.includes(x.path)).map((x) => x.path)];
if (missing.length) throw new Error(`Public pages and SITE_PATHS don't match: ${missing.join(', ')}`);

const shell = fs.readFileSync('dist/index.html', 'utf8');
const out = path.join('dist-pages', 'html');
fs.mkdirSync(out, { recursive: true });
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const swap = (html, find, text) => {
  if (!find.test(html)) throw new Error(`index.html no longer has ${find}`);
  return html.replace(find, () => text);
};
// The website's stylesheet, found by what is in it: the build names files after whichever module it likes
const css = fs.readdirSync('dist/assets').filter((f) => f.endsWith('.css') && fs.readFileSync(`dist/assets/${f}`, 'utf8').includes('.st-foot'));
if (!css.length) throw new Error('The website stylesheet was not found in dist/assets');

for (const p of [HOME, ...PAGES]) {
  const title = esc(p.path === '/' ? p.title : `${p.title} | CleverCut`);
  const description = esc(p.description);
  const url = SITE_URL + p.path;
  const body = renderToStaticMarkup(p.path === '/' ? <LandingPage onStart={() => {}} /> : <SitePage path={p.path} />);
  let html = swap(shell, /<title>[^<]*<\/title>/, `<title>${title}</title>`);
  html = swap(html, /<meta\s+name="description"\s+content="[^"]*"\s*\/>/, `<meta name="description" content="${description}" />`);
  for (const [k, v] of [['og:title', title], ['og:description', description]]) html = swap(html, new RegExp(`<meta\\s+property="${k}"\\s+content="[^"]*"\\s*/>`), `<meta property="${k}" content="${v}" />`);
  for (const [k, v] of [['twitter:title', title], ['twitter:description', description]]) html = swap(html, new RegExp(`<meta\\s+name="${k}"\\s+content="[^"]*"\\s*/>`), `<meta name="${k}" content="${v}" />`);
  if (p.article) html = html.replace('property="og:type" content="website"', 'property="og:type" content="article"');
  const data = structuredData(p);
  const head = [
    `<link rel="canonical" href="${url}" />`,
    `<meta property="og:url" content="${url}" />`,
    '<meta property="og:site_name" content="CleverCut" />',
    ...css.filter((f) => !html.includes(f)).map((f) => `<link rel="stylesheet" href="/assets/${f}" />`),
    data && `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`,
    // Someone already signed in gets the app at '/', so don't flash the home page at them first
    p.path === '/' && '<script>try{if(localStorage.getItem("clevertize_token")||/google_/.test(location.search))document.documentElement.className="signed-in"}catch(e){}</script><style>.signed-in #root>.lp{visibility:hidden}</style>',
  ].filter(Boolean).join('\n    ');
  html = html.replace('</head>', () => `  ${head}\n  </head>`).replace('<div id="root"></div>', () => `<div id="root">${body}</div>`);
  fs.writeFileSync(path.join(out, `${p.path === '/' ? 'home' : p.path.slice(1).replace(/\//g, '--')}.html`), html);
}

const day = new Date().toISOString().slice(0, 10);
fs.writeFileSync('dist/sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[HOME, ...PAGES].map((p) => `  <url><loc>${SITE_URL}${p.path}</loc><lastmod>${p.article || day}</lastmod></url>`).join('\n')}\n</urlset>\n`);
fs.writeFileSync('dist/robots.txt', `User-agent: *\nDisallow: /api/\n\nSitemap: ${SITE_URL}/sitemap.xml\n`);
console.log(`✓ ${PAGES.length + 1} public pages written, with sitemap.xml and robots.txt`);
