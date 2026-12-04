// Feedback & Issue Reporting: every submission is stored, then emailed to viki@clevertize.com through Resend with
// Reply-To set to the sender. A failed email never loses the report — it is stored and the sender still sees
// success. Screenshots go as attachments, or (if the provider can't take them) the email goes without them and
// says they are on the stored record.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

// keep test users out of data/ — that folder is the app's real local database
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "clevercut-feedback-"));
process.env.RESEND_API_KEY = "re_test_key_for_feedback_tests";

const feedback = require("../engine/feedback");
const email = require("../engine/email");
const { app } = require("../server");
const db = require("../engine/db");

let server, baseUrl, testToken, testUser;

// Small valid 1x1 PNG / JPG base64 for test attachments
const VALID_PNG_B64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const VALID_JPG_B64 = "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=";
const CONTEXT = {
  userName: "Spoofed Name",
  userEmail: "spoofed@example.com",
  brandName: "Kanti Sweets",
  projectName: "Diwali boxes",
  projectId: "proj_123",
  appMode: "Director Mode",
  workflowStage: "idea",
  currentUrl: "https://clevercut.app/studio",
  browser: "Chrome 131",
  device: "1920x1080 (Win32)",
};

// The email provider: what Resend was asked to send, and what it answers
let sent = [];
let resendAnswer = null; // (payload) => { data } | { error } | throws
const mockResend = { emails: { send: async (payload) => { sent.push(payload); return resendAnswer ? resendAnswer(payload) : { data: { id: `em_${sent.length}` } }; } } };

test.before(async () => {
  testUser = await db.createUser({ email: `feedback-tester-${Date.now()}@example.com`, password: "Password123!", name: "Feedback Tester" });
  testToken = await db.createSession(testUser.id);
  await new Promise((resolve) => { server = app.listen(0, () => { baseUrl = `http://127.0.0.1:${server.address().port}`; resolve(); }); });
});
test.after(async () => {
  email.resetCustomResendClient();
  if (server) await new Promise((r) => server.close(r));
});
test.beforeEach(() => {
  feedback.resetRateLimits();
  feedback.resetLastFeedbackEmail();
  email.setCustomResendClient(mockResend);
  sent = [];
  resendAnswer = null;
  delete process.env.FEEDBACK_SIMULATE_FAILURE;
  delete process.env.FEEDBACK_EMAIL_TO;
  delete process.env.FEEDBACK_EMAIL_FROM;
  delete process.env.FEEDBACK_EMAIL_ATTACHMENT_LIMIT_BYTES;
});

