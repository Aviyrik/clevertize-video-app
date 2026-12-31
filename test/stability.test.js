// One request going wrong must stay that one request's problem: dropped downloads and connections, slow or hostile web
// pages, big uploads, endless waits, password guessing, double clicks.
process.env.CREDITS_ENABLED = "false";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const zlib = require("zlib");
const crypto = require("crypto");

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "adfilm-stability-"));
process.env.ANTHROPIC_API_KEY = "test";
process.env.MAGNIFIC_API_KEY = "test";

const VIDEO = "https://pikaso.cdnpk.net/v.mp4";
const realFetch = global.fetch;
let started = 0;
global.fetch = async (url, opts) => {
  const u = String(url);
  const json = (o) => new Response(JSON.stringify(o), { headers: { "content-type": "application/json" } });
  if (u === VIDEO) {
    return new Response(new ReadableStream({ start(c) { c.enqueue(new Uint8Array(1000)); setTimeout(() => c.error(new TypeError("terminated")), 50); } }), { headers: { "content-type": "video/mp4" } });
  }
  if (/\/flows\/[^/]+\/run$/.test(u)) { await new Promise((r) => setTimeout(r, 50)); return json({ id: `run_${++started}` }); }
  if (u.includes("/flows/runs/")) return json({ status: "RUNNING" });
  if (u.includes("api.magnific.com/")) return json({ inputs: ["scenes", "character 1", "character 2", "setting"].map((label) => ({ id: label.replace(/ /g, "_"), label })) });
  return realFetch(url, opts);
};

const { app } = require("../server");
const db = require("../engine/db");
const limits = require("../engine/limits");
const bodyLimits = require("../engine/bodyLimits");
const scriptLimit = require("../engine/scriptLimit");
const { safeFetch } = require("../engine/netguard");
const { readPage } = require("../engine/siteScan");

let base, server;
test.before(() => new Promise((r) => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); }));
test.after(() => { server.close(); server.closeAllConnections(); });
const post = async (url, body, { token, headers } = {}) => {
  const res = await realFetch(base + url, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, body: JSON.stringify(body) });
  return { status: res.status, headers: res.headers, body: await res.json().catch(() => ({})) };
};
const newUser = async (email) => { const user = await db.createUser({ email, password: "password123", name: "T" }); return { user, token: await db.createSession(user.id) }; };

test("a video host that drops the connection ends that download only", async () => {
  const { user, token } = await newUser("dl@shop.in");
  await db.saveVideoRun("run_dl", user.id, { videoUrl: VIDEO });
  await realFetch(`${base}/api/download?url=${encodeURIComponent(VIDEO)}`, { headers: { authorization: `Bearer ${token}` } }).then((r) => r.arrayBuffer()).catch(() => {});
  await new Promise((r) => setTimeout(r, 100));
  assert.ok((await realFetch(`${base}/api/health`)).status, "the server still answers");
});

test("a website that drops the connection, or never finishes, is an error within the time limit", async () => {
  const zipped = zlib.gzipSync(crypto.randomBytes(100000));
  const site = http.createServer((req, res) => {
    res.writeHead(200, { "content-type": "text/html", "content-encoding": "gzip", "content-length": zipped.length });
    res.write(zipped.subarray(0, 20000));
    if (req.url === "/drop") setTimeout(() => res.destroy(), 30);
  });
  await new Promise((r) => site.listen(0, r));
  const lookup = (h, o, cb) => (o.all ? cb(null, [{ address: "127.0.0.1", family: 4 }]) : cb(null, "127.0.0.1", 4));
  const get = (p) => safeFetch(`http://site.example:${site.address().port}${p}`, { timeoutMs: 400, lookup });
  await assert.rejects(get("/drop"), { code: "ECONNRESET" });
  await assert.rejects(get("/hang"), /timed out/);
  site.closeAllConnections();
  site.close();
});

test("a broken or hostile page is read quickly", () => {
  const { extractProductImageFromHtml } = require("../server");
  for (const piece of ["<meta ", '<img class="product ', "<title ", "<h1>", "<h1><h2>", "<script ", '<script type="application/ld+json">', "<svg", "<", '<meta content="', "<meta a=", "https://", "</body"]) {
    const page = piece.repeat(Math.ceil((2 * 1024 * 1024) / piece.length));
    const from = Date.now();
    readPage(page);
    extractProductImageFromHtml(page, "https://www.amazon.in/x");
    assert.ok(Date.now() - from < 4000, `${piece}: ${Date.now() - from} ms`);
  }
});

