// Thin wrapper over the Anthropic Messages API (no SDK, Node 18+ fetch).
// Failures become ProviderErrors (engine/publicErrors.js) that say what went wrong — credits, quota, rate limit,
// timeout, unreadable answer… — and every one is reported to engine/providerAlerts.js, which logs it in full and
// tells the team. The error's message is for the server log only; users get plain language from publicErrors.
const { providerError, classifyProviderFailure } = require("./publicErrors");
const alerts = require("./providerAlerts");
const usageLog = require("./usageLog");
const models = require("./models");

const API_URL = "https://api.anthropic.com/v1/messages";

function config(stage) {
  return {
    key: process.env.ANTHROPIC_API_KEY,
    model: models.modelFor(stage),
    thinkingBudget: parseInt(process.env.ANTHROPIC_THINKING_BUDGET || "0", 10),
  };
}

function fail(fields) {
  alerts.reportProviderIssue({ provider: "script", operation: "messages", ...fields });
  const detail = [fields.httpStatus && `HTTP ${fields.httpStatus}`, fields.type, fields.message].filter(Boolean).join(" ");
  return providerError(`Anthropic ${fields.kind}: ${detail}`, {
    provider: "script",
    kind: fields.kind,
    httpStatus: fields.httpStatus || null,
    type: fields.type || null,
    providerMessage: fields.message || "",
    requestId: fields.requestId || null,
    operation: "messages",
    cause: fields.cause,
  });
}

/**
 * The reply reached max_tokens and stops in the middle, so it can't be read. Asking again would cost the same and most
 * likely end the same way: every stage stops here and says so, instead of retrying or reporting an empty answer.
 */
function truncatedError(what = "The answer") {
  return Object.assign(new Error(`${what} came back too long and got cut off. Nothing you entered is lost. Please try again.`), { status: 422, code: "REPLY_TRUNCATED" });
}
const isTruncated = (e) => Boolean(e && e.code === "REPLY_TRUNCATED");
/** A stage's answer was read and refused, in words written for the user: never retried, replaced or reworded on the way up. */
const isFinalAnswerError = (e) => isTruncated(e) || Boolean(e && e.code === "LANGUAGE_CHECK_FAILED");

/**
 * Call Claude and return the joined text blocks.
 * opts: { stage, what, system, content, maxTokens, thinking (bool), tools }
 * stage picks the model (engine/models.js) and names the step in the usage log (engine/usageLog.js); what names the answer in an error the user sees
 * ("The openings"); neither is sent to the model.
 * Throws truncatedError when the reply was cut off at maxTokens before its closing marker.
 * If the model rejects extended thinking, retries once without it.
 */
async function callClaude({ stage, what, system, content, maxTokens = 16000, thinking = true, tools }) {
  const { key, model, thinkingBudget } = config(stage);
  if (!key) {
    // Log the operator detail; show users a plain message (never config/env names).
    console.error("[config] ANTHROPIC_API_KEY is missing in .env");
    alerts.reportProviderIssue({ provider: "script", kind: "config", operation: "messages", message: "ANTHROPIC_API_KEY is not set on the server" });
    const err = new Error("CleverCut's script writer isn't available right now. Please try again in a few minutes.");
    err.configMissing = "ANTHROPIC_API_KEY";
    throw err;
  }

  const limit = models.tokenLimit(model, maxTokens);
  const body = {
    model,
    max_tokens: limit,
    system,
    messages: [{ role: "user", content }],
  };
  if (tools) body.tools = tools;
  if (thinking && thinkingBudget > 0) {
    body.thinking = { type: "enabled", budget_tokens: Math.min(thinkingBudget, limit - 2000) };
  } else if (models.thinkingOff(model)) {
    body.thinking = models.thinkingOff(model);
  }

  let r;
  try {
    r = await fetch(API_URL, {
      method: "POST",
      headers: {
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(290000),
    });
  } catch (e) {
    const timedOut = e && (e.name === "TimeoutError" || e.name === "AbortError");
    throw fail({ kind: timedOut ? "timeout" : "network", message: `${e && e.name}: ${e && e.message}${e && e.cause && e.cause.code ? ` (${e.cause.code})` : ""}`, cause: e });
  }
  const requestId = r.headers.get("request-id") || r.headers.get("x-request-id") || null;
  const raw = await r.text().catch(() => "");
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw fail({ kind: r.ok ? "malformed" : classifyProviderFailure({ httpStatus: r.status, message: raw }), httpStatus: r.status, requestId, message: `non-JSON response: ${raw.slice(0, 300)}`, raw });
  }

  if (data && data.error) {
    const msg = data.error.message || JSON.stringify(data.error);
    if (body.thinking && body.thinking.type === "enabled" && /thinking/i.test(msg)) {
      console.warn(`[claude] model rejected extended thinking (${msg}) — retrying without it`);
      return callClaude({ stage, what, system, content, maxTokens, thinking: false, tools });
    }
    const type = data.error.type || null;
    throw fail({ kind: classifyProviderFailure({ httpStatus: r.status, type, message: msg }), httpStatus: r.status, type, requestId, message: msg, raw: data });
  }
  if (!r.ok || !data || !Array.isArray(data.content)) {
    throw fail({ kind: r.ok ? "malformed" : classifyProviderFailure({ httpStatus: r.status }), httpStatus: r.status, requestId, message: `unexpected response shape (no content): ${raw.slice(0, 300)}`, raw });
  }
  alerts.markProviderHealthy("script");
  const text = data.content.filter((b) => b.type === "text").map((b) => b.text).join("\n");
  usageLog.record({ stage, model: data.model || model, usage: data.usage, stopReason: data.stop_reason, maxTokens: limit, text });
  // cut off after the closing marker is still a whole answer
  if (data.stop_reason === "max_tokens" && !text.includes("@@END@@")) throw truncatedError(what);
  return text;
}

module.exports = { callClaude, truncatedError, isTruncated, isFinalAnswerError };
