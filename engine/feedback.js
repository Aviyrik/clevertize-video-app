// Feedback & Issue Reporting
// Every submission is stored first (engine/db.js saveFeedback), then emailed to the CleverCut team through Resend
// (engine/email.js), with Reply-To set to the person who sent it. A failed email never loses the report: it is
// still stored, the sender still sees success, and the failure is logged. Screenshots go with the email when the
// provider can take them; otherwise the email goes without them and says they are on the stored record.

const crypto = require("crypto");
const db = require("./db");
const email = require("./email");

const ALLOWED_CATEGORIES = [
  "Report a Bug",
  "AI Output Feedback",
  "Feature Request",
  "General Feedback",
];

const MAX_MESSAGE_LENGTH = 5000;
const MAX_ATTACHMENTS = 5;
const MAX_ATTACHMENT_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB per screenshot
const MAX_COMBINED_ATTACHMENTS_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB combined
const ALLOWED_MIME_TYPES = /^image\/(png|jpeg|jpg)$/i;

const DEFAULT_FEEDBACK_TO = "viki@clevertize.com";
// Resend accepts up to 40 MB per email, attachments counted after base64 encoding. Kept below that, with room
// for the message itself. The form's own limit (10 MB of screenshots, ~13.4 MB encoded) is well inside it.
const EMAIL_ATTACHMENT_LIMIT_BYTES = 38 * 1024 * 1024;

// In-memory rate limiting: 5 submissions per 60 seconds per user / IP
const rateLimitMap = new Map();
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 5;

// The last email this module asked the provider to send (for tests and inspection)
let lastFeedbackEmail = null;
const getLastFeedbackEmail = () => lastFeedbackEmail;
const resetLastFeedbackEmail = () => { lastFeedbackEmail = null; };

function checkRateLimit(key = "anonymous") {
  const now = Date.now();
  const timestamps = rateLimitMap.get(key) || [];
  const validTimestamps = timestamps.filter((t) => now - t < RATE_LIMIT_WINDOW_MS);

  if (validTimestamps.length >= RATE_LIMIT_MAX_REQUESTS) {
    const oldest = validTimestamps[0];
    const retryAfterSeconds = Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - now) / 1000);
    rateLimitMap.set(key, validTimestamps);
    return { allowed: false, retryAfterSeconds: Math.max(1, retryAfterSeconds) };
  }

  validTimestamps.push(now);
  rateLimitMap.set(key, validTimestamps);
  return { allowed: true, retryAfterSeconds: 0 };
}

function resetRateLimits() {
  rateLimitMap.clear();
}

/** Where feedback is emailed (FEEDBACK_EMAIL_TO, else the team inbox). */
function getFeedbackRecipient() {
  const to = (process.env.FEEDBACK_EMAIL_TO || "").trim();
  return email.isValidEmail(to) ? to : DEFAULT_FEEDBACK_TO;
}

/** The sender for feedback email: FEEDBACK_EMAIL_FROM, else the app's usual sender (AUTH_EMAIL_FROM). */
function getFeedbackSender() {
  return (process.env.FEEDBACK_EMAIL_FROM || "").trim() || email.getSenderAddress();
}

/**
 * Validate incoming feedback payload
 */
