// "Start with a Product Link": a site that can't be reached, a page with nothing on it, a parked domain or a page
// that isn't a business is a failure with the reason — never a success with a brand made from the web address and
// an invented brief. The brand name comes from the page; "extracted" means the page gave us the details.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "clevercut-scan-"));
process.env.ANTHROPIC_API_KEY = "test";

// the model: answer set per test; every request recorded
let modelAnswer = null;
const modelRequests = [];
const realFetch = global.fetch;
global.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u.startsWith("https://api.anthropic.com")) {
    const body = JSON.parse(opts.body);
    modelRequests.push(body);
    if (modelAnswer instanceof Error) return new Response(JSON.stringify({ error: { message: modelAnswer.message } }), { status: 500 });
    return new Response(JSON.stringify({ content: [{ type: "text", text: `@@JSON@@\n${JSON.stringify(modelAnswer)}\n@@END@@` }], stop_reason: "end_turn" }), { status: 200, headers: { "content-type": "application/json" } });
  }
  return realFetch(url, opts);
};

const siteScan = require("../engine/siteScan");
const netguard = require("../engine/netguard");
const { app } = require("../server");
const db = require("../engine/db");

// the site: what netguard.safeFetch answers for a URL (a response, or an error to throw)
let site = null;
const realSafeFetch = netguard.safeFetch;
netguard.safeFetch = async (url, opts) => {
  if (typeof site === "function") return site(url, opts);
  throw new Error("no site set");
};
const page = (html, { status = 200, type = "text/html; charset=utf-8" } = {}) => ({ status, ok: status >= 200 && status < 300, headers: { "content-type": type }, body: Buffer.from(html, "utf8") });
const fail = (code, message) => Object.assign(new Error(message || code), { code });

const BUSINESS_HTML = `<!doctype html><html><head><title>Sharma Sweets | Fresh mithai in Indore</title>
<meta name="description" content="Family sweet shop in Indore since 1978: kaju katli, rasgulla and festive gift boxes, delivered the same day.">
<meta property="og:site_name" content="Sharma Sweets"></head>
<body><h1>Sharma Sweets</h1><h2>Fresh every morning</h2><p>We make kaju katli, rasgulla, soan papdi and namkeen in our own kitchen in Palasia, Indore. Order festive gift boxes for Diwali and weddings, delivered the same day across the city.</p>
<footer>© 2026 Sharma Sweets</footer></body></html>`;
const GOOD_ANSWER = { found: true, brandName: "Sharma Sweets", businessType: "Sweets, Bakery & Restaurant", town: "Indore", suggestedBrief: "Sharma Sweets makes fresh kaju katli, rasgulla and namkeen every morning in Palasia, Indore, and delivers festive gift boxes the same day.", products: ["Kaju katli", "Rasgulla", "Gift boxes"], keyOffer: "Same-day delivery", brandTone: "Warm, family" };

