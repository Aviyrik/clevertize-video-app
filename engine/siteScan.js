// engine/siteScan.js — "Start with a Product Link": what counts as a site we reached, a page we can read, and an
// extraction that really came from that page. The route (server.js /api/research/url) fetches the page with
// netguard.safeFetch (SSRF checks unchanged) and asks the model; this module decides what is a failure.
//
// Rules: a site that can't be reached is a failure with the reason (DNS, refused, timeout, certificate, HTTP
// status, not a web page). A page with too little on it, or one that isn't a business (parked, for sale, a
// placeholder), is a failure too — nothing is invented to fill it. The brand name must be written on the page;
// it is never made from the web address.

const { lower, tags, blocks, withoutBlocks, withoutTags } = require('./htmlScan');

const MIN_CONTENT_WORDS = 15; // words of real content (description, headings, text, structured data) before we ask the model
const MIN_BRIEF_WORDS = 8;
const PAGE_TEXT_CHARS = 4000; // visible text handed to the model

function hostOf(url) {
  try { return new URL(url).hostname; } catch { return String(url || ''); }
}

/** Why a fetch failed, in plain words: { code, reason }. The reason reads after "We couldn't reach <host>: ". */
function describeFetchFailure(err) {
  const code = String((err && (err.code || (err.cause && err.cause.code))) || '');
  const msg = String((err && err.message) || '');
  if (['ENOTFOUND', 'ENODATA', 'EAI_NONAME', 'EAI_NODATA'].includes(code)) {
    return { code: 'SITE_NOT_FOUND', reason: "the address doesn't exist (there is no DNS record for it)" };
  }
  if (code === 'EAI_AGAIN' || /getaddrinfo/i.test(msg)) {
    return { code: 'SITE_NOT_FOUND', reason: 'its address could not be looked up (no DNS server answered for it)' };
  }
  if (code === 'ECONNREFUSED') return { code: 'SITE_UNREACHABLE', reason: 'it refused the connection — no website is running there' };
  if (/timed out/i.test(msg) || code === 'ETIMEDOUT' || code === 'ESOCKETTIMEDOUT') {
    return { code: 'SITE_UNREACHABLE', reason: "it didn't answer within 8 seconds" };
  }
  if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY|UNABLE_TO_GET|ERR_TLS|DEPTH_ZERO|EPROTO|SSL/i.test(code + ' ' + msg)) {
    return { code: 'SITE_UNREACHABLE', reason: `its security certificate ${/EXPIRED/i.test(code + msg) ? 'has expired' : 'is not valid'}` };
  }
  if (['ECONNRESET', 'EPIPE', 'EHOSTUNREACH', 'ENETUNREACH'].includes(code) || /socket hang up/i.test(msg)) {
    return { code: 'SITE_UNREACHABLE', reason: 'the connection was dropped before the page arrived' };
  }
  if (/Too many redirects/i.test(msg)) return { code: 'SITE_UNREACHABLE', reason: 'it keeps redirecting and never shows a page' };
  // Anything else: plain words for the user; the exception itself is kept for the server log
  return { code: 'SITE_UNREACHABLE', reason: 'the connection failed before the page arrived', detail: msg || code || 'network error' };
}