function validateFeedbackPayload(body = {}) {
  const category = (body.category || "").trim();
  if (!ALLOWED_CATEGORIES.includes(category)) {
    throw new Error(
      `Invalid feedback category. Must be one of: ${ALLOWED_CATEGORIES.join(", ")}`
    );
  }

  const message = (body.message || "").trim();
  if (!message) {
    throw new Error("Message is required and cannot be empty.");
  }
  if (message.length > MAX_MESSAGE_LENGTH) {
    throw new Error(`Message exceeds maximum limit of ${MAX_MESSAGE_LENGTH} characters.`);
  }

  const rawAttachments = Array.isArray(body.attachments) ? body.attachments : [];
  if (rawAttachments.length > MAX_ATTACHMENTS) {
    throw new Error(`Maximum of ${MAX_ATTACHMENTS} screenshot attachments allowed.`);
  }

  const validatedAttachments = [];
  let totalAttachmentBytes = 0;

  for (let i = 0; i < rawAttachments.length; i++) {
    const att = rawAttachments[i];
    if (!att || typeof att !== "object") {
      throw new Error(`Attachment #${i + 1} is invalid.`);
    }

    const name = (att.name || `screenshot_${i + 1}.png`).replace(/[^\w.-]/g, "_");
    const mime = (att.mime || "").toLowerCase();

    if (!ALLOWED_MIME_TYPES.test(mime)) {
      throw new Error(
        `Attachment "${name}" has unsupported file type (${mime || "unknown"}). Only PNG, JPG, and JPEG are supported.`
      );
    }

    let b64Data = att.data || "";
    // Strip data URL header if present (e.g. data:image/png;base64,...)
    if (b64Data.includes(";base64,")) {
      b64Data = b64Data.split(";base64,")[1];
    }

    if (!b64Data) {
      throw new Error(`Attachment "${name}" does not contain valid image data.`);
    }

    const byteLength = Buffer.byteLength(b64Data, "base64");
    if (byteLength > MAX_ATTACHMENT_SIZE_BYTES) {
      throw new Error(
        `Attachment "${name}" is too large (${(byteLength / (1024 * 1024)).toFixed(2)} MB). Maximum allowed size is 5 MB per screenshot.`
      );
    }

    totalAttachmentBytes += byteLength;
    if (totalAttachmentBytes > MAX_COMBINED_ATTACHMENTS_SIZE_BYTES) {
      throw new Error(
        `Total combined size of attachments (${(totalAttachmentBytes / (1024 * 1024)).toFixed(2)} MB) exceeds the 10 MB limit.`
      );
    }

    validatedAttachments.push({
      name,
      mime: mime === "image/jpg" ? "image/jpeg" : mime,
      data: b64Data,
      size: byteLength,
    });
  }

  return {
    category,
    message,
    attachments: validatedAttachments,
    context: body.context && typeof body.context === "object" ? body.context : {},
  };
}

const str = (v, max = 500) => String(v == null ? "" : v).trim().slice(0, max);
const orDash = (v) => (str(v) && !/^n\/?a$/i.test(str(v)) ? str(v) : "—");

/**
 * What the email says. The sender's name and email come from their account (not from the form), the rest from
 * the context the form collects: the active business, the studio mode and stage, the project and the page.
 */