const postFeedback = async (body, token = testToken) => {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}/api/feedback`, { method: "POST", headers, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => ({})) };
};
const stored = (id) => db.getFeedbackById(id);
// capture what the server logs (to check a failed send is logged clearly)
async function withLogs(fn) {
  const lines = [];
  const orig = { log: console.log, warn: console.warn, error: console.error };
  for (const k of Object.keys(orig)) console[k] = (...a) => { lines.push(a.join(" ")); };
  try { await fn(); } finally { Object.assign(console, orig); }
  return lines.join("\n");
}

test("feedback goes to viki@clevertize.com by default (FEEDBACK_EMAIL_TO can change it)", () => {
  assert.equal(feedback.getFeedbackRecipient(), "viki@clevertize.com");
  process.env.FEEDBACK_EMAIL_TO = "support@clevertize.com";
  assert.equal(feedback.getFeedbackRecipient(), "support@clevertize.com");
  process.env.FEEDBACK_EMAIL_TO = "not an email";
  assert.equal(feedback.getFeedbackRecipient(), "viki@clevertize.com");
});

test("each of the four categories is stored and emailed, with the sender, the business and the studio mode", async () => {
  for (const category of feedback.ALLOWED_CATEGORIES) {
    sent = [];
    const r = await postFeedback({ category, message: `About ${category}: the opening screen froze.`, context: CONTEXT });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.success, true);
    assert.match(r.body.feedbackId, /^fb_/);

    assert.equal(sent.length, 1);
    const m = sent[0];
    assert.equal(m.to, "viki@clevertize.com");
    assert.equal(m.replyTo, testUser.email, "Reply-To is the person who sent it");
    assert.match(m.subject, new RegExp(category));
    for (const body of [m.text, m.html]) {
      assert.ok(body.includes(category));
      assert.ok(body.includes(`About ${category}: the opening screen froze.`));
      assert.ok(body.includes("Feedback Tester") && body.includes(testUser.email), "the sender's name and email (from their account)");
      assert.ok(!body.includes("spoofed@example.com"), "not the email the browser claimed");
      assert.ok(body.includes("Kanti Sweets"), "the active business");
      assert.ok(body.includes("Director Mode"), "the studio mode");
      assert.ok(body.includes("Diwali boxes") && body.includes("proj_123"));
    }

    const rec = await stored(r.body.feedbackId);
    assert.ok(rec, "stored");
    assert.equal(rec.category, category);
    assert.equal(rec.userId, testUser.id);
    assert.equal(rec.userEmail, testUser.email);
    assert.equal(rec.context.brandName, "Kanti Sweets");
    assert.equal(rec.emailStatus, "sent");
    assert.equal(rec.emailId, "em_1");
  }
});

test("screenshots go as attachments and are stored with the record", async () => {
  const r = await postFeedback({
    category: "Report a Bug",
    message: "See screenshots.",
    context: CONTEXT,
    attachments: [
      { name: "screen one.png", mime: "image/png", data: VALID_PNG_B64 },
      { name: "two.jpg", mime: "image/jpg", data: `data:image/jpeg;base64,${VALID_JPG_B64}` },
    ],
  });
  assert.equal(r.status, 200);
  const m = sent[0];
  assert.equal(m.attachments.length, 2);
  assert.deepEqual(m.attachments.map((a) => [a.filename, a.contentType]), [["screen_one.png", "image/png"], ["two.jpg", "image/jpeg"]]);
  assert.equal(m.attachments[0].content, VALID_PNG_B64);
  assert.match(m.text, /Screenshots: 2/);
  const rec = await stored(r.body.feedbackId);
  assert.equal(rec.attachments.length, 2);
  assert.equal(rec.attachments[1].data, VALID_JPG_B64);
});

test("the maximum (5 screenshots, 10 MB) is sent with the email", async () => {
  const twoMb = Buffer.alloc(2 * 1024 * 1024, 7).toString("base64");
  const attachments = [1, 2, 3, 4, 5].map((i) => ({ name: `shot${i}.png`, mime: "image/png", data: twoMb }));
  const r = await postFeedback({ category: "Report a Bug", message: "Five big screenshots.", context: CONTEXT, attachments });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].attachments.length, 5);
  const encoded = sent[0].attachments.reduce((s, a) => s + a.content.length, 0);
  assert.ok(encoded < feedback.EMAIL_ATTACHMENT_LIMIT_BYTES, `${encoded} encoded bytes is under the provider limit`);
  assert.equal((await stored(r.body.feedbackId)).emailStatus, "sent");
});

test("screenshots too big for the provider: the email goes without them and says they are on the stored record", async () => {
  process.env.FEEDBACK_EMAIL_ATTACHMENT_LIMIT_BYTES = "10"; // stand-in for a provider limit (the test PNG is ~96 bytes encoded)
  const r = await postFeedback({ category: "AI Output Feedback", message: "Too big to attach.", context: CONTEXT, attachments: [{ name: "a.png", mime: "image/png", data: VALID_PNG_B64 }] });
  assert.equal(r.status, 200);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].attachments, undefined);
  assert.match(sent[0].text, /1 screenshot was too large to email, so it isn't attached here: it is saved with the stored feedback record fb_/);
  const rec = await stored(r.body.feedbackId);
  assert.equal(rec.emailStatus, "sent_without_attachments");
  assert.equal(rec.attachments.length, 1, "the screenshot is on the stored record");
});

test("the provider refuses the email with screenshots: it is sent again without them", async () => {
  resendAnswer = (p) => (p.attachments ? { error: { statusCode: 422, message: "Attachments exceed the size limit" } } : { data: { id: "em_plain" } });
  const r = await postFeedback({ category: "Feature Request", message: "With a screenshot.", context: CONTEXT, attachments: [{ name: "a.png", mime: "image/png", data: VALID_PNG_B64 }] });
  assert.equal(r.status, 200);
  assert.equal(sent.length, 2);
  assert.ok(sent[0].attachments && !sent[1].attachments);
  assert.match(sent[1].text, /couldn't be sent by email/);
  const rec = await stored(r.body.feedbackId);
  assert.equal(rec.emailStatus, "sent_without_attachments");
  assert.equal(rec.emailId, "em_plain");
});

test("Resend fails: the feedback is still stored, the sender still sees success, and the failure is logged", async () => {
  for (const answer of [
    () => ({ error: { statusCode: 403, name: "validation_error", message: "You can only send testing emails to your own email address" } }),
    () => { throw new Error("socket hang up"); },
  ]) {
    resendAnswer = answer;
    let r;
    const logs = await withLogs(async () => { r = await postFeedback({ category: "Report a Bug", message: "The email will fail.", context: CONTEXT }); });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.success, true);
    const rec = await stored(r.body.feedbackId);
    assert.ok(rec, "stored even though the email failed");
    assert.equal(rec.message, "The email will fail.");
    assert.equal(rec.emailStatus, "failed");
    assert.ok(rec.emailError);
    assert.match(logs, /EMAIL NOT SENT to viki@clevertize\.com/);
  }
});

test("no Resend key, or the simulated failure switch: still stored, still success", async () => {
  email.resetCustomResendClient();
  const key = process.env.RESEND_API_KEY;
  delete process.env.RESEND_API_KEY;
  try {
    const r = await postFeedback({ category: "General Feedback", message: "No key configured.", context: CONTEXT });
    assert.equal(r.status, 200);
    const rec = await stored(r.body.feedbackId);
    assert.equal(rec.emailStatus, "failed");
    assert.match(rec.emailError, /RESEND_API_KEY is not configured/);
  } finally {
    process.env.RESEND_API_KEY = key;
    email.setCustomResendClient(mockResend);
  }
  process.env.FEEDBACK_SIMULATE_FAILURE = "true";
  const r2 = await postFeedback({ category: "General Feedback", message: "Simulated.", context: CONTEXT });
  assert.equal(r2.status, 200);
  assert.equal(sent.length, 0);
  assert.equal((await stored(r2.body.feedbackId)).emailStatus, "failed");
});

test("if the feedback can't be stored but the email goes, it's still a success; neither is an error", async () => {
  const realSave = db.saveFeedback;
  db.saveFeedback = async () => { throw new Error("disk full"); };
  try {
    const ok = await postFeedback({ category: "Report a Bug", message: "Storage down.", context: CONTEXT });
    assert.equal(ok.status, 200);
    assert.equal(sent.length, 1);
    resendAnswer = () => ({ error: { statusCode: 500, message: "down" } });
    const lost = await postFeedback({ category: "Report a Bug", message: "Both down.", context: CONTEXT });
    assert.equal(lost.status, 500);
    assert.match(lost.body.error, /Unable to send your feedback/);
  } finally {
    db.saveFeedback = realSave;
  }
});

test("invalid submissions are refused with 400 before anything is stored or sent", async () => {
  const cases = [
    [{ category: "Report a Bug", message: "   " }, /Message is required/],
    [{ category: "Nope", message: "x" }, /Invalid feedback category/],
    [{ category: "Report a Bug", message: "x", attachments: [1, 2, 3, 4, 5, 6].map((i) => ({ name: `${i}.png`, mime: "image/png", data: VALID_PNG_B64 })) }, /Maximum of 5/],
    [{ category: "Report a Bug", message: "x", attachments: [{ name: "big.png", mime: "image/png", data: Buffer.alloc(5 * 1024 * 1024 + 10).toString("base64") }] }, /too large/],
    [{ category: "Report a Bug", message: "x", attachments: [{ name: "a.pdf", mime: "application/pdf", data: VALID_PNG_B64 }] }, /unsupported file type/],
    [{ category: "Report a Bug", message: "x", attachments: [1, 2, 3].map((i) => ({ name: `${i}.png`, mime: "image/png", data: Buffer.alloc(4 * 1024 * 1024).toString("base64") })) }, /exceeds the 10 MB limit/],
  ];
  for (const [body, re] of cases) {
    feedback.resetRateLimits();
    const r = await postFeedback(body);
    assert.equal(r.status, 400, JSON.stringify(body).slice(0, 80));
    assert.match(r.body.error, re);
  }
  assert.equal(sent.length, 0);
});

test("rate limit: more than 5 submissions a minute are refused", async () => {
  for (let i = 0; i < 5; i++) assert.equal((await postFeedback({ category: "General Feedback", message: `#${i}` })).status, 200);
  const r = await postFeedback({ category: "General Feedback", message: "#6" });
  assert.equal(r.status, 429);
});