let base, server, token;
test.before(async () => {
  const u = await db.createUser({ email: "scan@example.com", password: "password123", name: "Scan Tester" });
  token = await db.createSession(u.id);
  await new Promise((r) => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); });
});
test.after(() => { netguard.safeFetch = realSafeFetch; if (server) server.close(); });
const scan = async (url) => {
  const r = await realFetch(`${base}/api/research/url`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ url }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
// a failure: 422, a code, a plain reason, and no fields filled in
function assertFailure(r, code, re) {
  assert.equal(r.status, 422, JSON.stringify(r.body));
  assert.equal(r.body.code, code);
  assert.equal(r.body.extracted, false);
  assert.notEqual(r.body.status, "success");
  for (const k of ["brandName", "suggestedBrief", "businessType", "products", "town", "productPhoto"]) assert.equal(r.body[k], undefined, `no ${k} on a failure`);
  if (re) assert.match(r.body.error, re);
}

test("a URL that does not resolve: the site couldn't be reached, nothing invented, the model never asked", async () => {
  site = () => { throw fail("ENOTFOUND", "getaddrinfo ENOTFOUND www.fhjwerfwerjifehrh.com"); };
  modelRequests.length = 0;
  const r = await scan("https://www.fhjwerfwerjifehrh.com/");
  assertFailure(r, "SITE_NOT_FOUND", /couldn't reach www\.fhjwerfwerjifehrh\.com: the address doesn't exist/);
  assert.equal(modelRequests.length, 0);
});

test("each way a site can be unreachable is reported with its reason", async () => {
  const cases = [
    [() => { throw fail("EAI_AGAIN", "getaddrinfo EAI_AGAIN x.in"); }, "SITE_NOT_FOUND", /could not be looked up/],
    [() => { throw fail("ECONNREFUSED", "connect ECONNREFUSED"); }, "SITE_UNREACHABLE", /refused the connection/],
    [() => { throw new Error("Request timed out"); }, "SITE_UNREACHABLE", /didn't answer within 8 seconds/],
    [() => { throw fail("CERT_HAS_EXPIRED", "certificate has expired"); }, "SITE_UNREACHABLE", /certificate has expired/],
    [() => { throw fail("UNABLE_TO_GET_ISSUER_CERT_LOCALLY", "unable to get local issuer certificate"); }, "SITE_UNREACHABLE", /certificate is not valid/],
    [() => { throw new Error("Too many redirects"); }, "SITE_UNREACHABLE", /keeps redirecting/],
    [() => page("<h1>Not found</h1>", { status: 404 }), "SITE_UNREACHABLE", /HTTP 404 Not Found — there is no page at that address/],
    [() => page("", { status: 403 }), "SITE_UNREACHABLE", /HTTP 403 Forbidden/],
    [() => page("", { status: 503 }), "SITE_UNREACHABLE", /HTTP 503/],
    [() => page('{"a":1}', { type: "application/json" }), "NOT_A_PAGE", /isn't a web page \(it returned application\/json\)/],
    [() => page("", {}), "TOO_LITTLE_CONTENT", /the page is empty/],
  ];
  modelRequests.length = 0;
  for (const [s, code, re] of cases) {
    site = s;
    assertFailure(await scan("https://shop.example.in/"), code, re);
  }
  assert.equal(modelRequests.length, 0, "no model call for a site that wasn't read");
});

test("a page that loads but is nearly empty is too little to describe a business", async () => {
  site = () => page("<html><head><title>ladoo.com</title></head><body><div id=root></div><script>var x='lots of script text that is not content at all, many many words here';</script></body></html>");
  modelRequests.length = 0;
  const r = await scan("https://ladoo.com/");
  assertFailure(r, "TOO_LITTLE_CONTENT", /almost nothing on it/);
  assert.equal(modelRequests.length, 0);
});

test("a parked or for-sale domain is reported as such", async () => {
  modelRequests.length = 0;
  for (const html of [
    "<html><head><title>sweets.in - This website is for sale! - sweets Resources and Information.</title></head><body><p>The owner of sweets.in is offering it for sale for an asking price of 5000 USD. Click here to inquire about this domain and many more related searches for you.</p></body></html>",
    "<html><head><title>namkeen.in - Domain For Sale</title></head><body><p>namkeen.in This premium domain is available for purchase. Leave your name, email and phone with your offer and message, and we will get back to you soon about it.</p></body></html>",
    "<html><head><title>kirana.example - kirana Resources and Information.</title></head><body><p>Related searches: grocery delivery, online kirana, best grocery store near me, fresh vegetables online, monthly ration packs, organic staples.</p></body></html>",
  ]) {
    site = () => page(html);
    assertFailure(await scan("https://sweets.in/"), "PARKED_DOMAIN", /looks parked or for sale/);
  }
  assert.equal(modelRequests.length, 0);
});

test("a page the model says isn't a business (a placeholder) is a failure, not a result", async () => {
  site = () => page("<html><head><title>Example Domain</title></head><body><h1>Example Domain</h1><p>This domain is for use in illustrative examples in documents. You may use this domain in literature without prior coordination or asking for permission. More information.</p></body></html>");
  modelAnswer = { found: false, reason: "This is a placeholder example page, not a business." };
  const r = await scan("https://example.com/");
  assertFailure(r, "NOT_A_BUSINESS", /doesn't describe a business \(this is a placeholder example page, not a business\)/);
});

test("an empty or near-empty extraction is a failure", async () => {
  site = () => page(BUSINESS_HTML);
  for (const answer of [{}, { found: true, brandName: "Sharma Sweets", suggestedBrief: "" }, { found: true, brandName: "Sharma Sweets", suggestedBrief: "Sweets shop." }]) {
    modelAnswer = answer;
    const r = await scan("https://sharmasweets.in/");
    assert.equal(r.status, 422, JSON.stringify(answer));
    assert.equal(r.body.extracted, false);
    assert.equal(r.body.brandName, undefined);
  }
});

test("a real business page extracts as before, from the page — and the model never sees the web address", async () => {
  site = () => page(BUSINESS_HTML);
  modelAnswer = GOOD_ANSWER;
  modelRequests.length = 0;
  const r = await scan("https://www.sharmasweets-indore.in/");
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.status, "success");
  assert.equal(r.body.extracted, true);
  assert.equal(r.body.brandName, "Sharma Sweets");
  assert.equal(r.body.brandFound, true);
  assert.equal(r.body.businessType, "Sweets, Bakery & Restaurant");
  assert.equal(r.body.town, "Indore");
  assert.match(r.body.suggestedBrief, /kaju katli/);
  const sent = JSON.stringify(modelRequests[0]);
  assert.ok(!sent.includes("sharmasweets-indore"), "the address isn't given to the model");
  assert.ok(sent.includes("Palasia, Indore"), "the page's own text is");
  assert.match(modelRequests[0].system, /never guess anything from a web address or domain name/);
  assert.match(modelRequests[0].system, /"found": false/);
});

test("the brand name must be written on the page: one made from the domain is dropped, never filled in", async () => {
  site = () => page(BUSINESS_HTML.replace(/Sharma Sweets/g, "Our Family Shop"));
  modelAnswer = { ...GOOD_ANSWER, brandName: "Sharmasweets" }; // what a guess from the address would look like
  const r = await scan("https://www.sharmasweets.in/");
  assert.equal(r.status, 200);
  assert.equal(r.body.extracted, true);
  assert.equal(r.body.brandName, "", "not on the page, so not used");
  assert.equal(r.body.brandFound, false);
  // a name the page writes with different punctuation, case or spacing still counts — spelled as the page has it
  assert.equal(siteScan.brandFromPage("Haldiram's", siteScan.readPage("<title>Haldiram’s Online Store</title>")), "Haldiram's");
  assert.equal(siteScan.brandFromPage("KANTI SWEETS", siteScan.readPage('<meta property="og:site_name" content="Kanti Sweets">')), "Kanti Sweets");
  assert.equal(siteScan.brandFromPage("Kalyanjewellers", siteScan.readPage("<title>Kalyan Jewellers India</title>")), "Kalyan Jewellers");
});

test("a page built by JavaScript still counts its description and structured data (a real business, like Kanti)", () => {
  const html = `<html><head><title>Kanti Sweets</title><meta name="description" content="Spreading sweetness among people..."/>
  <script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"Kanti Sweets","legalName":"Kanti Sweets Pvt Ltd","description":"Spreading sweetness among people...","address":{"@type":"PostalAddress","streetAddress":"No 14, 2nd Floor, C.K.Street, 4th Main Road, Palace Guttahalli","addressLocality":"Bengaluru","addressRegion":"Karnataka"}}</script></head>
  <body><div id="__next"></div><script>window.__x = 1</script></body></html>`;
  const p = siteScan.readPage(html);
  assert.ok(p.wordCount >= siteScan.MIN_CONTENT_WORDS, `${p.wordCount} words of content`);
  assert.ok(p.structured.includes("Bengaluru"));
  assert.ok(!siteScan.looksParked(p));
});

test("if the model can't be reached, the scan fails plainly instead of making up details", async () => {
  site = () => page(BUSINESS_HTML);
  modelAnswer = new Error("overloaded");
  const r = await scan("https://www.sharmasweets.in/");
  assert.ok(r.status >= 500 && r.status !== 200);
  assert.equal(r.body.extracted, false);
  assert.equal(r.body.code, "SCAN_UNAVAILABLE");
  assert.equal(r.body.brandName, undefined);
});

test("the SSRF checks still come first", async () => {
  netguard.safeFetch = realSafeFetch;
  try {
    for (const url of ["http://127.0.0.1/admin", "http://169.254.169.254/latest/meta-data/", "http://localhost:3000/"]) {
      const r = await scan(url);
      assert.equal(r.status, 400, url);
    }
  } finally {
    netguard.safeFetch = async (url, opts) => site(url, opts);
  }
});

test("server.js no longer makes a brand from the web address", () => {
  const src = fs.readFileSync(path.join(__dirname, "../server.js"), "utf8");
  assert.ok(!/extractDomainBrand|domainBrand/.test(src));
  const route = src.slice(src.indexOf('app.post("/api/research/url"'), src.indexOf("// 1C) Existing Script Import"));
  assert.ok(!/fetchSucceeded: true,\s*\n?\s*brandName: extractedBrand/.test(route));
  assert.ok(route.includes("siteScan.validateExtraction(parsed, page)"));
  assert.ok(!/My Business|High-converting commercial showcasing/.test(route), "no invented fallback text");
});

// ---------- the modal ----------
const modal = fs.readFileSync(path.join(__dirname, "../src/components/v2/UrlResearchModal.jsx"), "utf8").replace(/\r\n/g, "\n");

test("modal: a failed scan shows the reason, fills nothing in and can't proceed", () => {
  const handler = modal.slice(modal.indexOf("const handleAnalyzeUrl"), modal.indexOf("const handleProceed"));
  assert.ok(handler.includes("if (!res.ok || !data || data.extracted !== true)"), "only a real extraction counts");
  assert.ok(!/charAt\(0\)\.toUpperCase\(\)|cleanUrl|status: 'fallback'|High-converting commercial/.test(modal), "no brand or brief made up from the address");
  const failBranch = handler.slice(handler.indexOf("} catch (err) {"));
  assert.ok(failBranch.includes("setScanResult(null)") && failBranch.includes("setErrorMsg("));
  assert.ok(!/setDraft(Brand|Brief|Town|Category)\(/.test(failBranch), "no fields filled on a failure");
  assert.ok(modal.includes("const canProceed = Boolean(scanResult && scanResult.extracted === true && draftBrand.trim() && draftBrief.trim());"));
  assert.ok(modal.includes("disabled={!canProceed}"));
  assert.ok(modal.includes('role="alert"'));
});

test("modal: 'Successfully Extracted' only shows for a scan that extracted something", () => {
  const i = modal.indexOf("Successfully Extracted from Website");
  const block = modal.slice(modal.lastIndexOf("{scanResult", i), i);
  assert.ok(block.includes("scanResult && scanResult.extracted === true"));
  assert.ok(!modal.includes("scanResult.fetchSucceeded"), "not tied to the request finishing");
  assert.ok(modal.includes("The page doesn’t name the business, so type its name below."));
});

test("modal: no sample stores (they were made-up sites that let a brand in without a scan)", () => {
  assert.ok(!/URL_PRESETS|Sample store|handleSelectPreset|shreesilksarees|palasiakirana|ratnamjewellers/.test(modal));
});