function formatFeedbackContent({ id, category, message, context = {}, user = {}, attachments = [], attachmentsNote = "" }) {
  const userName = str(user.name) || str(context.userName) || "Unknown user";
  const userEmail = str(user.email) || str(context.userEmail) || "";
  const business = orDash(context.brandName || context.brand || context.businessName);
  const studioMode = orDash(context.appMode || context.applicationMode || context.studioMode);
  const stage = orDash(context.workflowStage || context.stage);
  const project = orDash(context.projectName || context.project);
  const projectId = orDash(context.projectId);
  const submitted = str(context.submissionDate) || new Date().toISOString();

  const subject = `[CleverCut Feedback] ${category} — ${business !== "—" ? business : userName}`;
  const rows = [
    ["Category", category],
    ["From", userEmail ? `${userName} <${userEmail}>` : userName],
    ["Active business", business],
    ["Studio mode", studioMode],
    ["Stage", stage],
    ["Project", projectId !== "—" ? `${project} (${projectId})` : project],
    ["Page", orDash(context.currentUrl || context.url)],
    ["Browser", orDash(context.browser)],
    ["Device", orDash(context.device)],
    ["Submitted", submitted],
    ["Screenshots", attachments.length ? `${attachments.length} (${(attachments.reduce((s, a) => s + (a.size || 0), 0) / (1024 * 1024)).toFixed(2)} MB)` : "None"],
    ["Feedback ID", id || "—"],
  ];

  const text = [
    `CleverCut feedback — ${category}`,
    "",
    ...rows.map(([k, v]) => `${k}: ${v}`),
    "",
    "Message:",
    message,
    ...(attachmentsNote ? ["", attachmentsNote] : []),
    "",
    userEmail ? `Reply to this email to answer ${userName} directly.` : "",
  ].join("\n");

  const esc = email.escapeHtml;
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(subject)}</title></head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1a1a18; margin: 0; padding: 24px; background: #f6f6f2;">
  <div style="max-width: 640px; margin: 0 auto; background: #ffffff; border: 1px solid #e3e3dc; border-radius: 12px; padding: 24px;">
    <p style="margin: 0 0 4px; font-size: 13px; color: #6b6b63;">CleverCut feedback</p>
    <h1 style="margin: 0 0 16px; font-size: 20px;">${esc(category)}</h1>
    <table style="border-collapse: collapse; width: 100%; font-size: 14px;">
      ${rows.map(([k, v]) => `<tr><td style="padding: 6px 12px 6px 0; color: #6b6b63; vertical-align: top; white-space: nowrap;">${esc(k)}</td><td style="padding: 6px 0;">${esc(String(v))}</td></tr>`).join("")}
    </table>
    <h2 style="margin: 20px 0 8px; font-size: 15px;">Message</h2>
    <div style="white-space: pre-wrap; font-size: 14px; line-height: 1.55; padding: 12px 14px; background: #f6f6f2; border-radius: 8px;">${esc(message)}</div>
    ${attachmentsNote ? `<p style="margin: 16px 0 0; font-size: 13px; color: #8a5a00;">${esc(attachmentsNote)}</p>` : ""}
    ${userEmail ? `<p style="margin: 16px 0 0; font-size: 13px; color: #6b6b63;">Reply to this email to answer ${esc(userName)} directly.</p>` : ""}
  </div>