test("a normal page still gives its words and its photo", () => {
  const { extractProductImageFromHtml: image } = require("../server");
  const page = `<!doctype html><HTML><head><title>Silk &amp; Co</title><meta content='Sarees "made" > in Pune' name="description"><META property="og:site_name" content="Silk Co">
    <meta property="og:image" content="/share.jpg"><script type="application/ld+json">{"@type":"Thing","name":"Banarasi saree"}</script><style>.a{}</style></head>
    <body class="x"><h2>New <b>in</b></h2><h1>Hand woven</h1><script>if (a<b) {}</script><p>Every saree is woven by hand.</p></body></HTML>`;
  const p = readPage(page);
  assert.equal(p.title, "Silk & Co");
  assert.equal(p.description, 'Sarees "made" > in Pune');
  assert.equal(p.siteName, "Silk Co");
  assert.deepEqual(p.headings, ["New in", "Hand woven"]);
  assert.deepEqual(p.structured, ["Banarasi saree"]);
  assert.match(p.text, /Every saree is woven by hand\./);
  assert.doesNotMatch(p.text, /if \(a/);
  assert.equal(image(page, "https://silk.example/p/1"), "https://silk.example/share.jpg");
  assert.equal(image('<script type="application/ld+json">{"@graph":[{"@type":"Product","image":["https://a.example/1.jpg"]}]}</script>', "https://a.example/"), "https://a.example/1.jpg");
  assert.equal(image('<img src="/logo.png"><img class="main-photo" src="/p.jpg">', "https://a.example/x"), "https://a.example/p.jpg");
  assert.equal(image('<img id="landingImage" data-a-dynamic-image="{&quot;https://m.media-amazon.com/images/I/71an._AC_SX679_.jpg&quot;:[679,679]}">', "https://www.amazon.in/dp/1"), "https://m.media-amazon.com/images/I/71an.jpg");
  assert.equal(image("<p>nothing here</p>", "https://a.example/"), null);
});

test("a big request is read only for someone who is signed in, and never beyond the limit", async () => {
  const big = { title: "x".repeat(1024 * 1024) };
  const refused = await post("/api/projects", big).catch(() => ({ status: 401 })); // the connection may close first
  assert.equal(refused.status, 401);
  assert.equal((await post("/api/auth/login", big).catch(() => ({ status: 401 }))).status, 401, "nor on the login page");
  const { token } = await newUser("big@shop.in");
  assert.equal((await post("/api/projects", { title: "Photos", brief: "b", creativeDNA: { photo: "x".repeat(1024 * 1024) } }, { token })).status, 200);
  assert.equal(bodyLimits.inUse(), 0, "the room is given back");
});

test("password guessing: a few tries, then a wait; the right password clears the count", async () => {
  limits.resetForTests();
  await newUser("guess@shop.in");
  const from = (ip) => ({ headers: { "cf-connecting-ip": ip } });
  const login = (password, ip) => post("/api/auth/login", { email: "guess@shop.in", password }, from(ip));
  for (let i = 0; i < 7; i++) assert.equal((await login(`wrong${i}`, "1.1.1.1")).status, 401);
  assert.equal((await login("password123", "1.1.1.1")).status, 200);
  for (let i = 0; i < 8; i++) assert.equal((await login(`wrong${i}`, "1.1.1.1")).status, 401);
  const stopped = await login("password123", "1.1.1.1");
  assert.equal(stopped.status, 429);
  assert.match(stopped.body.error, /Too many login attempts\. Please wait \d+ minutes/);
  assert.equal((await login("password123", "2.2.2.2")).status, 200, "the owner, somewhere else, still gets in");
});

test("signing up many times from one place is stopped", async () => {
  limits.resetForTests();
  const email = require("../engine/email");
  email.setCustomResendClient({ emails: { send: async () => ({ data: { id: "x" }, error: null }) } });
  const seen = [];
  for (let i = 0; i < 22; i++) seen.push((await post("/api/auth/signup", { email: `many${i}@shop.in`, password: "password123", name: "M" }, { headers: { "cf-connecting-ip": "3.3.3.3" } })).status);
  email.resetCustomResendClient();
  assert.deepEqual([seen.filter((s) => s === 200).length, seen.filter((s) => s === 429).length], [20, 2]);
});

test("the limits themselves can't fill the memory", () => {
  limits.resetForTests();
  for (let i = 0; i < limits.MAX_KEYS + 500; i++) limits.take(`k${i}`, 1, 60000);
  assert.ok(limits.size() <= limits.MAX_KEYS + 1);
  limits.resetForTests();
});

test("a double click makes one video, and both presses get it", async () => {
  const { token } = await newUser("double@shop.in");
  const video = { scenes: ["A baker opens the shop."], businessName: "Loaf", productName: "Bread" };
  const before = started;
  const [a, b] = await Promise.all([post("/api/run", video, { token }), post("/api/run", video, { token })]);
  assert.deepEqual([a.status, b.status], [200, 200], JSON.stringify([a.body, b.body]));
  assert.equal(a.body.runId, b.body.runId);
  assert.equal(started, before + 1);
  assert.notEqual((await post("/api/run", { ...video, brief: "another one" }, { token })).body.runId, a.body.runId);
});

test("a video that started is the user's even when it could not be saved at once", async () => {
  const { token } = await newUser("unsaved@shop.in");
  const other = await newUser("nosy@shop.in");
  const save = db.saveVideoRun;
  db.saveVideoRun = async () => { throw new Error("the database is away"); };
  let run;
  try { run = await post("/api/run", { scenes: ["A florist ties a bunch."], businessName: "Petal", productName: "Roses" }, { token }); } finally { db.saveVideoRun = save; }
  assert.equal(run.status, 200, JSON.stringify(run.body));
  const status = (t) => realFetch(`${base}/api/status/${run.body.runId}`, { headers: { authorization: `Bearer ${t}` } });
  assert.equal((await status(token)).status, 200);
  assert.equal((await status(other.token)).status, 403);
});

test("a day's script writing has a ceiling, changed in the settings; a failure on our side isn't counted", async () => {
  scriptLimit.resetForTests();
  const { token } = await newUser("writer@shop.in");
  process.env.DAILY_SCRIPT_LIMIT = "2";
  try {
    const step = () => post("/api/creative/ai-understanding", { brief: "" }, { token });
    assert.deepEqual([(await step()).status, (await step()).status], [400, 400]);
    const over = await step();
    assert.equal(over.status, 429);
    assert.match(over.body.error, /today's limit for writing scripts/);
    process.env.DAILY_SCRIPT_LIMIT = "";
    assert.equal((await step()).status, 400, "empty: no limit");
  } finally { delete process.env.DAILY_SCRIPT_LIMIT; }
  assert.equal(scriptLimit.dailyScripts(), scriptLimit.DEFAULT_LIMIT);
});

test("sessions are stored as a fingerprint; older ones keep working and are changed on first use", async () => {
  const file = path.join(process.env.DATA_DIR, "sessions.json");
  const read = () => JSON.parse(fs.readFileSync(file, "utf8"));
  const { user, token } = await newUser("session@shop.in");
  const row = read().find((s) => s.userId === user.id);
  assert.ok(!fs.readFileSync(file, "utf8").includes(token));
  assert.equal(await db.getUserBySessionToken(row.token), null, "what is stored can't be used to sign in");
  const old = "a".repeat(64);
  fs.writeFileSync(file, JSON.stringify([...read(), { ...row, token: old }]));
  assert.equal((await db.getUserBySessionToken(old)).id, user.id);
  await db.deleteSession(old);
  await db.deleteSession(token);
  assert.equal(await db.getUserBySessionToken(token), null);
  assert.equal(await db.getUserBySessionToken(old), null);
});

test("every answer carries the browser's safety settings", async () => {
  const h = (await realFetch(`${base}/`, { headers: { "x-forwarded-proto": "https" } })).headers;
  assert.equal(h.get("x-powered-by"), null);
  assert.equal(h.get("x-content-type-options"), "nosniff");
  assert.match(h.get("content-security-policy"), /frame-ancestors 'self'/);
  assert.match(h.get("strict-transport-security"), /max-age/);
  assert.match(h.get("permissions-policy"), /microphone=\(self\)/, "dictation keeps working");
});