const STATUS_TEXT = { 400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found', 410: 'Gone', 429: 'Too Many Requests', 500: 'Server Error', 502: 'Bad Gateway', 503: 'Service Unavailable', 504: 'Gateway Timeout' };

/** A response that isn't a readable page: { code, reason } — or null when it is one. */
function describeResponseProblem(res) {
  if (!res.ok) {
    const s = res.status;
    const what = s === 404 || s === 410 ? 'there is no page at that address' : s === 401 || s === 403 ? 'the site refused to show the page' : s >= 500 ? 'the site had a server error' : 'the site returned an error';
    return { code: 'SITE_UNREACHABLE', reason: `it answered HTTP ${s}${STATUS_TEXT[s] ? ` ${STATUS_TEXT[s]}` : ''} — ${what}` };
  }
  const type = String((res.headers && res.headers['content-type']) || '').toLowerCase();
  if (type && !/text\/html|application\/xhtml/.test(type)) {
    return { code: 'NOT_A_PAGE', reason: `that address isn't a web page (it returned ${type.split(';')[0]})` };
  }
  if (!res.body || !res.body.length) return { code: 'TOO_LITTLE_CONTENT', reason: 'the page is empty' };
  return null;
}

const decode = (s) => String(s || '')
  .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
  .replace(/&quot;/gi, '"').replace(/&#0?39;|&apos;/gi, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
  .replace(/\s+/g, ' ').trim();
const stripTags = (html) => decode(withoutTags(html));

// the first <meta attr="name" content="…"> with something in it
function metaContent(metas, attr, name) {
  const m = metas.find((t) => String(t[attr] || '').toLowerCase() === name && t.content !== undefined);
  return m ? decode(m.content) : '';
}

// strings from JSON-LD (schema.org) blocks: names, descriptions, addresses — not URLs, ids or types
function jsonLdText(html) {
  const out = [];
  const walk = (v, key) => {
    if (out.length > 80) return;
    if (Array.isArray(v)) return v.forEach((x) => walk(x, key));
    if (v && typeof v === 'object') return Object.entries(v).forEach(([k, x]) => (k.startsWith('@') ? null : walk(x, k)));
    if (typeof v !== 'string') return;
    const s = decode(v);
    if (!s || /^https?:\/\//i.test(s) || /^[\w.+-]+@[\w-]+\.[\w.]+$/.test(s) || /^\+?[\d\s()-]{6,}$/.test(s)) return;
    if (/^(logo|image|url|sameAs|@id|telephone|email|priceCurrency)$/i.test(String(key || ''))) return;
    out.push(s);
  };
  for (const b of blocks(html, 'script')) {
    if (!/^application\/ld\+json\b/i.test(String(b.attrs.type || '').trim())) continue;
    try { walk(JSON.parse(b.inner)); } catch { /* not valid JSON: skip it */ }
  }
  return [...new Set(out)];
}

/** What the page says, as text: title, meta description, site name, headings, structured data, visible text. */
function readPage(html) {
  const h = String(html || '');
  const low = lower(h);
  const metas = [...tags(h, 'meta', low)].map((t) => t.attrs);
  const first = (name) => { for (const b of blocks(h, name, low)) return b.inner; return ''; };
  const title = decode(first('title'));
  const description = metaContent(metas, 'name', 'description') || metaContent(metas, 'property', 'og:description');
  const siteName = metaContent(metas, 'property', 'og:site_name') || metaContent(metas, 'name', 'application-name');
  const ogTitle = metaContent(metas, 'property', 'og:title');
  const headings = ['h1', 'h2', 'h3'].flatMap((n) => [...blocks(h, n, low)]).sort((a, b) => a.start - b.start)
    .map((b) => stripTags(b.inner)).filter(Boolean).slice(0, 12);
  const structured = jsonLdText(h);
  let body = h;
  for (const b of tags(h, 'body', low)) { const end = low.lastIndexOf('</body'); body = h.slice(b.end, end > b.end ? end : undefined); break; }
  const text = stripTags(withoutBlocks(body, ['script', 'style', 'noscript', 'svg']));
  // the words that can describe a business (the title alone can't)
  const contentWords = [description, ...headings, ...structured, text].join(' ').split(/\s+/).filter((w) => /[\p{L}\p{N}]{2,}/u.test(w));
  return {
    title, description, siteName, ogTitle, headings, structured,
    text: text.slice(0, PAGE_TEXT_CHARS),
    wordCount: new Set(contentWords.map((w) => w.toLowerCase())).size,
    // everything written on the page, for checking where a brand name came from
    allText: [title, description, siteName, ogTitle, ...headings, ...structured, text].join(' \n '),
  };
}

// a parked or for-sale domain (read from the title and the visible text, never the scripts)
const PARKED = /\b(domain|domain name|website|web site|site)\b[^.!]{0,40}\b(is |may be |might be )?(for sale|available for purchase|up for sale)\b|\bbuy this domain\b|\bthis domain (is )?(parked|registered)\b|\bparked (free|domain)\b|\bdomain parking\b|\b(sedo|afternic|hugedomains|dan\.com|bodis|parkingcrew|daaz|undeveloped)\b[^.]{0,40}\bdomain/i;
// the parking networks' stock title: "<word> Resources and Information."
const PARKED_TITLE = /\bresources and information\.?\s*$/i;
function looksParked(page) {
  return PARKED.test(`${page.title} \n ${page.text.slice(0, 2000)}`) || PARKED_TITLE.test(page.title);
}

/** The model's instructions: only what is on the page; nothing at all when the page doesn't describe a business. */
const SCAN_SYSTEM = `You read ONE page for a short video advert. Usually it is the page of a single product, in a brand's own store or on a marketplace such as Amazon or Flipkart; sometimes it is a business's own page. You are given only what is written on it: its title, description, site name, headings, structured data and visible text. The web address is not given, and you must never guess anything from a web address or domain name.

Use only what is written on the page. If it is a product page, the advert is for that product: describe it, its details, its price and its offer, and ignore other products, recommendations, reviews and the shop's menus. If the page does not describe a real product or business — it is parked or for sale, a placeholder or example page, an error, login or "coming soon" page, or there is too little text to tell what the business sells — return exactly:
@@JSON@@
{"found": false, "reason": "one short sentence saying what the page is"}
@@END@@

Otherwise return, between the markers:
@@JSON@@
{
  "found": true,
  "brandName": "the brand of the product, or the name of the business, exactly as written on the page; never the marketplace (Amazon, Flipkart, Myntra, Meesho and so on are where it is sold, not the brand); empty string if the page never names it",
  "businessType": "the closest of: Saree, Clothing & Apparel | Jewellery & Accessories | Sweets, Bakery & Restaurant | Kirana, Grocery & Supermarket | Electronics, Mobile & Appliances | Salon, Spa & Beauty | Healthcare, Clinic & Pharmacy | Real Estate & Home Decor | Gym, Fitness & Yoga | Education, Coaching & Tuition | Automobile & Garage | Other Local Business",
  "town": "the city or town if the page states it, else empty string",
  "suggestedBrief": "2-3 sentences for a video brief, built only from what the page says about the product or the business and who it is for",
  "products": ["products or services the page names"],
  "keyOffer": "an offer or selling point the page states, else empty string",
  "brandTone": "the tone of the page's own words, in a few words"
}
@@END@@
Never invent products, offers, places or claims that are not on the page. Leave a field empty rather than guess.`;

function scanPrompt(page) {
  return [
    `PAGE TITLE: ${page.title || 'None'}`,
    `SITE NAME: ${page.siteName || 'None'}`,
    `DESCRIPTION: ${page.description || 'None'}`,
    `HEADINGS: ${page.headings.join(' | ') || 'None'}`,
    `STRUCTURED DATA: ${page.structured.join(' | ').slice(0, 1500) || 'None'}`,
    `PAGE TEXT: ${page.text || 'None'}`,
  ].join('\n');
}

const compact = (s) => String(s || '').toLowerCase().replace(/[’‘`´]/g, "'").replace(/[^\p{L}\p{N}]+/gu, '');

/**
 * The brand only if it is written on the page (case, spacing and punctuation aside) — and then spelled the way the
 * page writes it, so a name squashed like a domain ("Kalyanjewellers") comes back as the page has it.
 */
function brandFromPage(brand, page) {
  const b = String(brand || '').trim();
  const key = compact(b);
  if (!key || !compact(page.allText).includes(key)) return '';
  const chars = [...key].map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp(chars.join("[^\\p{L}\\p{N}]*"), 'iu');
  const m = String(page.allText).replace(/[’‘`´]/g, "'").match(re);
  return m ? m[0].trim() : b;
}

/**
 * Checks the model's answer against the page. Returns { ok: true, fields } or { ok: false, code, reason }.
 * An empty or near-empty extraction is a failure, not a result.
 */
function validateExtraction(parsed, page) {
  if (!parsed || typeof parsed !== 'object') return { ok: false, code: 'SCAN_UNREADABLE', reason: "we couldn't read the page's contents just now" };
  if (parsed.found === false) {
    const why = String(parsed.reason || '').trim().replace(/\.$/, '').replace(/^\p{Lu}(?!\p{Lu})/u, (c) => c.toLowerCase());
    return { ok: false, code: 'NOT_A_BUSINESS', reason: `the page doesn't describe a business${why ? ` (${why})` : ''}` };
  }
  const brief = String(parsed.suggestedBrief || '').trim();
  if (brief.split(/\s+/).filter(Boolean).length < MIN_BRIEF_WORDS) {
    return { ok: false, code: 'TOO_LITTLE_CONTENT', reason: 'there is too little on the page to describe the business' };
  }
  return {
    ok: true,
    fields: {
      brandName: brandFromPage(parsed.brandName, page),
      businessType: String(parsed.businessType || parsed.category || '').trim(),
      town: String(parsed.town || '').trim(),
      suggestedBrief: brief,
      products: (Array.isArray(parsed.products) ? parsed.products : []).map((p) => String(p || '').trim()).filter(Boolean).slice(0, 8),
      keyOffer: String(parsed.keyOffer || '').trim(),
      brandTone: String(parsed.brandTone || '').trim(),
    },
  };
}

/** The message the user sees for a failure. */
function failureMessage({ code, reason }, url) {
  const host = hostOf(url);
  if (code === 'SITE_NOT_FOUND' || code === 'SITE_UNREACHABLE') return `We couldn't reach ${host}: ${reason}. Check the address and try again.`;
  if (code === 'NOT_A_PAGE') return `We couldn't read ${host}: ${reason}.`;
  if (code === 'PARKED_DOMAIN') return `${host} looks parked or for sale — there's no business website on it.`;
  if (code === 'NOT_A_BUSINESS') return `We reached ${host}, but ${reason}, so there's nothing to build a brief from.`;
  if (code === 'TOO_LITTLE_CONTENT') return `We reached ${host}, but ${reason} — not enough to describe the business. Try the page that describes it, or start with a brief instead.`;
  return `We reached ${host} but couldn't read it just now. Try again in a moment.`;
}

module.exports = {
  MIN_CONTENT_WORDS, MIN_BRIEF_WORDS,
  describeFetchFailure, describeResponseProblem, readPage, looksParked,
  SCAN_SYSTEM, scanPrompt, brandFromPage, validateExtraction, failureMessage, hostOf,
};