test("signed-out requests are refused", async () => {
  const r = await postFeedback({ category: "General Feedback", message: "x" }, null);
  assert.equal(r.status, 401);
});

test("deleting an account deletes its stored feedback (it holds the person's name and email)", async () => {
  const u = await db.createUser({ email: `fb-delete-${Date.now()}@example.com`, password: "Password123!", name: "Leaving" });
  const t = await db.createSession(u.id);
  const r = await postFeedback({ category: "General Feedback", message: "Bye." }, t);
  assert.ok(await stored(r.body.feedbackId));
  await db.deleteUser(u.id);
  assert.equal(await stored(r.body.feedbackId), null);
});

test("FormSubmit is gone; the deploy config emails viki@clevertize.com through Resend", () => {
  const src = fs.readFileSync(path.join(__dirname, "../engine/feedback.js"), "utf8");
  assert.ok(!/formsubmit/i.test(src));
  const yaml = fs.readFileSync(path.join(__dirname, "../render.yaml"), "utf8");
  assert.ok(!yaml.includes("FEEDBACK_FORM_ENDPOINT") && !/formsubmit/i.test(yaml));
  assert.ok(/FEEDBACK_EMAIL_TO\s*\n\s*value: viki@clevertize\.com/.test(yaml.replace(/\r\n/g, "\n")));
  assert.ok(yaml.includes("RESEND_API_KEY"));
  for (const k of ["SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS"]) assert.ok(!yaml.includes(k));
});

test("the Postgres table is proposed, not created: additive DDL that ensurePgTables doesn't run", () => {
  assert.match(db.FEEDBACK_TABLE_SQL, /^CREATE TABLE IF NOT EXISTS feedback_submissions/);
  assert.match(db.FEEDBACK_TABLE_SQL, /ENABLE ROW LEVEL SECURITY/);
  const src = fs.readFileSync(path.join(__dirname, "../engine/db.js"), "utf8");
  const ensure = src.slice(src.indexOf("async function ensurePgTables"), src.indexOf("// FILE-BASED STORAGE HELPERS"));
  assert.ok(!ensure.includes("feedback_submissions"), "not created automatically");
});