</body></html>`;

  return { subject, text, html, userName, userEmail, business, studioMode, stage };
}

/**
 * Sanitize error message to prevent leaking any tokens or endpoints
 */
function sanitizeErrorMessage(errMsg = "") {
  return email.sanitizeErrorMessage(String(errMsg || "")).replace(/authorization:\s*['"]?[^'"\s&]+['"]?/gi, "authorization:[REDACTED]");
}

/**
 * Email one stored submission. Returns { status: 'sent' | 'sent_without_attachments' | 'failed', id?, error? }.
 * Screenshots go as attachments when they fit what the provider accepts; if they don't, or the provider rejects
 * the email with them, it goes without them and says they are on the stored record.
 */
async function emailFeedback({ id, category, message, attachments = [], context = {}, user = {} }) {
  const to = getFeedbackRecipient();
  const from = getFeedbackSender();
  const replyTo = email.isValidEmail(user.email) ? user.email : undefined;
  const encodedBytes = attachments.reduce((s, a) => s + Buffer.byteLength(a.data || "", "utf8"), 0);
  const one = attachments.length === 1;
  // why: [singular, plural], e.g. ["was too large to email", "were too large to email"]
  const savedNote = (why) => `${attachments.length} screenshot${one ? "" : "s"} ${one ? why[0] : why[1]}, so ${attachments.length === 1 ? "it isn't" : "they aren't"} attached here: ${attachments.length === 1 ? "it is" : "they are"} saved with the stored feedback record ${id}.`;

  const send = async (withAttachments, note) => {
    const content = formatFeedbackContent({ id, category, message, context, user, attachments, attachmentsNote: note });
    const payload = {
      to, from, replyTo, subject: content.subject, text: content.text, html: content.html,
      attachments: withAttachments ? attachments.map((a) => ({ filename: a.name, content: a.data, contentType: a.mime })) : undefined,
    };
    lastFeedbackEmail = { to, from, replyTo, subject: content.subject, text: content.text, html: content.html, attachmentCount: withAttachments ? attachments.length : 0, note: note || "" };
    return email.sendEmail(payload);
  };

  if (!attachments.length) {
    const r = await send(false, "");
    return r.success ? { status: "sent", id: r.id } : { status: "failed", error: r.error };
  }
  // FEEDBACK_EMAIL_ATTACHMENT_LIMIT_BYTES: a lower limit, for a provider plan that accepts less
  const limit = Number(process.env.FEEDBACK_EMAIL_ATTACHMENT_LIMIT_BYTES) || EMAIL_ATTACHMENT_LIMIT_BYTES;
  if (encodedBytes > limit) {
    console.warn(`[feedback] ${id}: screenshots are ${(encodedBytes / (1024 * 1024)).toFixed(1)} MB encoded, over the email limit — sending without them`);
    const r = await send(false, savedNote(["was too large to email", "were too large to email"]));
    return r.success ? { status: "sent_without_attachments", id: r.id } : { status: "failed", error: r.error };
  }
  const first = await send(true, "");
  if (first.success) return { status: "sent", id: first.id };
  // the provider refused the email with the screenshots: send it without them rather than not at all
  console.warn(`[feedback] ${id}: email with screenshots was refused (${first.error}) — sending it without them`);
  const second = await send(false, savedNote(["couldn't be sent by email", "couldn't be sent by email"]));
  return second.success
    ? { status: "sent_without_attachments", id: second.id, error: first.error }
    : { status: "failed", error: second.error || first.error };
}

/**
 * Store, then email. Returns { id, stored: 'postgres' | 'file' | null, email: { status, id?, error? } }.
 * Throws only when the submission could neither be stored nor emailed.
 */
async function submitFeedback({ category, message, attachments = [], context = {}, user = {} }) {
  const id = `fb_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
  let stored = null;
  try {
    stored = (await db.saveFeedback({
      id,
      userId: user.id || null,
      userName: str(user.name) || null,
      userEmail: str(user.email) || null,
      category,
      message,
      context,
      attachments,
    })).stored;
  } catch (err) {
    console.error(`[feedback] ${id}: could not be stored: ${sanitizeErrorMessage(err.message)}`);
  }

  let sent;
  if (process.env.FEEDBACK_SIMULATE_FAILURE === "true") {
    sent = { status: "failed", error: "Simulated email failure (FEEDBACK_SIMULATE_FAILURE)" };
  } else {
    try {
      sent = await emailFeedback({ id, category, message, attachments, context, user });
    } catch (err) {
      sent = { status: "failed", error: sanitizeErrorMessage(err.message) };
    }
  }

  if (sent.status === "failed") {
    console.error(`[feedback] ${id}: EMAIL NOT SENT to ${getFeedbackRecipient()} — ${sanitizeErrorMessage(sent.error)}${stored ? ` (the submission is stored: ${stored})` : ""}`);
  } else {
    console.log(`[feedback] ${id}: emailed to ${getFeedbackRecipient()} (${sent.status}, ${sent.id})${stored ? `; stored: ${stored}` : ""}`);
  }
  if (stored) {
    try {
      await db.updateFeedbackEmail(id, { emailStatus: sent.status, emailId: sent.id || null, emailError: sent.error ? sanitizeErrorMessage(sent.error) : null }, stored);
    } catch (err) {
      console.error(`[feedback] ${id}: could not record the email status: ${err.message}`);
    }
  }
  if (!stored && sent.status === "failed") {
    throw Object.assign(new Error("Feedback could not be stored or emailed."), { code: "FEEDBACK_LOST" });
  }
  return { id, stored, email: sent };
}

module.exports = {
  ALLOWED_CATEGORIES,
  MAX_MESSAGE_LENGTH,
  MAX_ATTACHMENTS,
  MAX_ATTACHMENT_SIZE_BYTES,
  MAX_COMBINED_ATTACHMENTS_SIZE_BYTES,
  EMAIL_ATTACHMENT_LIMIT_BYTES,
  DEFAULT_FEEDBACK_TO,
  getFeedbackRecipient,
  getFeedbackSender,
  validateFeedbackPayload,
  formatFeedbackContent,
  sanitizeErrorMessage,
  checkRateLimit,
  resetRateLimits,
  emailFeedback,
  submitFeedback,
  getLastFeedbackEmail,
  resetLastFeedbackEmail,
};
