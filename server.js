const express = require("express");
require("./engine/asyncRoutes"); // a failed async route answers with an error instead of stopping the server
const path = require("path");
const fs = require("fs");
const appRoutes = require("./src/utils/appRoutes.js");
const { Readable, pipeline } = require("stream");
require("dotenv").config();

const { callClaude } = require("./engine/claude");
const crypto = require("crypto");
const { buildSystem, buildUserContent, stageInstruction, buildRepairContent, festivalOf, HOOKS_PULLED } = require("./engine/prompt");
const { parseOutput, sceneForGeneration, inSceneTextOf, parseJSONBlock } = require("./engine/parse");
const { runGate } = require("./engine/gate");
const { getFestivals, todayIST } = require("./engine/festivals");
const store = require("./engine/store");
const magnific = require("./engine/magnific");
const videoStore = require("./engine/videoStore"); // legacy Supabase copies: only recognised now, no new ones
const renderLimit = require("./engine/renderLimit"); // videos per user per day
const admin = require("./engine/admin"); // the admin page's API, for ADMIN_EMAILS only
const settings = require("./engine/settings"); // limits, credits and prices, as set on the admin page
const credits = require("./engine/credits"); // what a video costs a user (on unless CREDITS_ENABLED=false)
const videoStorage = require("./engine/videoStorage"); // our copy of every video (R2), signed URLs only
const { extractSceneParts, compileShotSpecification, compileShotPrompt } = require("./engine/compiler");
const creative = require("./engine/creative");
const db = require("./engine/db");
const bodyLimits = require("./engine/bodyLimits"); // how much a request may send, and who may send a lot
const limits = require("./engine/limits"); // how often logging in, signing up and similar may be tried
const scriptLimit = require("./engine/scriptLimit"); // AI writing per person per day
const netguard = require("./engine/netguard"); // called as netguard.safeFetch so tests can point it at a local server
const htmlScan = require("./engine/htmlScan"); // reads tags from a page in one pass
const siteScan = require("./engine/siteScan"); // the website scan's rules: what is a failure, what came from the page
const googleAuth = require("./engine/googleAuth"); // Continue with Google (server-side: holds the client secret)
// Every failure a user can see goes through publicErrors: the full error is logged, the user gets plain language.
// providerAlerts makes provider outages (credits, quota, rate limits…) loud for the team.
const publicErrors = require("./engine/publicErrors");
const providerAlerts = require("./engine/providerAlerts");
const { isDisallowedUrl } = netguard;
const feedback = require("./engine/feedback");
const emailService = require("./engine/email");
const understandingSpine = require("./engine/understandingSpine");
const guardrails = require("./engine/guardrails");
const guardrailsSpine = require("./engine/guardrailsSpine");
const eventContextUtil = require("./engine/eventContext");
// The three stage spines: Brief → brief.json → Creative → concept.json → Script & Storyboard → script.json
const briefSpine = require("./engine/spines/briefSpine");
const creativeSpine = require("./engine/spines/creativeSpine");
const scriptSpine = require("./engine/spines/scriptSpine");
const spineContracts = require("./engine/spines/contracts");

// brief.json rides on the approved understanding (the polished brief the user approves at Checkpoint 1).
// brief_basis records which version of the polished brief it was built from, so an edit at the checkpoint
// makes the Brief Spine rebuild it (B-M9) before the Creative Spine reads it.
const BRIEF_BASIS_FIELDS = ["business_understanding", "campaign_objective", "target_audience", "core_communication", "occasion_context", "creative_guardrails", "creative_opportunity", "assumptions"];
// Brief Spine v2: the funnel stage + KPI confirmed at Checkpoint 1, and the new Brief-screen fields the understanding
// was made from. Counted only when the understanding has them, so a project made before them keeps its basis (and
// its brief.json) instead of rebuilding on reopen.
const BRIEF_BASIS_V2_FIELDS = ["objective_stage", "primary_kpi", "source_inputs_hash"];
function briefBasis(u) {
  const core = {};
  for (const k of BRIEF_BASIS_FIELDS) core[k] = u ? u[k] : null;
  for (const k of BRIEF_BASIS_V2_FIELDS) if (u && u[k] !== undefined) core[k] = u[k];
  return crypto.createHash("sha1").update(JSON.stringify(core)).digest("hex").slice(0, 16);
}
function polishedView(u) {
  if (!u) return null;
  const view = {};
  for (const k of [...BRIEF_BASIS_FIELDS, "missing_information", "objective_stage", "primary_kpi"]) if (u[k] !== undefined) view[k] = u[k];
  return view;
}

// Brief Spine: the dashboard's fields + the polished brief + Do's and Don'ts + occasion → brief.json
// userId: the account asking. Its own approved scripts for this business are its previous campaigns, never anyone else's.
async function buildBriefJson({ form = {}, understanding = null, creativeGuardrails = null, eventContext = null, userId = null }) {
  // brief.json is built from the inputs the approved understanding was made from (B-M9), whichever request asks
  const stored = understanding && understanding.source_inputs && typeof understanding.source_inputs === "object" ? understanding.source_inputs : null;
  // "Who should watch it?" as the user answered it (blank stays blank: the Brief Spine infers it from the brand's
  // audience), never the AI's own audience text that a request carries as targetAudience when the field was blank
  const recorded = stored ? { ...stored, ...(typeof stored.videoAudience === "string" ? { targetAudience: stored.videoAudience } : {}) } : null;
  const inputs = briefSpine.buildBriefInputs({
    form: recorded ? { ...form, ...recorded } : form,
    understanding: polishedView(understanding),
    creativeGuardrails: guardrails.normalizeCreativeGuardrails(creativeGuardrails),
    guardrailAnalysis: (understanding && understanding.guardrail_analysis) || null,
    eventContext: eventContextUtil.hasActiveEventContext(eventContext) ? eventContext : null,
    festivals: await getFestivals().catch(() => null),
    research: form.research || null,
    previousCampaigns: store.previousFor(userId, form.businessName || "", form.town || ""),
  });
  try {
    return (await briefSpine.runBriefSpine(inputs, { today: todayIST() })).brief;
  } catch (e) {
    if (e.code === "BRIEF_OFF_LIMITS" || process.env.NODE_ENV === "production") throw e;
    console.warn("[brief spine] fallback brief.json (model unavailable):", e.message);
    return briefSpine.fallbackBrief(inputs, { today: todayIST() });
  }
}

// brief.json is the Brief Spine's Section 7 output, produced after Checkpoint 1. The studio never shows it, so the
// Understanding step doesn't wait for it: it starts in the background as soon as the polished brief exists and the
// first creative stage picks it up (usually finished by the time the user has read and approved the checkpoint).
// An edit at the checkpoint changes the polished brief's basis, so that brief is built again from the edited one.
// In memory only: after a restart, or on another instance, the stage simply builds it (with its own retry).
const pendingBriefs = new Map(); // `${userId}|${basis}` → { at, promise }
const PENDING_BRIEF_TTL_MS = 2 * 60 * 60 * 1000;
const PENDING_BRIEF_MAX = 200;
const pendingBriefKey = (userId, u) => `${userId}|${briefBasis(u)}`;
function startBriefJson(key, args) {
  const now = Date.now();
  for (const [k, v] of pendingBriefs) if (now - v.at > PENDING_BRIEF_TTL_MS) pendingBriefs.delete(k);
  while (pendingBriefs.size >= PENDING_BRIEF_MAX) pendingBriefs.delete(pendingBriefs.keys().next().value);
  const promise = buildBriefJson(args).then((brief) => {
    console.log(`[brief spine] brief.json ready in ${Math.round((Date.now() - now) / 100) / 10}s (after Checkpoint 1)`);
    return brief;
  });
  promise.catch((e) => console.warn("[brief spine] brief.json not ready:", e.message)); // reported when a stage asks for it
  pendingBriefs.set(key, { at: now, promise });
}

// /synthesize-script and /validate-and-import response: script.json, storyboard.json and the gate, plus the fields
// the studio and production already use (scenes, character1, character2, setting, shotSpec).
function scriptResponse(written, form, activeGuardrails) {
  const len = written.script.length_s;
  const ratio = written.script.aspect_ratios[0] || form.aspectRatio || "9:16";
  const shotSpec = compileShotSpecification(
    { scenes: written.scenes, setting: written.setting, character1: written.character1, character2: written.character2 },
    { ...form, targetDuration: `${len}s`, duration: `${len}s`, aspectRatio: ratio, creativeStyle: spineContracts.normalizeCreativeStyle(form.creativeStyle) }
  );
  if (shotSpec) {
    shotSpec.format = written.script.format;
    // The storyboard's consistency locks and frame descriptions travel with the shot spec into every scene prompt
    // sent to Magnific: the same two characters, product, setting, style and palette in each one.
    const locks = (written.storyboard && written.storyboard.locks) || {};
    shotSpec.staticWorld = {
      ...shotSpec.staticWorld,
      product: locks.product || "",
      style: locks.style || "",
      palette: (locks.palette || []).join(", "),
    };
    const frames = (written.storyboard && written.storyboard.frames) || [];
    shotSpec.shots = shotSpec.shots.map((sh, i) => ({ ...sh, frame: frames[i] || null }));
  }
  const guardrailReport = guardrails.hasActiveGuardrails(activeGuardrails)
    ? guardrails.validateOutputAgainstGuardrails({ outputText: written.scenes.join(String.fromCharCode(10)), stage: "script", guardrails: activeGuardrails })
    : null;
  return {
    spine: "script",
    spineVersion: written.spineVersion,
    script: written.text,
    header: written.header,
    script_json: written.script,
    storyboard_json: written.storyboard,
    gate: written.gate,
    notices: written.notices,
    record: written.record,
    scenes: written.scenes,
    character1: written.character1,
    character2: written.character2,
    setting: written.setting,
    shotSpec,
    guardrailReport,
    duration: `${len}s`,
    targetDuration: `${len}s`,
    aspectRatio: ratio,
    dimension: ratio,
    platform: form.platform || "",
  };
}

// Creative Guardrails (the project's Do's and Don'ts) checked on each creative stage's output, as before the spines
function guardrailCheck(g, texts, stage) {
  if (!guardrails.hasActiveGuardrails(g)) return null;
  return guardrails.validateOutputAgainstGuardrails({ outputText: texts.filter(Boolean).join(String.fromCharCode(10)), stage, guardrails: g });
}
const violationText = (rep) => rep.automatedChecks.criticalViolations.map((v) => v.explanation).join(" | ");

// The Ideas and Opening screens send back the card the user picked; the spine data travels inside it.
function insightFromCard(card) {
  if (card && card.insight && typeof card.insight === "object") return card.insight;
  const c = card || {};
  return { lens: c.lens || c.angle || "", tension: c.title || c.text || "", fear: "", desire: "", human_truth: c.description || "", locked: false };
}
const filledText = (v) => Boolean(String(v || "").trim());
// The idea every Creative stage after Checkpoint 2 builds on: one of the generated idea cards, with a complete
// insight. What the user types on the Ideas step is only steering for Regenerate, never the idea, so a direction
// without a card's insight — a typed idea sent by an older studio, or a saved draft that still holds one — is
// refused here rather than reaching the story without the lens the Script header needs.
const IDEA_CARD_REQUIRED = "Pick one of the idea cards to continue. What you type on the Ideas step is only used to generate new idea cards.";
function ideaCardInsight(direction) {
  const d = direction && typeof direction === "object" ? direction : null;
  const typed = Boolean(d && (d.isCustom || d.source === "custom"));
  const insight = d && !typed ? insightFromCard(d) : null;
  if (!insight || !filledText(insight.lens) || !filledText(insight.tension)) {
    throw Object.assign(new Error(IDEA_CARD_REQUIRED), { status: 409, code: "IDEA_CARD_REQUIRED" });
  }
  return insight;
}
// An opening card is built on one idea card and carries that card's insight. One built on another idea (picked
// before the idea changed, or on a typed idea in a saved draft) isn't turned into a story for this one.
const sameInsight = (a, b) => ["lens", "tension"].every((k) => String(a[k] || "").trim() === String(b[k] || "").trim());
function assertOpeningMatchesIdea(hook, insight) {
  if (hook && hook.insight && typeof hook.insight === "object" && !sameInsight(hook.insight, insight)) {
    throw Object.assign(new Error("This opening was made for a different idea. Go back to Ideas, pick a card and continue to get openings for it."), { status: 409, code: "OPENING_STALE" });
  }
}
// Regenerate on the Ideas step: the typed steering text and the ideas on screen, bounded
function regenerateRequest(body) {
  const r = body && body.regenerate;
  if (!r || typeof r !== "object") return null;
  const steer = typeof r.steer === "string" ? r.steer.trim().slice(0, 500) : "";
  const previous = (Array.isArray(r.previous) ? r.previous : []).filter((p) => typeof p === "string" && p.trim()).slice(0, 10).map((p) => p.trim().slice(0, 300));
  return { steer, previous };
}
function angleFromCard(card) {
  const c = card || {};
  const line = String(c.hookLine || c.text || "").trim();
  if (c.angle && typeof c.angle === "object") {
    const angle = JSON.parse(JSON.stringify(c.angle));
    const first = (angle.hooks && angle.hooks[0]) || null;
    const edited = Boolean(first && line && first.line !== line);
    if (edited) first.line = line; // the owner edited the hook line on the Opening screen
    // an opening from a version of the user's own idea (Brief step, Creative Spine Section 5b)
    if (c.userIdea) return { angle, ideaSource: "user_submitted" };
    return { angle, ideaSource: c.recommended && !edited ? "engine" : "user_selected" };
  }
  // a custom hook typed by the owner
  return { angle: { id: "custom", name: "The owner's own hook", route: "", plot: line, hooks: [{ pattern: c.archetype || "Custom", library: "user", pulled: "", line, visual: c.visualAction || "", super: "", payoff: "" }] }, ideaSource: "user_submitted" };
}

// Creative and Script stages read brief.json only. It comes from the approved understanding (saved project
// first), else the client's copy for an unsaved project; when it's missing or out of date the Brief Spine
// rebuilds it from the approved polished brief and the dashboard fields, and it's saved back to the project.
async function briefForStage(req, { project = undefined } = {}) {
  const body = req.body || {};
  let proj = project;
  if (proj === undefined && body.projectId) proj = await db.getProjectById(body.projectId, req.user.id);
  const u = (proj && (proj.aiUnderstanding || (proj.creativeDNA && proj.creativeDNA.aiUnderstanding))) ||
    (body.aiUnderstanding && typeof body.aiUnderstanding === "object" ? body.aiUnderstanding : null);
  let brief = null;
  if (u && u.brief_json && u.brief_basis === briefBasis(u)) brief = u.brief_json;
  else if (!u && body.briefJson && typeof body.briefJson === "object") brief = body.briefJson;
  if (!brief) {
    // the one started when this polished brief was made (unedited at the checkpoint)
    const pending = u && req.user ? pendingBriefs.get(pendingBriefKey(req.user.id, u)) : null;
    if (pending) {
      try {
        brief = await pending.promise;
      } catch (e) {
        if (e.code === "BRIEF_OFF_LIMITS") throw e; // B-M12: say so and stop, before any idea
        brief = null; // anything else: build it again here, with its own retry
      }
    }
    if (!brief) {
      brief = await buildBriefJson({
        form: body,
        userId: req.user ? req.user.id : null,
        understanding: u,
        creativeGuardrails: (proj && proj.creativeGuardrails) || body.creativeGuardrails || null,
        eventContext: (proj && proj.eventContext) || body.eventContext || null,
      });
    }
    if (proj && u) {
      try {
        await db.saveProject({ ...proj, aiUnderstanding: { ...u, brief_json: brief, brief_basis: briefBasis(u) } }, req.user.id);
      } catch (err) {
        console.warn("[brief spine] could not save the rebuilt brief.json:", err.message);
      }
    }
  }
  const style = body.creativeStyle || body.format || (body.form && body.form.creativeStyle);
  return briefSpine.withFilmFormat(brief, style);
}

const app = express();
const PORT = process.env.PORT || 3000;
const MAX_REPAIRS = 3; // Section 8: up to 3 fix passes; the owner's chosen plot is never swapped

// ---- optional password (set DASHBOARD_PASSWORD before putting this on the internet) ----
app.use((req, res, next) => {
  const pw = process.env.DASHBOARD_PASSWORD;
  if (!pw) return next();
  const [, b64] = (req.headers.authorization || "").split(" ");
  const pass = b64 ? Buffer.from(b64, "base64").toString().split(":").slice(1).join(":") : "";
  if (pass === pw) return next();
  res.set("WWW-Authenticate", 'Basic realm="Ad film dashboard"').status(401).send("Password required");
});

// What every page is told about how it may be used. Dictation needs the microphone; nothing needs the camera or location.
app.disable("x-powered-by");
app.use((req, res, next) => {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "SAMEORIGIN",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), geolocation=(), payment=(), microphone=(self)",
    "Content-Security-Policy": "frame-ancestors 'self'; object-src 'none'; base-uri 'self'",
  });
  if (req.headers["x-forwarded-proto"] === "https") res.set("Strict-Transport-Security", "max-age=15552000");
  next();
});
// Big requests are read only for signed-in people, and only while there is room (engine/bodyLimits.js)
app.use(bodyLimits.middleware((req) => db.getUserBySessionToken(extractToken(req))));
// Safety net for every JSON response below: error text naming a service, giving billing instructions or carrying
// internal wording is replaced with plain language before it leaves (and logged in full). Routes should still use
// publicErrors.sendError in their catch blocks; this catches anything that doesn't.
app.use(publicErrors.responseGuard());
app.use(require("./engine/requestContext").middleware);
// index: false — the page shell is served by the catch-all below, which sets the right status
// (404 for unknown addresses) and fills in absolute share-image URLs.
app.use(express.static(path.join(__dirname, "dist"), {
  index: false,
  setHeaders: (res, filePath) => {
    if (filePath.endsWith("index.html")) {
      res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
      res.setHeader("Pragma", "no-cache");
      res.setHeader("Expires", "0");
    }
  }
}));
app.use(express.static(path.join(__dirname, "public"), { index: false }));

// ---- form validation ----
const IMG_MIME = /^image\/(jpeg|png|gif|webp)$/;
const MAX_IMAGE_B64 = 6.5 * 1024 * 1024; // ~4.9 MB decoded; Anthropic's limit is 5 MB per image

function cleanImage(img, label) {
  if (!img || !img.data) return null;
  if (!IMG_MIME.test(img.mime || "")) throw new Error(`${label}: use a JPG, PNG or WebP image.`);
  if (img.data.length > MAX_IMAGE_B64) throw new Error(`${label} is too large — please use a smaller photo.`);
  return { mime: img.mime, data: img.data };
}

function resolveProduct(f) {
  const clean = (val) => (typeof val === "string" ? val.trim() : "");
  if (clean(f.product)) return clean(f.product);
  if (clean(f.productName)) return clean(f.productName);
  if (clean(f.specialty)) return clean(f.specialty);
  if (clean(f.offer)) return clean(f.offer);
  if (clean(f.brief)) {
    // Extract concise product/service from brief (first sentence or up to 60 chars)
    const match = clean(f.brief).split(/[.\n;]/)[0].trim();
    if (match) return match.slice(0, 80);
  }
  if (clean(f.businessType)) return clean(f.businessType);
  if (clean(f.businessName)) return `${clean(f.businessName)} offering`;
  return "featured product";
}

function validateForm(b) {
  const s = (x) => (typeof x === "string" ? x.trim() : "");
  const durationVal = s(b.targetDuration || b.duration) || "20s";
  const aspectVal = s(b.aspectRatio || b.dimension) || (s(b.platform).includes("16:9") ? "16:9" : s(b.platform).includes("1:1") ? "1:1" : "9:16");
  const platformVal = s(b.platform) || (aspectVal === "16:9" ? "YouTube / 16:9" : aspectVal === "1:1" ? "Feed / 1:1" : "Instagram Reels / 9:16");
  const f = {
    businessName: s(b.businessName),
    businessType: s(b.businessType),
    town: s(b.town),
    language: s(b.language) || "English",
    area: s(b.area),
    specialty: s(b.specialty),
    offer: s(b.offer),
    occasion: s(b.occasion),
    contact: s(b.contact),
    ownerName: s(b.ownerName),
    duration: durationVal,
    targetDuration: durationVal,
    aspectRatio: aspectVal,
    dimension: aspectVal,
    platform: platformVal,
    creativeStyle: s(b.creativeStyle) || "UGC / Creator-style",
    brandTone: s(b.brandTone) || "Warm & Authentic",
    scriptMode: b.scriptMode === "roman" ? "roman" : "devanagari",
    product: s(b.product),
    productName: s(b.productName),
    brief: s(b.brief),
    creativeGuardrails: b.creativeGuardrails ? guardrails.normalizeCreativeGuardrails(b.creativeGuardrails) : null,
  };
  const missing = [["businessName", "Business name"], ["businessType", "Business type"]]
    .filter(([k]) => !f[k]).map(([, l]) => l);
  if (missing.length) throw Object.assign(new Error(`Please fill in: ${missing.join(", ")}`), { status: 400 });
  f.shopPhoto = cleanImage(b.shopPhoto, "Shop photo");
  f.productPhoto = cleanImage(b.productPhoto, "Product photo");
  f.logo = cleanImage(b.logo, "Brand logo");

  // Ensure resolved product is attached
  f.resolvedProduct = resolveProduct(f);
  return f;
}

// end frame is composited after generation (M11) — built from the form, never generated
function endFrame(f) {
  return {
    businessName: f.businessName,
    address: [f.area, f.town].filter(Boolean).join(", "),
    contact: f.contact || "",
    offer: f.offer || "",
  };
}

// ---- 1) checkpoint sessions (Product Spine v2: 4 owner checkpoints) ----
// Stage 1 → Checkpoint 1 Direction → Stage 2 → Checkpoint 2 Plot line → Stage 3 → Checkpoint 3 Story & format
// → Stage 4 script + quality gate → Checkpoint 4 Script (approve → record saved → send to Magnific).
const STAGES = ["direction", "plot", "story", "script"];
const SESSION_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_SESSIONS_PER_USER = 3; // each session holds the form (and its photos) in memory
const MAX_SESSIONS = 40;
const sessions = new Map();

function openSession(form, fest, userId) {
  const now = Date.now();
  for (const [k, v] of sessions) if (now - v.touched > SESSION_TTL_MS) sessions.delete(k);
  const own = [...sessions.values()].filter((v) => v.userId === userId).sort((a, b) => a.touched - b.touched);
  for (const old of own.slice(0, Math.max(0, own.length - MAX_SESSIONS_PER_USER + 1))) sessions.delete(old.id);
  const s = {
    id: crypto.randomUUID(),
    userId,
    touched: now,
    form,
    fest,
    today: todayIST(),
    previous: store.previousFor(userId, form.businessName, form.town),
    system: buildSystem(form.scriptMode),
  };
  sessions.set(s.id, s);
  for (const k of sessions.keys()) { if (sessions.size <= MAX_SESSIONS) break; sessions.delete(k); } // oldest first
  return s;
}

function getSession(id, userId) {
  const now = Date.now();
  for (const [k, v] of sessions) if (now - v.touched > SESSION_TTL_MS) sessions.delete(k);
  const s = sessions.get(id);
  if (!s) throw Object.assign(new Error("This session has expired (or the server restarted). Please start again."), { status: 404 });
  if (!userId || !s.userId || s.userId !== userId) {
    throw Object.assign(new Error("Access denied. You do not own this session."), { status: 403 });
  }
  s.touched = now;
  return s;
}

function clearAfter(s, stage) {
  for (const st of STAGES.slice(STAGES.indexOf(stage) + 1)) delete s[st];
}

// The model sometimes names the text field differently ("plot", "text", "en"…) or returns plain strings.
// Normalise every option to { owner: "<text>", ... } so the dashboard never shows "undefined".
const TEXT_KEYS = ["owner", "en", "text", "plot", "plot_line", "line", "tension", "description", "summary", "idea", "title", "scene"];
function textOf(x) {
  if (typeof x === "string") return x.trim();
  if (!x || typeof x !== "object") return "";
  for (const k of TEXT_KEYS) if (typeof x[k] === "string" && x[k].trim()) return x[k].trim();
  const any = Object.entries(x).find(([k, v]) => typeof v === "string" && v.trim() && !/hook|library|lens/i.test(k));
  return any ? any[1].trim() : "";
}
function normaliseList(list, label) {
  const out = list.map((x) => ({ ...(typeof x === "object" && x ? x : {}), owner: textOf(x) }));
  if (out.some((x) => !x.owner)) throw new Error(`a ${label} came back without any text`);
  return out;
}

function checkStage(stage, out) {
  const need = (cond, msg) => { if (!cond) throw new Error(msg); };
  if (stage === "direction") {
    need(Array.isArray(out.tensions) && out.tensions.length, "no tensions");
    need(out.festival && typeof out.festival === "object", "no festival decision");
    out.tensions = normaliseList(out.tensions.slice(0, 3), "tension");
    out.festival.owner = textOf(out.festival) || (out.festival.use ? `Uses ${out.festival.name}` : "Everyday film — no festival");
  } else if (stage === "plot") {
    need(Array.isArray(out.plots) && out.plots.length, "no plots");
    out.plots = normaliseList(out.plots.slice(0, 3), "plot");
  } else if (stage === "story") {
    need(Array.isArray(out.scenes) && out.scenes.length === 4, "story must have exactly 4 scenes");
    out.scenes = normaliseList(out.scenes, "scene");
    out.format_owner = out.format_owner || out.format_reason || "";
    const fm = String(out.format || "").toLowerCase();
    need(/^(ugc|storytelling)/.test(fm), `format must be UGC or Storytelling, got "${out.format}"`);
    out.format = fm.startsWith("ugc") ? "UGC" : "Storytelling";
  }
  return out;
}

async function runJSONStage(s, stage, change) {
  const content = buildUserContent(s.form, s.fest, s.previous, s.today, stageInstruction(stage, s, change));
  let lastErr;
  for (let i = 0; i < 2; i++) {
    const text = await callClaude({ system: s.system, content, maxTokens: 8000, thinking: false });
    try { return checkStage(stage, parseJSONBlock(text)); }
    catch (e) { lastErr = e; console.warn(`[${stage}] unreadable answer (${e.message}) — retrying`); }
  }
  throw new Error(`Could not read the ${stage} answer from the engine: ${lastErr.message}`);
}

async function runScript(s, change) {
  const base = buildUserContent(s.form, s.fest, s.previous, s.today, stageInstruction("script", s, change));
  const gateOpts = { scriptMode: s.form.scriptMode, previous: s.previous, approvedFormat: s.story.out.format, festival: festivalOf(s), creativeGuardrails: s.form.creativeGuardrails || null };
  let content = base, parsed, failures = [], attempts = 0;
  for (let i = 0; i <= MAX_REPAIRS; i++) {
    attempts++;
    if (i > 0) content = buildRepairContent(base, parsed.raw, failures);
    parsed = parseOutput(await callClaude({ system: s.system, content, thinking: false }));
    failures = runGate(parsed, s.form, gateOpts);
    console.log(`[script] pass #${attempts}: ${failures.length ? `${failures.length} failing checks` : "passed"}`);
    if (!failures.length) break;
  }
  return { parsed, failures, attempts };
}

function scriptPayload(s) {
  const p = s.script.parsed;
  return {
    header: p.header,
    character1: p.character1,
    character2: p.character2,
    setting: p.setting,
    scenes: p.scenes,
    record: s.script.record,
    endFrame: endFrame(s.form),
    meta: {
      attempts: s.script.attempts,
      festivalSource: s.fest.source,
      hooksPulled: HOOKS_PULLED,
      previousScripts: s.previous.length,
    },
  };
}

async function produce(s, stage, change) {
  const t0 = Date.now();
  if (stage === "script") {
    const r = await runScript(s, change);
    if (r.failures.length) {
      const err = new Error("The script could not pass the quality gate after several passes. Ask for a change at this checkpoint, or go back a step.");
      err.status = 422; err.failures = r.failures;
      throw err;
    }
    const p = r.parsed;
    s.script = {
      parsed: p,
      attempts: r.attempts,
      record: { ...p.record, business_name: s.form.businessName, business_type: s.form.businessType, town: s.form.town, date: s.today, format: s.story.out.format, scenes: p.scenes.length },
    };
    return { stage, seconds: Math.round((Date.now() - t0) / 1000), data: scriptPayload(s) };
  }
  s[stage] = { out: await runJSONStage(s, stage, change), choice: null };
  return { stage, seconds: Math.round((Date.now() - t0) / 1000), data: s[stage].out };
}

const sendErr = (res, e, tag) => {
  console.error(`[${tag}]`, e.message);
  publicErrors.sendError(res, e, { area: "script", extra: e.failures ? { failures: e.failures } : {} });
};

// ---- Auth Middleware & Helpers (Phase 1 Security) ----

function extractToken(req) {
  const authHeader = req.headers.authorization || "";
  if (authHeader.startsWith("Bearer ")) {
    return authHeader.slice(7).trim();
  }
  if (req.headers["x-session-token"]) {
    return String(req.headers["x-session-token"]).trim();
  }
  return null;
}

async function authRequired(req, res, next) {
  try {
    const token = extractToken(req);
    if (!token) {
      return res.status(401).json({ error: "Authentication required. Please log in." });
    }
    const user = await db.getUserBySessionToken(token);
    if (!user) {
      return res.status(401).json({ error: "Session expired or invalid. Please log in again." });
    }
    req.user = user;
    req.sessionToken = token;
    next();
  } catch (err) {
    publicErrors.sendError(res, err, { area: "general" });
  }
}

async function optionalAuth(req, res, next) {
  try {
    const token = extractToken(req);
    if (token) {
      const user = await db.getUserBySessionToken(token);
      if (user) {
        req.user = user;
        req.sessionToken = token;
      }
    }
    next();
  } catch (err) {
    next();
  }
}

// start: validate form → Stage 1 → Checkpoint 1
app.post("/api/session", authRequired, scriptLimit.middleware, async (req, res) => {
  try {
    const form = validateForm(req.body || {});
    if (req.body?.projectId) {
      const { guardrails: activeG } = await guardrails.resolveProjectGuardrails({
        db,
        projectId: req.body.projectId,
        userId: req.user.id,
        fallbackGuardrails: form.creativeGuardrails,
      });
      if (guardrails.hasActiveGuardrails(activeG)) form.creativeGuardrails = activeG;
    }
    const s = openSession(form, await getFestivals(), req.user.id);
    const out = await produce(s, "direction");
    res.json({ sessionId: s.id, ...out });
  } catch (e) { sendErr(res, e, "session"); }
});

// FAST SINGLE-CLICK PIPELINE (Phase 4):
// Runs Brand understanding → Direction → Plot → Story → Script Quality Gate → Shot Specs automatically
app.post("/api/pipeline/generate", authRequired, scriptLimit.middleware, async (req, res) => {
  try {
    const form = validateForm(req.body || {});
    if (req.body?.projectId) {
      const { guardrails: activeG } = await guardrails.resolveProjectGuardrails({
        db,
        projectId: req.body.projectId,
        userId: req.user.id,
        fallbackGuardrails: form.creativeGuardrails,
      });
      if (guardrails.hasActiveGuardrails(activeG)) form.creativeGuardrails = activeG;
    }
    const s = openSession(form, await getFestivals(), req.user.id);

    // Pre-flight check: ensure required creative parameters and product context can be satisfied
    magnific.validateMagnificRequest(
      {
        scenes: ["Pre-flight check placeholder scene"],
        product: form.resolvedProduct,
        productDataUrl: form.productPhoto ? `data:${form.productPhoto.mime};base64,${form.productPhoto.data}` : null,
        setting: form.area || form.town || "Single Room Studio",
        character1: form.ownerName || form.businessName || "Lead Speaker",
      },
      { userFacing: true }
    );

    // Fast Direct Production Script & Section 8 Quality Gate (Single-Pass Execution ~35-45s)
    console.log(`[pipeline:${s.id}] Fast single-pass creative intelligence & script generation...`);
    const stageInst = "Pick the best customer tension and viral hook pattern for this business, and write the complete 4-scene film following all Product Spine rules. Return ONLY the OUTPUT markers.";
    const base = buildUserContent(s.form, s.fest, s.previous, s.today, stageInst);
    const gateOpts = { scriptMode: s.form.scriptMode, previous: s.previous, approvedFormat: "Storytelling", festival: festivalOf(s), creativeGuardrails: form.creativeGuardrails || null };
    let content = base, parsed, failures = [], attempts = 0;
    for (let i = 0; i <= MAX_REPAIRS; i++) {
      attempts++;
      if (i > 0) content = buildRepairContent(base, parsed.raw, failures);
      parsed = parseOutput(await callClaude({ system: s.system, content, thinking: false }));
      failures = runGate(parsed, s.form, gateOpts);
      console.log(`[pipeline:${s.id}] pass #${attempts}: ${failures.length ? `${failures.length} failing checks` : "passed"}`);
      if (!failures.length) break;
    }

    if (failures.length) {
      const err = new Error("The script could not pass the quality gate after several passes. Ask for a change at this checkpoint, or go back a step.");
      err.status = 422; err.failures = failures;
      throw err;
    }

    s.script = {
      parsed,
      attempts,
      record: { ...parsed.record, business_name: s.form.businessName, business_type: s.form.businessType, town: s.form.town, date: s.today, format: parsed.record?.format || "Storytelling", scenes: parsed.scenes.length },
    };
    const scriptRes = { data: scriptPayload(s) };

    // Automatically record approved script (under this session's user: records are never shared between accounts)
    store.save(s.userId, s.form.businessName, s.form.town, s.script.record, s.script.parsed.header);
    s.script.saved = true;

    // 5. Compile structured Shot Specifications (Separating STATIC WORLD from MOTION)
    const shotSpec = compileShotSpecification(s.script.parsed, form);

    res.json({
      sessionId: s.id,
      script: scriptRes.data,
      shotSpec,
      header: s.script.parsed.header,
      character1: s.script.parsed.character1,
      character2: s.script.parsed.character2,
      setting: s.script.parsed.setting,
      scenes: s.script.parsed.scenes,
      endFrame: endFrame(s.form),
      record: s.script.record,
      product: form.resolvedProduct,
      productName: form.resolvedProduct,
    });
  } catch (e) {
    sendErr(res, e, "pipeline:generate");
  }
});

// approve a checkpoint (with the chosen option) → run the next stage
app.post("/api/session/:id/next", authRequired, scriptLimit.middleware, async (req, res) => {
  try {
    const s = getSession(req.params.id, req.user.id);
    const { checkpoint, choice } = req.body || {};
    const idx = Number(choice);
    if (checkpoint === "direction" || checkpoint === "plot") {
      const list = checkpoint === "direction" ? s.direction?.out.tensions : s.plot?.out.plots;
      if (!list) throw Object.assign(new Error("That checkpoint isn't ready yet."), { status: 400 });
      if (!Number.isInteger(idx) || idx < 0 || idx >= list.length) throw Object.assign(new Error("Pick one of the options."), { status: 400 });
      s[checkpoint].choice = idx;
      clearAfter(s, checkpoint);
      return res.json(await produce(s, checkpoint === "direction" ? "plot" : "story"));
    }
    if (checkpoint === "story") {
      if (!s.story) throw Object.assign(new Error("That checkpoint isn't ready yet."), { status: 400 });
      s.story.approved = true;
      clearAfter(s, "story");
      return res.json(await produce(s, "script"));
    }
    throw Object.assign(new Error(`Unknown checkpoint "${checkpoint}"`), { status: 400 });
  } catch (e) { sendErr(res, e, "next"); }
});

// owner asks for a change at a checkpoint → revise that stage (M18a), later stages are cleared
app.post("/api/session/:id/change", authRequired, scriptLimit.middleware, async (req, res) => {
  try {
    const s = getSession(req.params.id, req.user.id);
    const { checkpoint } = req.body || {};
    const note = String(req.body?.note || "").trim();
    if (!STAGES.includes(checkpoint)) throw Object.assign(new Error(`Unknown checkpoint "${checkpoint}"`), { status: 400 });
    if (!note) throw Object.assign(new Error("Write what you'd like changed."), { status: 400 });
    if (!s[checkpoint] && !(checkpoint === "script" && s.story?.approved)) throw Object.assign(new Error("That checkpoint isn't ready yet."), { status: 400 });
    const previous = checkpoint === "script" ? s.script?.parsed.raw || "(no passing script yet)" : JSON.stringify(s[checkpoint].out);
    clearAfter(s, checkpoint);
    if (s[checkpoint] && checkpoint !== "script") { s[checkpoint].choice = null; s[checkpoint].approved = false; }
    res.json(await produce(s, checkpoint, { note, previous }));
  } catch (e) { sendErr(res, e, "change"); }
});

// Checkpoint 4 approved → save the script record for next time (M19)
app.post("/api/session/:id/approve", authRequired, (req, res) => {
  try {
    const s = getSession(req.params.id, req.user.id);
    if (!s.script) throw Object.assign(new Error("No approved script yet."), { status: 400 });
    if (!s.script.saved) {
      store.save(s.userId, s.form.businessName, s.form.town, s.script.record, s.script.parsed.header);
      s.script.saved = true;
    }
    res.json({ ok: true });
  } catch (e) { sendErr(res, e, "approve"); }
});

// ---- Creative Intelligence Workspace V2 Endpoints ----

// 1) Adaptive Research (Tiers 0-3)
app.post("/api/research", authRequired, scriptLimit.middleware, async (req, res) => {
  try {
    // Brief Spine, Sections 2–3 (Prompt R1 company scan, Prompt R2 competitor scan)
    const form = req.body || {};
    let result;
    try {
      result = await briefSpine.runResearch({ form });
    } catch (err) {
      console.warn("[research] brief spine research unavailable:", err.message);
      result = {
        spine: "brief", company_scan: {}, competitors: [], white_space: "", unknown_required_fields: [],
        tier: 0, tierLabel: "Company & competitor scan unavailable", brandFootprint: "", audienceInsight: "",
        creativeOpportunity: "", competitivePattern: "", categoryTension: "", informationGap: null, sources: [],
      };
    }
    res.json(result);
  } catch (e) {
    console.error("[api/research]", e.message);
    publicErrors.sendError(res, e, { area: "script" });
  }
});

const STANDARD_BUSINESS_CATEGORIES = [
  "Saree, Clothing & Apparel",
  "Jewellery & Accessories",
  "Sweets, Bakery & Restaurant",
  "Kirana, Grocery & Supermarket",
  "Electronics, Mobile & Appliances",
  "Salon, Spa & Beauty",
  "Healthcare, Clinic & Pharmacy",
  "Real Estate & Home Decor",
  "Gym, Fitness & Yoga",
  "Education, Coaching & Tuition",
  "Automobile & Garage",
  "Other Local Business",
];

// (The brand name is never made from the web address: the website scan takes it from the page — see engine/siteScan.js.)

function matchClosestCategory(catStr, defaultCat = "Other Local Business") {
  if (!catStr || typeof catStr !== "string") return defaultCat;
  const s = catStr.toLowerCase();
  if (s.includes("jewel") || s.includes("gold") || s.includes("diamond") || s.includes("ornament")) {
    return "Jewellery & Accessories";
  }
  if (s.includes("saree") || s.includes("cloth") || s.includes("apparel") || s.includes("fashion") || s.includes("wear") || s.includes("boutique") || s.includes("tailor")) {
    return "Saree, Clothing & Apparel";
  }
  if (s.includes("sweet") || s.includes("bakery") || s.includes("restaurant") || s.includes("food") || s.includes("cafe") || s.includes("mithai") || s.includes("dining")) {
    return "Sweets, Bakery & Restaurant";
  }
  if (s.includes("kirana") || s.includes("grocery") || s.includes("supermarket") || s.includes("fmcg") || s.includes("provision") || s.includes("mart") || s.includes("ecommerce") || s.includes("e-commerce") || s.includes("marketplace")) {
    return "Kirana, Grocery & Supermarket";
  }
  if (s.includes("electronic") || s.includes("mobile") || s.includes("appliance") || s.includes("gadget") || s.includes("phone")) {
    return "Electronics, Mobile & Appliances";
  }
  if (s.includes("salon") || s.includes("spa") || s.includes("beauty") || s.includes("parlour") || s.includes("hair") || s.includes("makeup") || s.includes("skin")) {
    return "Salon, Spa & Beauty";
  }
  if (s.includes("health") || s.includes("clinic") || s.includes("pharmacy") || s.includes("doctor") || s.includes("medical") || s.includes("hospital")) {
    return "Healthcare, Clinic & Pharmacy";
  }
  if (s.includes("real estate") || s.includes("home decor") || s.includes("interior") || s.includes("furniture") || s.includes("property")) {
    return "Real Estate & Home Decor";
  }
  if (s.includes("gym") || s.includes("fitness") || s.includes("yoga") || s.includes("workout")) {
    return "Gym, Fitness & Yoga";
  }
  if (s.includes("education") || s.includes("coaching") || s.includes("tuition") || s.includes("school") || s.includes("academy") || s.includes("class")) {
    return "Education, Coaching & Tuition";
  }
  if ((s.includes("auto") || s.includes("garage") || s.includes("bike") || s.includes("mechanic") || s.includes("repair") || /\b(cars?|vehicles?|motor)\b/i.test(s)) && !s.includes("care")) {
    return "Automobile & Garage";
  }
  const exact = STANDARD_BUSINESS_CATEGORIES.find((c) => c.toLowerCase() === s);
  if (exact) return exact;
  return defaultCat;
}

const SCRAPER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Clevertize-Bot/2.0";

// Identify an image by its magic bytes (content-type headers from scraped sites can't be trusted)
function sniffImageMime(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buf.subarray(0, 4).toString("latin1") === "GIF8") return "image/gif";
  if (buf.subarray(0, 4).toString("latin1") === "RIFF" && buf.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return null;
}

function resolveScrapedUrl(relative, base) {
  try {
    return new URL(relative, base).href;
  } catch {
    return relative;
  }
}

function isGenericScrapedIcon(url) {
  if (!url) return true;
  const lower = url.toLowerCase();
  return (
    lower.includes("favicon") ||
    lower.includes("logo") ||
    lower.includes("sprite") ||
    lower.includes("placeholder") ||
    lower.endsWith(".svg") ||
    lower.includes("1x1") ||
    lower.includes("spacer") ||
    lower.includes("share-icons")
  );
}

// A photo on Amazon's own image host, from any part of the page
const AMAZON_IMAGES = "media-amazon.com/images/I/";
function amazonImage(text, name = /^[A-Za-z0-9+_.,%-]{1,200}?\.(?:jpg|png|webp)/i) {
  for (let at = text.indexOf(AMAZON_IMAGES); at >= 0; at = text.indexOf(AMAZON_IMAGES, at + 1)) {
    const host = /https:\/\/[A-Za-z0-9.-]*$/.exec(text.slice(Math.max(0, at - 80), at));
    const file = name.exec(text.slice(at + AMAZON_IMAGES.length, at + AMAZON_IMAGES.length + 220));
    if (host && file) return (host[0] + AMAZON_IMAGES + file[0]).replace(/\._[A-Za-z0-9_,]+_\./, ".");
  }
  return null;
}

/** The product photo a page shows, or null. Goes through the page once (engine/htmlScan.js), however it is written. */
function extractProductImageFromHtml(html, pageUrl) {
  if (!html || typeof html !== "string") return null;
  const low = htmlScan.lower(html);
  const images = [...htmlScan.tags(html, "img", low)].map((t) => t.attrs);

  // 1. Amazon: the main photo in its largest size, then any photo on Amazon's image host
  if (/amazon\./i.test(pageUrl)) {
    const main = images.find((a) => a["data-a-dynamic-image"] || a["data-old-hires"]) || images.find((a) => a.id === "landingImage");
    const found = (main && amazonImage([main["data-old-hires"], main["data-a-dynamic-image"], main.src].filter(Boolean).join(" "))) || amazonImage(html, /^[A-Za-z0-9+_-]{1,100}\.(?:jpg|png|webp)/i) || amazonImage(html);
    if (found) return found;
  }

  // 2. Schema.org JSON-LD (Product.image)
  const imageOf = (item) => {
    if (!item || typeof item !== "object" || !(item["@type"] === "Product" || item.image)) return null;
    const img = Array.isArray(item.image) ? item.image[0] : item.image;
    if (typeof img === "string") return img;
    return img && typeof img.url === "string" ? img.url : null;
  };
  for (const b of htmlScan.blocks(html, "script", low)) {
    if (!/^application\/ld\+json\b/i.test(String(b.attrs.type || "").trim())) continue;
    try {
      const data = JSON.parse(b.inner);
      const items = Array.isArray(data) ? data : [data, ...(Array.isArray(data && data["@graph"]) ? data["@graph"] : [])];
      const found = items.map(imageOf).find(Boolean);
      if (found) return resolveScrapedUrl(found, pageUrl);
    } catch { /* not valid JSON: skip it */ }
  }

  // 3. The share picture (Shopify, WooCommerce, Magento and most stores)
  const metas = [...htmlScan.tags(html, "meta", low)].map((t) => t.attrs);
  const share = metas.find((m) => m.content && ["og:image", "og:image:secure_url"].includes(String(m.property || "").toLowerCase()))
    || metas.find((m) => m.content && ["og:image", "twitter:image"].includes(String(m.name || "").toLowerCase()));
  if (share && !isGenericScrapedIcon(share.content)) return resolveScrapedUrl(share.content, pageUrl);

  // 4. A picture marked as the product's
  const product = images.find((a) => a.src && /product|featured|main|primary/i.test(a.class || ""));
  if (product && !isGenericScrapedIcon(product.src)) return resolveScrapedUrl(product.src, pageUrl);

  // 5. The share picture after all, even if it looked like a logo
  return share ? resolveScrapedUrl(share.content, pageUrl) : null;
}

// 1B) URL Web Scraping & Structured Business Analysis (V2 Entry Point)
app.post("/api/research/url", authRequired, scriptLimit.middleware, async (req, res) => {
  const { url, businessName, businessType, town } = req.body || {};
  if (!url || typeof url !== "string" || !url.trim()) {
    return res.status(400).json({ error: "Please paste a valid product link." });
  }

  let targetUrl = url.trim();
  if (!/^https?:\/\//i.test(targetUrl)) {
    targetUrl = `https://${targetUrl}`;
  }

  // SSRF Protection: Block localhost, private subnets, cloud metadata
  const disallowed = isDisallowedUrl(targetUrl);
  if (disallowed) {
    return res.status(400).json({ error: disallowed });
  }

  // From here on, a failure is reported as one (HTTP 422, a code and the reason) with no fields filled in:
  // nothing is made up from the web address, and "extracted" is only true when the page gave us the details.
  const fail = (problem) => {
    console.log(`[api/research/url] ${siteScan.hostOf(targetUrl)}: ${problem.code} — ${problem.reason}${problem.detail ? ` (${problem.detail})` : ""}`);
    // Reasons about the user's own website ("it answered HTTP 404 Not Found") are written for them: let them through
    res.locals.publicErrorChecked = true;
    return res.status(422).json({ status: "failed", extracted: false, code: problem.code, reason: problem.reason, error: siteScan.failureMessage(problem, targetUrl) });
  };

  let response;
  try {
    // safeFetch re-checks the resolved IP and every redirect hop (SSRF), and caps the page size
    response = await netguard.safeFetch(targetUrl, {
      timeoutMs: 8000,
      maxBytes: 5 * 1024 * 1024,
      truncate: true,
      headers: {
        "User-Agent": SCRAPER_UA,
        "Accept": "text/html,application/xhtml+xml,text/plain,*/*",
      },
    });
  } catch (err) {
    // a restricted target (private/metadata address, directly or after a redirect) is refused outright
    if (err.code === "EBLOCKED") {
      const blocked = Object.assign(new Error(err.redirected ? `Redirect destination rejected: ${err.message}` : err.message), { status: 400, cause: err });
      return publicErrors.sendError(res, blocked, { area: "script" });
    }
    return fail(siteScan.describeFetchFailure(err, targetUrl));
  }

  // DNS, refused, timeout and certificate failures are handled above; here: HTTP errors and non-pages
  const responseProblem = siteScan.describeResponseProblem(response, targetUrl);
  if (responseProblem) return fail(responseProblem);

  const html = response.body.toString("utf8");
  const page = siteScan.readPage(html);
  if (siteScan.looksParked(page)) {
    return fail({ code: "PARKED_DOMAIN", reason: "the page says the domain is parked or for sale" });
  }
  if (page.wordCount < siteScan.MIN_CONTENT_WORDS) {
    return fail({ code: "TOO_LITTLE_CONTENT", reason: `the page has almost nothing on it (${page.wordCount} words)` });
  }

  // The model reads only what is on the page (never the address) and answers found:false when the page doesn't
  // describe a business; an empty or near-empty answer is a failure, not a result.
  let parsed = null;
  try {
    const raw = await callClaude({
      system: siteScan.SCAN_SYSTEM,
      content: siteScan.scanPrompt(page),
      maxTokens: 1000,
      thinking: false,
    });
    parsed = parseJSONBlock(raw);
  } catch (e) {
    console.warn("[api/research/url] model call failed:", e.message);
    return res.status(502).json({ status: "failed", extracted: false, code: "SCAN_UNAVAILABLE", error: siteScan.failureMessage({ code: "SCAN_UNAVAILABLE" }, targetUrl) });
  }
  const checked = siteScan.validateExtraction(parsed, page);
  if (!checked.ok) return fail(checked);
  const fields = checked.fields;

  // the product photo only for a page that really described the business (same SSRF checks as the page)
  let productPhoto = null;
  const productImageUrl = extractProductImageFromHtml(html, targetUrl);
  if (productImageUrl) {
    try {
      const imgRes = await netguard.safeFetch(productImageUrl, {
        timeoutMs: 6000,
        maxBytes: 4.5 * 1024 * 1024,
        headers: { "User-Agent": SCRAPER_UA },
      });
      // Only hand back bytes that really are an image — never arbitrary responses
      const mime = imgRes.ok ? sniffImageMime(imgRes.body) : null;
      if (mime) {
        productPhoto = {
          name: "Product Photo",
          mime,
          data: imgRes.body.toString("base64"),
          previewUrl: productImageUrl,
          fromWebsite: true,
        };
      }
    } catch (e) {
      console.warn("[api/research/url] Failed to fetch image buffer for:", productImageUrl, e.message);
    }
  }

  const category = matchClosestCategory(fields.businessType, businessType || "Other Local Business");
  return res.json({
    status: "success",
    extracted: true, // the page gave us these details
    url: targetUrl,
    fetchSucceeded: true,
    brandName: fields.brandName, // as written on the page; "" when the page never names the business
    brandFound: Boolean(fields.brandName),
    businessType: category,
    category,
    town: fields.town,
    suggestedBrief: fields.suggestedBrief,
    products: fields.products,
    keyOffer: fields.keyOffer,
    brandTone: fields.brandTone,
    pageTitle: page.title,
    metaDescription: page.description,
    productImageUrl,
    productPhoto,
  });
});

// 1C) Existing Script Import & Quality Gate Validation (V2 Entry Point)
app.post("/api/script/validate-and-import", authRequired, scriptLimit.middleware, async (req, res) => {
  try {
    const { rawScript, businessName, businessType, town, language, creativeStyle, brief, brandTone, targetDuration, duration, aspectRatio, platform, projectId, creativeGuardrails: bodyGuardrails } = req.body || {};
    if (!rawScript || typeof rawScript !== "string" || !rawScript.trim()) {
      return res.status(400).json({ error: "Please enter or paste script text to validate." });
    }

    const { guardrails: activeGuardrails } = await guardrails.resolveProjectGuardrails({
      db,
      projectId,
      userId: req.user.id,
      fallbackGuardrails: bodyGuardrails,
    });

    // Script & Storyboard Spine. An imported script skips the Brief and Creative stages: the user brought the idea,
    // so the import's concept is its own (idea_source "user_submitted") and the brief fields come from the dashboard.
    const style = spineContracts.normalizeCreativeStyle(creativeStyle);
    const form = { ...(req.body || {}), creativeStyle: style, targetDuration: targetDuration || duration };
    const inputs = briefSpine.buildBriefInputs({ form, creativeGuardrails: activeGuardrails });
    const importBrief = spineContracts.normalizeBrief({
      company: inputs.forced.company, platforms: inputs.forced.platforms, formats: inputs.forced.formats,
      language: inputs.forced.language, mandatories: inputs.forced.mandatories, dos_donts: inputs.forced.dos_donts,
    });
    const importConcept = spineContracts.normalizeConcept({ idea_source: "user_submitted", concept: { format: spineContracts.filmFormatOf(style), core_idea: "The user's own script" } });
    const written = await scriptSpine.importScript({ rawScript, concept: importConcept, brief: importBrief });
    const shaped = scriptResponse(written, form, activeGuardrails);
    return res.json({
      ...shaped,
      status: "success",
      passedGate: written.passed,
      gatePassed: written.passed,
      failures: written.gate.failures,
      audioDeliveryMode: written.script.format === "VO-led" ? "voiceover" : "dialogue",
      detectedLanguage: written.script.language.name || language,
      detectedFormat: style,
      fullScriptText: written.text,
      totalScenes: written.scenes.length,
      isAlreadyNormalized: false,
    });
  } catch (err) {
    console.error("[api/script/validate-and-import]", err.message);
    publicErrors.sendError(res, err, { area: "script" });
  }
});

// 1D) Creative Guardrails (Project Do's & Don'ts Source of Truth Endpoints)
app.get("/api/projects/:id/guardrails", authRequired, async (req, res) => {
  try {
    const project = await db.getProjectById(req.params.id, req.user.id);
    if (!project) {
      return res.status(404).json({ error: "Project not found or not owned by authenticated user." });
    }
    const creativeGuardrails = guardrails.normalizeCreativeGuardrails(project.creativeGuardrails);
    res.json({ ok: true, status: "success", creativeGuardrails });
  } catch (err) {
    publicErrors.sendError(res, err, { area: "script" });
  }
});

app.put("/api/projects/:id/guardrails", authRequired, async (req, res) => {
  try {
    const existing = await db.getProjectById(req.params.id, req.user.id);
    if (!existing) {
      return res.status(404).json({ error: "Project not found or not owned by authenticated user." });
    }

    const incoming = req.body?.creativeGuardrails !== undefined ? req.body.creativeGuardrails : req.body;
    const normalized = guardrails.normalizeCreativeGuardrails(incoming, existing.creativeGuardrails);
    let updatedUnderstanding = existing.aiUnderstanding || (existing.creativeDNA && existing.creativeDNA.aiUnderstanding) || null;

    if (updatedUnderstanding) {
      // an approval made from other Do's and Don'ts becomes outdated; a pending version stays pending
      updatedUnderstanding = understandingSpine.reconcileApproval(updatedUnderstanding, existing.brief || updatedUnderstanding.source_brief || "", normalized);
    }

    const saved = await db.saveProject(
      {
        ...existing,
        creativeGuardrails: normalized,
        aiUnderstanding: updatedUnderstanding,
      },
      req.user.id
    );

    res.json({
      ok: true,
      status: "success",
      creativeGuardrails: saved.creativeGuardrails,
      aiUnderstanding: saved.aiUnderstanding,
      project: saved,
    });
  } catch (err) {
    console.error("[put/api/projects/:id/guardrails]", err.message);
    publicErrors.sendError(res, err, { area: "script" });
  }
});

// 1b) AI Understanding (Intermediate Brief Analysis & Polish)
app.post("/api/creative/ai-understanding", authRequired, scriptLimit.middleware, async (req, res) => {
  try {
    const {
      businessName,
      businessType,
      town,
      brief,
      language,
      brandTone,
      occasion,
      websiteUrl,
      creativeStyle,
      format,
      dimension,
      aspectRatio,
      duration,
      targetDuration,
      platform,
      hasLogo,
      videoLogo,
      brandLogo,
      logoDataUrl,
      logo,
      hasProductPhoto,
      productPhoto,
      settings: bodySettings,
      projectId,
      userCorrections,
      previousUnderstanding,
      creativeGuardrails: bodyGuardrails,
      eventContext: bodyEventContext,
      targetAudience,
      briefInputs,
    } = req.body || {};

    if (!brief || !String(brief).trim()) {
      return res.status(400).json({ error: "Creative brief is required to generate AI Understanding." });
    }

    // Resolve and sync Creative Guardrails from DB project / request
    let existingProject = null;
    if (projectId) {
      existingProject = await db.getProjectById(projectId, req.user.id);
      if (!existingProject && (await db.projectExists(projectId))) {
        return res.status(403).json({ error: "Project not found or not owned by authenticated user." });
      }
    }

    const activeGuardrails = bodyGuardrails !== undefined
      ? guardrails.normalizeCreativeGuardrails(bodyGuardrails, existingProject?.creativeGuardrails)
      : guardrails.normalizeCreativeGuardrails(existingProject?.creativeGuardrails);

    const activeEventContext = bodyEventContext !== undefined
      ? eventContextUtil.normalizeEventContext(bodyEventContext, existingProject?.eventContext)
      : eventContextUtil.normalizeEventContext(existingProject?.eventContext);
    const hasEvent = eventContextUtil.hasActiveEventContext(activeEventContext);

    const savedProjSettings = (existingProject && existingProject.creativeDNA && existingProject.creativeDNA.productionSettings) || {};
    const mergedSettings = understandingSpine.normalizeUnderstandingSettings({
      ...savedProjSettings,
      ...(bodySettings && typeof bodySettings === "object" ? bodySettings : {}),
      ...(language !== undefined ? { language } : {}),
      ...(creativeStyle !== undefined || format !== undefined ? { creativeStyle: creativeStyle || format } : {}),
      ...(dimension !== undefined || aspectRatio !== undefined ? { dimension: dimension || aspectRatio } : {}),
      ...(duration !== undefined || targetDuration !== undefined ? { duration: duration || targetDuration } : {}),
      ...(platform !== undefined ? { platform } : {}),
      ...(hasLogo !== undefined || videoLogo !== undefined || brandLogo !== undefined || logoDataUrl !== undefined || logo !== undefined
        ? { hasLogo: Boolean(hasLogo || videoLogo || brandLogo || logoDataUrl || logo) }
        : {}),
      ...(hasProductPhoto !== undefined || productPhoto !== undefined
        ? { hasProductPhoto: Boolean(hasProductPhoto || productPhoto) }
        : {}),
    });

    const understanding = await understandingSpine.generateAiUnderstanding({
      businessName,
      businessType,
      town,
      brief: String(brief).trim(),
      language: mergedSettings.language,
      brandTone: brandTone || "Warm & Authentic",
      occasion,
      websiteUrl,
      settings: mergedSettings,
      eventContext: hasEvent ? activeEventContext : null,
      userCorrections,
      previousUnderstanding,
      creativeGuardrails: activeGuardrails,
      // Brief Spine v2 fields (brief.md Section 1); absent from older clients and Simple Mode, which reads as none
      targetAudience: typeof targetAudience === "string" ? targetAudience : "",
      briefInputs: briefInputs && typeof briefInputs === "object" ? briefInputs : null,
    });

    // Brief Spine: the polished brief above + the dashboard's fields + Do's and Don'ts + occasion → brief.json
    // (Section 7, after Checkpoint 1), the only thing the Creative Spine reads. Started now, not waited for.
    startBriefJson(pendingBriefKey(req.user.id, understanding), {
      userId: req.user.id,
      form: { ...(req.body || {}), creativeStyle: mergedSettings.creativeStyle, language: mergedSettings.language, aspectRatio: mergedSettings.dimension, duration: mergedSettings.duration },
      understanding,
      creativeGuardrails: activeGuardrails,
      eventContext: hasEvent ? activeEventContext : null,
    });

    if (projectId && existingProject) {
      try {
        await db.saveProject(
          {
            ...existingProject,
            brief: String(brief).trim(),
            language: mergedSettings.language,
            creativeStyle: mergedSettings.creativeStyle,
            productionSettings: understanding.source_settings,
            creativeGuardrails: guardrails.hasActiveGuardrails(activeGuardrails) || bodyGuardrails !== undefined
              ? activeGuardrails
              : existingProject.creativeGuardrails,
            eventContext: hasEvent ? activeEventContext : null,
            aiUnderstanding: understanding,
          },
          req.user.id
        );
      } catch (err) {
        console.warn("[ai-understanding] project association warning:", err.message);
      }
    }

    res.json({
      ok: true,
      status: "success",
      understanding,
      creativeGuardrails: activeGuardrails,
      eventContext: hasEvent ? activeEventContext : null,
    });
  } catch (err) {
    console.error("[api/creative/ai-understanding]", err.message);
    publicErrors.sendError(res, err, { area: "script" });
  }
});

app.put("/api/creative/ai-understanding/:projectId", authRequired, async (req, res) => {
  try {
    const { projectId } = req.params;
    // brief / productionSettings / creativeGuardrails / eventContext: what the studio shows next to this version.
    // The approval is checked against those (the saved project can lag behind an autosave) and saved with them.
    const { understanding, approvalStatus, brief: bodyBrief, productionSettings: bodySettings, creativeGuardrails: bodyGuardrails, eventContext: bodyEvent, briefInputs: bodyInputs } = req.body || {};

    if (!understanding || typeof understanding !== "object") {
      return res.status(400).json({ error: "Structured understanding object is required." });
    }

    const existing = await db.getProjectById(projectId, req.user.id);
    if (!existing) {
      return res.status(404).json({ error: "Project not found or not owned by user." });
    }

    const inputs = {};
    if (typeof bodyBrief === "string" && bodyBrief.trim()) inputs.brief = bodyBrief.trim();
    if (bodySettings && typeof bodySettings === "object") inputs.productionSettings = understandingSpine.normalizeUnderstandingSettings(bodySettings);
    if (bodyGuardrails !== undefined) inputs.creativeGuardrails = guardrails.normalizeCreativeGuardrails(bodyGuardrails, existing.creativeGuardrails);
    if (bodyEvent !== undefined) {
      const ev = bodyEvent ? eventContextUtil.normalizeEventContext(bodyEvent, existing.eventContext) : null;
      inputs.eventContext = ev && eventContextUtil.hasActiveEventContext(ev) ? ev : null;
    }

    if (approvalStatus === "approved") {
      const activeBrief = inputs.brief || existing.brief || understanding.source_brief || "";
      const activeGuardrails = inputs.creativeGuardrails || existing.creativeGuardrails || null;
      const activeSettings = inputs.productionSettings || (existing.creativeDNA && existing.creativeDNA.productionSettings) || null;
      const activeEvent = "eventContext" in inputs ? inputs.eventContext : existing.eventContext || null;
      // the Brief-screen fields, when the studio sends them (older clients don't: then they aren't compared)
      const activeInputs = bodyInputs && typeof bodyInputs === "object" ? bodyInputs : undefined;
      const reasons = understandingSpine.explainUnderstandingOutdated(understanding, activeBrief, activeGuardrails, activeSettings, activeEvent, activeInputs);
      if (reasons.length) {
        console.warn("[ai-understanding] approval refused, inputs changed:", JSON.stringify(reasons));
        return res.status(409).json({
          error: "This version was made from different inputs. Update the analysis, then approve.",
          code: "UNDERSTANDING_OUTDATED",
          reasons,
          detail: understandingSpine.describeOutdatedReasons(reasons),
        });
      }
    }

    const savedU = existing.aiUnderstanding || (existing.creativeDNA && existing.creativeDNA.aiUnderstanding) || {};
    const updated = {
      ...understanding,
      // keep the Brief Spine's brief.json (and what it was built from) if the client didn't send it back
      ...(understanding.brief_json ? {} : savedU.brief_json ? { brief_json: savedU.brief_json, brief_basis: savedU.brief_basis } : {}),
      approval_status: approvalStatus === "approved" ? "approved" : understanding.approval_status || "pending",
      approved_at: approvalStatus === "approved" ? new Date().toISOString() : understanding.approved_at || null,
      updated_at: new Date().toISOString(),
    };

    const saved = await db.saveProject(
      {
        ...existing,
        ...inputs,
        aiUnderstanding: updated,
      },
      req.user.id
    );

    res.json({ ok: true, status: "success", understanding: saved.aiUnderstanding || updated, project: saved });
  } catch (err) {
    console.error("[api/creative/ai-understanding/:projectId]", err.message);
    publicErrors.sendError(res, err, { area: "script" });
  }
});

app.get("/api/creative/ai-understanding/:projectId", authRequired, async (req, res) => {
  try {
    const { projectId } = req.params;
    const project = await db.getProjectById(projectId, req.user.id);
    if (!project) {
      return res.status(404).json({ error: "Project not found or not owned by user." });
    }
    const understanding = project.aiUnderstanding || (project.creativeDNA && project.creativeDNA.aiUnderstanding) || null;
    res.json({ ok: true, status: "success", understanding });
  } catch (err) {
    console.error("[get/api/creative/ai-understanding/:projectId]", err.message);
    publicErrors.sendError(res, err, { area: "script" });
  }
});

// 2) Creative Direction
app.post("/api/creative/directions", authRequired, scriptLimit.middleware, async (req, res) => {
  try {
    const {
      businessName,
      businessType,
      town,
      brief,
      research,
      festival,
      format,
      creativeStyle,
      language,
      dimension,
      aspectRatio,
      duration,
      targetDuration,
      hasLogo,
      videoLogo,
      brandLogo,
      logoDataUrl,
      brandTone,
      projectId,
      aiUnderstanding: clientSuppliedUnderstanding,
      creativeGuardrails: bodyGuardrails,
      eventContext: bodyEventContext,
      briefInputs: bodyBriefInputs,
    } = req.body || {};

    let verifiedUnderstanding = null;
    let activeGuardrails = null;
    let activeEventContext = null;

    // Point 3: Backend checks saved approval status and project ownership before allowing Creative Idea Generation
    // Do NOT trust client-supplied aiUnderstanding as proof of approval
    if (projectId) {
      const project = await db.getProjectById(projectId, req.user.id);
      if (!project) {
        return res.status(403).json({ error: "Project not found or not owned by authenticated user." });
      }
      activeGuardrails = guardrails.normalizeCreativeGuardrails(project.creativeGuardrails);
      activeEventContext = bodyEventContext !== undefined
        ? eventContextUtil.normalizeEventContext(bodyEventContext, project.eventContext)
        : eventContextUtil.normalizeEventContext(project.eventContext);
      const saved = project.aiUnderstanding || (project.creativeDNA && project.creativeDNA.aiUnderstanding) || null;
      if (saved) {
        const currentBrief = brief || project.brief || "";
        const fallbackSettings = (project.creativeDNA && project.creativeDNA.productionSettings) || saved.source_settings || {};
        const activeSettings = understandingSpine.normalizeUnderstandingSettings({
          ...fallbackSettings,
          ...(language !== undefined ? { language } : {}),
          ...(format !== undefined || creativeStyle !== undefined ? { creativeStyle: format || creativeStyle } : {}),
          ...(dimension !== undefined || aspectRatio !== undefined ? { dimension: dimension || aspectRatio } : {}),
          ...(duration !== undefined || targetDuration !== undefined ? { duration: duration || targetDuration } : {}),
          ...(hasLogo !== undefined || videoLogo !== undefined || brandLogo !== undefined || logoDataUrl !== undefined
            ? { hasLogo: Boolean(hasLogo || videoLogo || brandLogo || logoDataUrl) }
            : {}),
        });
        const activeEvent = eventContextUtil.hasActiveEventContext(activeEventContext) ? activeEventContext : null;
        // a stored "outdated" is re-checked against the inputs, not trusted (see reconcileApproval)
        // the Brief-screen fields, compared only when the studio sends them
        const activeInputs = bodyBriefInputs && typeof bodyBriefInputs === "object" ? bodyBriefInputs : undefined;
        const current = understandingSpine.reconcileApproval(saved, currentBrief, activeGuardrails, activeSettings, activeEvent, activeInputs);
        const reasons = understandingSpine.explainUnderstandingOutdated(saved, currentBrief, activeGuardrails, activeSettings, activeEvent, activeInputs);
        if (reasons.length) {
          console.warn("[directions] understanding outdated:", JSON.stringify(reasons));
          return res.status(409).json({
            error: "AI Understanding is outdated because your brief, creative guardrails, event context, or settings changed. Please review and re-approve before generating ideas.",
            code: "UNDERSTANDING_OUTDATED",
            reasons,
            detail: understandingSpine.describeOutdatedReasons(reasons),
            approvalStatus: current.approval_status,
          });
        }
        if (current.approval_status === "approved" || current.approval_status === "auto_approved") {
          verifiedUnderstanding = current;
        } else {
          return res.status(409).json({
            error: "AI Understanding must be approved before generating creative ideas.",
            code: "UNDERSTANDING_NOT_APPROVED",
            approvalStatus: current.approval_status,
            version: current.version || 1,
          });
        }
      }
    } else {
      activeGuardrails = guardrails.normalizeCreativeGuardrails(bodyGuardrails);
      activeEventContext = eventContextUtil.normalizeEventContext(bodyEventContext);
    }

    // Point 2: Ensure mock understanding data can never be used in production
    if (process.env.NODE_ENV === "production" && verifiedUnderstanding && verifiedUnderstanding.is_mock) {
      console.error("[api/creative/directions] refused placeholder (mock) understanding data in production");
      return res.status(400).json({ error: "Please go back to the Understanding step and generate it again before continuing." });
    }

    // Creative Spine — Checkpoint 2 (Insight). Reads brief.json only. Regenerate asks the same stage for new ideas,
    // steered by what the user typed and different from the ones shown; nothing on the project changes.
    const briefJson = await briefForStage(req);
    const regen = regenerateRequest(req.body);
    const insightInput = { brief: briefJson, ...(regen ? { steer: regen.steer, previous: regen.previous } : {}) };
    let cards;
    if (creativeSpine.briefIdea(briefJson)) {
      // The user gave their own idea on the Brief step: Section 5b returns its three versions (Polished, Sharper,
      // Bolder) as the idea cards instead of engine tensions. Regenerate passes the typed note as a constraint.
      let expanded = await creativeSpine.runIdeaExpansion(insightInput);
      const ideaText = (x) => x.versions.map((v) => [v.angle.name, v.angle.plot, v.insight.tension, ...v.angle.hooks.map((h) => `${h.line} ${h.visual} ${h.payoff}`)].join(" "));
      const ideaCheck = guardrailCheck(activeGuardrails, ideaText(expanded), "directions");
      if (ideaCheck && ideaCheck.hasCriticalViolation) expanded = await creativeSpine.runIdeaExpansion({ ...insightInput, correction: violationText(ideaCheck) });
      cards = creativeSpine.ideaExpansionCards(expanded);
    } else {
      let insight = await creativeSpine.runInsight(insightInput);
      const dirCheck = guardrailCheck(activeGuardrails, insight.tensions.map((t) => `${t.insight.tension} ${t.everyday_example} ${t.insight.human_truth}`), "directions");
      if (dirCheck && dirCheck.hasCriticalViolation) insight = await creativeSpine.runInsight({ ...insightInput, correction: violationText(dirCheck) });
      cards = creativeSpine.insightCards(insight);
    }
    // new ids for new cards, so the studio never mistakes one for an old pick
    const stamp = regen ? `_r${Date.now().toString(36)}` : "";
    res.json(stamp ? cards.map((c) => ({ ...c, id: `${c.id}${stamp}` })) : cards);
  } catch (e) {
    console.error("[api/creative/directions]", e.message);
    publicErrors.sendError(res, e, { area: "script" });
  }
});

// 3) Hook Intelligence
app.post("/api/creative/hooks", authRequired, scriptLimit.middleware, async (req, res) => {
  try {
    const { businessName, businessType, brief, direction, language, format, creativeStyle, brandTone, projectId, creativeGuardrails: bodyGuardrails, eventContext: bodyEventContext } = req.body || {};
    const { guardrails: activeGuardrails } = await guardrails.resolveProjectGuardrails({
      db,
      projectId,
      userId: req.user.id,
      fallbackGuardrails: bodyGuardrails,
    });
    const { eventContext: activeEventContext, hasEvent } = await eventContextUtil.resolveProjectEventContext({
      db,
      projectId,
      userId: req.user.id,
      fallbackEventContext: bodyEventContext,
    });
    // Creative Spine — Checkpoint 3 (Angles, each with 2 hooks). Reads brief.json + the Checkpoint 2 pick (only
    // ever a generated idea card; typed text is refused before anything is generated).
    const insight = ideaCardInsight(direction);
    const briefJson = await briefForStage(req);
    // A version of the user's own idea (Section 5b) already is an angle: its two hooks are the openings, and angle
    // generation is skipped. A version card from a brief that no longer has the idea is an old pick.
    if (direction && direction.userIdea && direction.ideaAngle && typeof direction.ideaAngle === "object") {
      if (!creativeSpine.briefIdea(briefJson)) {
        throw Object.assign(new Error("This idea card came from an earlier brief. Go back to Ideas and pick a card again."), { status: 409, code: "IDEA_CARD_REQUIRED" });
      }
      const openings = creativeSpine.ideaVersionOpeningCards(direction, insight, spineContracts.filmFormatFromBrief(briefJson));
      if (openings.length) return res.json(openings);
    }
    const angleInput = { brief: briefJson, insight, framings: Array.isArray(req.body.framings) ? req.body.framings : null };
    let angles = await creativeSpine.runAngles(angleInput);
    const hookCheck = guardrailCheck(activeGuardrails, angles.angles.map((a) => [a.name, a.plot, ...a.hooks.map((h) => `${h.line} ${h.visual} ${h.payoff}`)].join(" ")), "hooks");
    if (hookCheck && hookCheck.hasCriticalViolation) angles = await creativeSpine.runAngles({ ...angleInput, correction: violationText(hookCheck) });
    res.json(creativeSpine.angleCards(angles));
  } catch (e) {
    console.error("[api/creative/hooks]", e.message);
    publicErrors.sendError(res, e, { area: "script" });
  }
});

// 4) Plot Generation
app.post("/api/creative/plots", authRequired, scriptLimit.middleware, async (req, res) => {
  try {
    const { businessName, businessType, brief, direction, hook, format, language, brandTone, projectId, creativeGuardrails: bodyGuardrails, eventContext: bodyEventContext } = req.body || {};
    const { guardrails: activeGuardrails } = await guardrails.resolveProjectGuardrails({
      db,
      projectId,
      userId: req.user.id,
      fallbackGuardrails: bodyGuardrails,
    });
    const { eventContext: activeEventContext, hasEvent } = await eventContextUtil.resolveProjectEventContext({
      db,
      projectId,
      userId: req.user.id,
      fallbackEventContext: bodyEventContext,
    });
    // Creative Spine — Section 4 (Framing). Reads brief.json + the Checkpoint 2 pick.
    const insight = ideaCardInsight(direction);
    const briefJson = await briefForStage(req);
    const framings = await creativeSpine.runFraming({ brief: briefJson, insight });
    res.json(creativeSpine.framingCards(framings));
  } catch (e) {
    console.error("[api/creative/plots]", e.message);
    publicErrors.sendError(res, e, { area: "script" });
  }
});

// 5) Story Architecture & World Building
app.post("/api/creative/story", authRequired, scriptLimit.middleware, async (req, res) => {
  try {
    const { businessName, businessType, town, brief, direction, hook, plot, format, language, brandTone, projectId, creativeGuardrails: bodyGuardrails, eventContext: bodyEventContext } = req.body || {};
    const { guardrails: activeGuardrails } = await guardrails.resolveProjectGuardrails({
      db,
      projectId,
      userId: req.user.id,
      fallbackGuardrails: bodyGuardrails,
    });
    const { eventContext: activeEventContext, hasEvent } = await eventContextUtil.resolveProjectEventContext({
      db,
      projectId,
      userId: req.user.id,
      fallbackEventContext: bodyEventContext,
    });
    // Creative Spine — Checkpoint 4 (Story & format) → concept.json. Reads brief.json + the Checkpoint 2 and 3 picks:
    // a generated idea card, and an opening built on that same card.
    const insight = ideaCardInsight(direction);
    assertOpeningMatchesIdea(hook, insight);
    const briefJson = await briefForStage(req);
    const { angle, ideaSource } = angleFromCard(hook);
    const conceptResult = await creativeSpine.runConcept(
      { brief: briefJson, insight, angle, angles: [angle] },
      { ideaSource }
    );
    const story = creativeSpine.storyResponse(conceptResult, spineContracts.normalizeCreativeStyle(format || req.body.creativeStyle));
    const c = conceptResult.concept.concept;
    story.guardrailReport = guardrailCheck(activeGuardrails, [c.core_idea, ...c.beats, JSON.stringify(c.hook || {}), c.ending_payoff], "story");
    res.json(story);
  } catch (e) {
    console.error("[api/creative/story]", e.message);
    publicErrors.sendError(res, e, { area: "script" });
  }
});

// 6) Master Script Synthesis & Quality Gate
app.post("/api/creative/synthesize-script", authRequired, scriptLimit.middleware, async (req, res) => {
  try {
    const { form, creativeDNA, constraints, avoid, projectId, creativeGuardrails: bodyGuardrails, eventContext: bodyEventContext } = req.body || {};
    if (!form || !form.businessName) throw Object.assign(new Error("Form data with businessName is required."), { status: 400 });
    const validated = validateForm(form);
    const { guardrails: activeGuardrails, project } = await guardrails.resolveProjectGuardrails({
      db,
      projectId,
      userId: req.user.id,
      fallbackGuardrails: bodyGuardrails,
      constraints,
      avoid,
    });
    const activeEventContext = bodyEventContext !== undefined
      ? eventContextUtil.normalizeEventContext(bodyEventContext, project?.eventContext)
      : eventContextUtil.normalizeEventContext(project?.eventContext);
    const hasEvent = eventContextUtil.hasActiveEventContext(activeEventContext);

    if (project && project.aiUnderstanding) {
      const savedSettings = (project.creativeDNA && project.creativeDNA.productionSettings) || null;
      const scriptInputs = [validated.brief || project.brief || "", activeGuardrails, savedSettings, hasEvent ? activeEventContext : null];
      const reasons = understandingSpine.explainUnderstandingOutdated(project.aiUnderstanding, ...scriptInputs);
      const current = understandingSpine.reconcileApproval(project.aiUnderstanding, ...scriptInputs);
      if (reasons.length) {
        console.warn("[synthesize-script] understanding outdated:", JSON.stringify(reasons));
        return res.status(409).json({
          error: "AI Understanding is outdated because your brief, creative guardrails, event context, or settings changed. Please review and re-approve before generating script.",
          code: "UNDERSTANDING_OUTDATED",
          reasons,
          detail: understandingSpine.describeOutdatedReasons(reasons),
        });
      }
      if (current.approval_status !== "approved" && current.approval_status !== "auto_approved") {
        return res.status(409).json({
          error: "AI Understanding must be approved before generating script.",
          code: "UNDERSTANDING_NOT_APPROVED",
        });
      }
    }

    // Script & Storyboard Spine. Reads concept.json (from Checkpoint 4) and the brief.json fields its rules name.
    const conceptJson = (creativeDNA && creativeDNA.story && creativeDNA.story.concept) || req.body.concept || null;
    if (!conceptJson || !conceptJson.concept) {
      return res.status(409).json({
        error: "The story for this film needs to be rebuilt before the script can be written.",
        code: "CONCEPT_MISSING",
      });
    }
    const briefJson = await briefForStage(req, { project: project || null });
    const written = await scriptSpine.writeScript({ concept: conceptJson, brief: spineContracts.briefForScript(briefJson) });
    // script record → campaign_memory (the store the Brief Spine reads as previous campaigns)
    try { store.save(req.user.id, validated.businessName, validated.town, written.record, scriptSpine.headerText(written.header)); } catch (err) { console.warn("[script spine] record not saved:", err.message); }
    res.json(scriptResponse(written, validated, activeGuardrails));
  } catch (e) {
    console.error("[api/creative/synthesize-script]", e.message);
    // the user gets plain sentences (e.failures); what the checks actually found stays in the server log
    if (e.details) console.error("[api/creative/synthesize-script] gate failures:", e.details);
    publicErrors.sendError(res, e, { area: "script", extra: { failures: e.failures || [] } });
  }
});

// 7) Scene-Level AI Rewriter
app.post("/api/creative/rewrite-scene", authRequired, scriptLimit.middleware, async (req, res) => {
  try {
    const { sceneText, sceneIndex, totalScenes, instruction, form, characters, setting, brandTone, projectId, creativeGuardrails: bodyGuardrails, eventContext: bodyEventContext, scriptJson, scriptHeader, storyboardJson } = req.body || {};
    if (!instruction || (!sceneText && !scriptJson)) throw Object.assign(new Error("Scene text and instruction are required."), { status: 400 });
    if (scriptJson && typeof scriptJson === "object" && Array.isArray(scriptJson.scenes)) {
      // Script & Storyboard Spine, S-M12: revise only that scene and re-run the gate on it
      const briefJson = await briefForStage(req).catch(() => null);
      const edited = await scriptSpine.rewriteScene({
        script: scriptJson,
        header: scriptHeader || null,
        brief: briefJson ? spineContracts.briefForScript(briefJson) : null,
        sceneIndex: Number(sceneIndex) || 0,
        instruction,
        storyboard: storyboardJson && typeof storyboardJson === "object" ? storyboardJson : null,
      });
      const { guardrails: g } = await guardrails.resolveProjectGuardrails({ db, projectId, userId: req.user.id, fallbackGuardrails: bodyGuardrails });
      return res.json({
        scene: edited.scene,
        sceneIndex: edited.sceneIndex,
        script_json: edited.script,
        storyboard_json: edited.storyboard,
        frame: edited.frame,
        failures: edited.failures,
        gate: edited.gate,
        notices: edited.notices,
        guardrailReport: guardrails.hasActiveGuardrails(g) ? guardrails.validateOutputAgainstGuardrails({ outputText: edited.scene, stage: "rewrite", guardrails: g }) : null,
      });
    }
    // Older projects (scripts written before the spines) keep the earlier scene editor
    const { guardrails: activeGuardrails } = await guardrails.resolveProjectGuardrails({
      db,
      projectId,
      userId: req.user.id,
      fallbackGuardrails: bodyGuardrails,
    });
    const { eventContext: activeEventContext, hasEvent } = await eventContextUtil.resolveProjectEventContext({
      db,
      projectId,
      userId: req.user.id,
      fallbackEventContext: bodyEventContext,
    });
    const rewritten = await creative.rewriteScene({
      sceneText,
      sceneIndex: Number(sceneIndex) || 0,
      totalScenes: Number(totalScenes) || 4,
      instruction,
      form,
      characters,
      setting,
      brandTone: brandTone || form?.brandTone,
      creativeGuardrails: activeGuardrails,
      eventContext: hasEvent ? activeEventContext : null,
    });
    const guardrailReport = guardrails.hasActiveGuardrails(activeGuardrails)
      ? guardrails.validateOutputAgainstGuardrails({
          outputText: rewritten,
          stage: "rewrite",
          guardrails: activeGuardrails,
        })
      : null;
    res.json({ scene: rewritten, guardrailReport });
  } catch (e) {
    console.error("[api/creative/rewrite-scene]", e.message);
    publicErrors.sendError(res, e, { area: "script" });
  }
});

// ---- 2) start the Magnific flow ----
// 8) Simple Business Studio — 3 Ready-Made Ad Packages
app.post("/api/creative/simple-packages", authRequired, scriptLimit.middleware, async (req, res) => {
  try {
    const {
      businessName,
      businessType,
      town,
      brief,
      targetAudience,
      language,
      creativeStyle,
      brandTone,
      duration,
      aspectRatio,
      dimension,
      hasLogo,
      brandLogo,
      logoDataUrl,
      projectId,
      aiUnderstanding: incomingUnderstanding,
      creativeGuardrails: bodyGuardrails,
      eventContext: bodyEventContext,
    } = req.body || {};
    if (!businessName || !businessName.trim()) {
      return res.status(400).json({ error: "businessName is required." });
    }
    if (!brief || !brief.trim()) {
      return res.status(400).json({ error: "Brief is required." });
    }

    // Load project with ownership check if projectId provided
    let existingProject = null;
    if (projectId) {
      existingProject = await db.getProjectById(projectId, req.user.id);
      if (!existingProject && (await db.projectExists(projectId))) {
        return res.status(403).json({ error: "Project not found or not owned by authenticated user." });
      }
    }

    const activeGuardrails = bodyGuardrails !== undefined
      ? guardrails.normalizeCreativeGuardrails(bodyGuardrails, existingProject?.creativeGuardrails)
      : guardrails.normalizeCreativeGuardrails(existingProject?.creativeGuardrails);

    const activeEventContext = bodyEventContext !== undefined
      ? eventContextUtil.normalizeEventContext(bodyEventContext, existingProject?.eventContext)
      : eventContextUtil.normalizeEventContext(existingProject?.eventContext);
    const hasEvent = eventContextUtil.hasActiveEventContext(activeEventContext);

    const simpleSettings = understandingSpine.normalizeUnderstandingSettings({
      language: language || "English",
      creativeStyle: creativeStyle || "UGC / Creator-style",
      dimension: aspectRatio || dimension || "9:16",
      duration: duration || "20s",
      hasLogo: Boolean(hasLogo || brandLogo || logoDataUrl),
    });

    // Simple Mode: AI Understanding executes internally on the backend and silently refreshes when brief, guardrails, event, or settings change
    let internalUnderstanding = (existingProject && existingProject.aiUnderstanding) || incomingUnderstanding || null;
    const understandingIsStale = internalUnderstanding
      ? understandingSpine.isUnderstandingOutdated(
          internalUnderstanding,
          brief.trim(),
          activeGuardrails,
          simpleSettings,
          hasEvent ? activeEventContext : null
        )
      : true;

    if (!internalUnderstanding || understandingIsStale) {
      try {
        internalUnderstanding = await understandingSpine.generateAiUnderstanding({
          businessName: businessName.trim(),
          businessType: businessType || "Local Business",
          town: town || "",
          brief: brief.trim(),
          language: simpleSettings.language,
          brandTone: brandTone || "Warm & Authentic",
          settings: simpleSettings,
          eventContext: hasEvent ? activeEventContext : null,
          creativeGuardrails: activeGuardrails,
        });
        // Point 4: Use distinct internal status 'auto_approved' rather than explicit user approval 'approved'
        internalUnderstanding.approval_status = "auto_approved";
        internalUnderstanding.approved_at = new Date().toISOString();
      } catch (err) {
        if (process.env.NODE_ENV === "production") {
          console.error("[simple-packages] AI understanding failed in production:", err.message);
          return publicErrors.sendError(res, err, { area: "script" });
        }
        console.warn("[simple-packages] Silent AI understanding warning:", err.message);
      }
    } else {
      internalUnderstanding.approval_status = "auto_approved";
    }

    // Point 2: Ensure mock understanding data can never silently be used in production
    if (process.env.NODE_ENV === "production" && internalUnderstanding && internalUnderstanding.is_mock) {
      console.error("[api/creative/simple-packages] refused placeholder (mock) understanding data in production");
      return res.status(500).json({ error: "Please go back to the Understanding step and generate it again before continuing." });
    }

    // Save internally against the project if projectId provided
    if (projectId && existingProject && (internalUnderstanding || bodyGuardrails !== undefined || bodyEventContext !== undefined)) {
      try {
        await db.saveProject(
          {
            ...existingProject,
            brief: brief.trim(),
            language: simpleSettings.language,
            creativeStyle: simpleSettings.creativeStyle,
            productionSettings: simpleSettings,
            creativeGuardrails: activeGuardrails,
            eventContext: hasEvent ? activeEventContext : null,
            aiUnderstanding: internalUnderstanding || existingProject.aiUnderstanding,
          },
          req.user.id
        );
      } catch (err) {
        console.warn("[simple-packages] project save warning:", err.message);
      }
    }

    const packages = await creative.generateSimpleAdPackages({
      businessName: businessName.trim(),
      businessType: businessType || "Local Business",
      town: town || "",
      brief: brief || "",
      targetAudience: targetAudience || (internalUnderstanding && internalUnderstanding.target_audience) || "",
      language: language || "English",
      creativeStyle: creativeStyle || "UGC / Creator-style",
      brandTone,
      duration: duration || "20s",
      aspectRatio: aspectRatio || dimension || "9:16",
      hasLogo: Boolean(hasLogo || brandLogo || logoDataUrl),
      aiUnderstanding: internalUnderstanding,
      creativeGuardrails: activeGuardrails,
      eventContext: hasEvent ? activeEventContext : null,
    });
    res.json({
      status: "success",
      packages,
      aiUnderstanding: internalUnderstanding,
      creativeGuardrails: activeGuardrails,
      eventContext: hasEvent ? activeEventContext : null,
    });
  } catch (e) {
    console.error("[api/creative/simple-packages]", e.message);
    publicErrors.sendError(res, e, { area: "script" });
  }
});
// Requests for the same video within this time are taken as one press
const SAME_VIDEO_MS = 30 * 1000;
const startingVideos = new Map(); // what is asked for -> promise of { runId, shotCount }, or null when it didn't start
function findSameVideo(userId, what) {
  const key = crypto.createHash("sha256").update(JSON.stringify([userId, what])).digest("hex");
  const first = startingVideos.get(key);
  if (first) return { first, done() {} };
  let finish;
  let finished = false;
  startingVideos.set(key, new Promise((resolve) => { finish = resolve; }));
  return {
    first: null,
    done(runId, shotCount) {
      if (finished) return;
      finished = true;
      finish(runId ? { runId, shotCount } : null);
      if (!runId) startingVideos.delete(key); // it failed: trying again is a new video
      else setTimeout(() => startingVideos.delete(key), SAME_VIDEO_MS).unref();
    },
  };
}

// Whose video it is, saved in the database. If that fails, the person still gets their video: it is remembered here
// and saved as soon as the database answers again.
const unsavedRuns = new Map(); // runId -> { runId, userId }
async function rememberRun(runId, userId, tries = 0) {
  try {
    await db.saveVideoRun(runId, userId, { status: "PENDING" });
    unsavedRuns.delete(runId);
  } catch (e) {
    unsavedRuns.set(runId, { runId, userId });
    console.error(`[run] ${runId} started but could not be saved (try ${tries + 1}): ${e.message}`);
    if (tries < 60) setTimeout(() => rememberRun(runId, userId, tries + 1), 10 * 1000).unref();
  }
}

app.post("/api/run", authRequired, settings.middleware, async (req, res) => {
  let releaseVideo = () => {};
  let creditHold = null;
  let started = false;
  let sameVideo = null;
  try {
    const {
      character1,
      character2,
      setting,
      productPhoto,
      logo,
      duration,
      aspectRatio,
      dimension,
      platform,
      shotSpec,
      product,
      productName,
      specialty,
      brief,
      businessType,
      businessName,
      projectId,
      creativeGuardrails: bodyGuardrails,
    } = req.body || {};
    if (!Array.isArray(req.body && req.body.scenes) || !req.body.scenes.length) throw new Error("No scenes to send.");
    // Every scene is exactly 5 seconds and the end frame is added after generation by the logo flow — it is never
    // a scene. Simple Studio packages saved before this change carry a generated "Outro & Logo" scene; it's left out
    // so the video model isn't asked to draw a logo and the end frame isn't doubled. Story scenes are never dropped.
    const LEGACY_OUTRO = /^\s*SCENE\s*\d+\s*[–-]\s*OUTRO\b|brand outro presenting the official/i;
    const keepScene = req.body.scenes.map((s) => !LEGACY_OUTRO.test(String(s || "")));
    const scenes = req.body.scenes.filter((_, i) => keepScene[i]);
    if (!scenes.length) throw new Error("No scenes to send.");
    const specShots = shotSpec && Array.isArray(shotSpec.shots) && shotSpec.shots.length === keepScene.length
      ? shotSpec.shots.filter((_, i) => keepScene[i])
      : (shotSpec && shotSpec.shots) || null;

    const { guardrails: activeGuardrails } = await guardrails.resolveProjectGuardrails({
      db,
      projectId,
      userId: req.user.id,
      fallbackGuardrails: bodyGuardrails,
    });

    // Validate pre-prompt scenes against Creative Guardrails before invoking Magnific render
    const preRenderGuardrailReport = guardrails.hasActiveGuardrails(activeGuardrails)
      ? guardrails.validateOutputAgainstGuardrails({
          outputText: scenes.join("\n"),
          visualPromptText: scenes.join("\n"),
          stage: "video_prompt",
          guardrails: activeGuardrails,
        })
      : null;

    if (preRenderGuardrailReport && preRenderGuardrailReport.hasCriticalViolation) {
      return res.status(422).json({
        error: `Critical Creative Guardrail violation prevented video rendering: ${preRenderGuardrailReport.automatedChecks.criticalViolations.map((v) => v.explanation).join(" | ")}`,
        code: "GUARDRAIL_VIOLATION",
        guardrailReport: preRenderGuardrailReport,
        failures: preRenderGuardrailReport.automatedChecks.criticalViolations.map((v) => v.explanation),
      });
    }

    // 9:16 unless the owner picked 16:9 or 1:1; the Magnific flow itself is chosen server-side from this
    const platformRatio = typeof platform === "string" ? (platform.includes("16:9") ? "16:9" : platform.includes("1:1") ? "1:1" : null) : null;
    const ratio = aspectRatio || dimension || shotSpec?.project?.aspectRatio || platformRatio || "9:16";
    if (!magnific.ASPECT_RATIOS.includes(ratio)) throw Object.assign(new Error(`Unsupported aspect ratio "${ratio}" — use ${magnific.ASPECT_RATIOS.join(", ")}.`), { status: 400 });
    const img = productPhoto && productPhoto.data ? cleanImage(productPhoto, "Product photo") : null;
    const logoImg = logo && logo.data ? cleanImage(logo, "Logo") : null;

    // Intelligent auto-derivation of setting and characters if missing (e.g., Simple Studio or direct API)
    const bName = (businessName || shotSpec?.project?.businessName || "the business").trim();
    const bCat = (businessType || shotSpec?.project?.businessType || "store").trim();
    const resolvedSetting = (setting || "").trim() || `Modern, well-lit ${bCat} environment at ${bName}`;
    const resolvedChar1 = (character1 || "").trim() || `${bName} Specialist / Representative`;
    const resolvedChar2 = (character2 || "").trim() || "Customer";

    // Resolve product text representation
    const resolvedProduct = resolveProduct({
      product,
      productName,
      specialty,
      brief,
      businessType: businessType || shotSpec?.project?.businessType || shotSpec?.project?.productOrService,
      businessName: businessName || shotSpec?.project?.businessName,
    });

    // Use structured shot spec prompt compilation if available (Separating STATIC WORLD from MOTION)
    let processedScenes;
    if (Array.isArray(specShots) && specShots.length === scenes.length) {
      // Synchronize staticWorld with latest continuity fields from request (continuity edits MUST take effect).
      // The storyboard locks (product, look, palette) come with the shot spec; the same static world goes into
      // every scene prompt, so the room, light and people don't change between scenes.
      const sw = shotSpec.staticWorld || {};
      const effectiveStaticWorld = {
        setting: resolvedSetting,
        characters: [resolvedChar1, resolvedChar2].filter(Boolean).join(" | "),
        businessType: businessType || shotSpec.project?.businessType || bCat,
        style: shotSpec.project?.style || req.body?.creativeStyle || "UGC / Creator-style",
        product: sw.product || "",
        look: sw.style || "",
        palette: sw.palette || "",
        creativeGuardrails: activeGuardrails,
      };

      processedScenes = specShots.map((sh, idx) => {
        const currentSceneText = scenes[idx] || "";
        const parts = extractSceneParts(currentSceneText);
        // Synchronize shot with latest scene text so manual scene edits and AI rewrites are NEVER ignored
        const updatedShot = {
          ...sh,
          primaryAction: parts.visual ? (parts.visual.split(".")[0] ? parts.visual.split(".")[0].trim() + "." : parts.visual) : sh.primaryAction,
          fullVisual: parts.visual || sh.fullVisual,
          cameraMovement: (parts.camera && parts.camera !== "smooth subtle push-in") ? parts.camera : (sh.cameraMovement || parts.camera),
          dialogue: parts.dialogue !== "None" ? parts.dialogue : (sh.dialogue || "None"),
          // the Screen / UI asset from the scene as it stands now (an edit to that bullet takes effect; scripts saved
          // before Script Spine 3.0.0 call it "UI / in-scene text")
          inSceneText: /(Screen\s*\/\s*UI asset|UI\s*\/\s*in-scene text):/i.test(currentSceneText) ? inSceneTextOf(currentSceneText) : (sh.inSceneText || ""),
        };

        return compileShotPrompt(updatedShot, effectiveStaticWorld, {
          duration: duration || `${scenes.length * 5}s`,
          shotCount: scenes.length,
          sceneIndex: idx,
          aspectRatio: ratio,
          platform: platform,
          style: shotSpec.project?.style || req.body?.creativeStyle,
          format: shotSpec.format,
          creativeGuardrails: activeGuardrails,
        });
      });
    } else {
      // Robust fallback to continuous scene compilation
      processedScenes = scenes.map((sc, idx) => sceneForGeneration(sc, {
        setting: resolvedSetting,
        character1: resolvedChar1,
        character2: resolvedChar2,
        duration: duration || `${scenes.length * 5}s`,
        sceneIndex: idx,
        sceneCount: scenes.length,
        aspectRatio: ratio,
        platform: platform,
        businessType: businessType || shotSpec?.project?.businessType || resolvedProduct,
        language: shotSpec?.project?.language || "English",
        creativeGuardrails: activeGuardrails,
      }));
    }

    const twin = findSameVideo(req.user.id, req.body); // everything that was sent, photos included
    if (twin.first) {
      const made = await twin.first;
      if (made) return res.json({ runId: made.runId, shotCount: made.shotCount, guardrailReport: preRenderGuardrailReport });
    }
    sameVideo = twin;

    // last check before anything is spent: the user's videos for today
    try {
      releaseVideo = await renderLimit.reserve(req.user, db.countVideoRunsSince);
    } catch (e) {
      if (e.code !== "DAILY_VIDEO_LIMIT" && e.code !== "TOTAL_VIDEO_LIMIT") throw e;
      console.log(`[run] user ${req.user.id} refused: ${e.code}`);
      return res.status(e.status).json({ error: e.userMessage, code: e.code, limit: e.limit });
    }

    // then the credits, taken before the render starts and given back below if it doesn't
    try {
      creditHold = await credits.hold(req.user, processedScenes.length);
    } catch (e) {
      if (e.code !== "NOT_ENOUGH_CREDITS") throw e;
      return res.status(e.status).json({ error: e.userMessage, code: e.code, cost: e.cost, balance: e.balance });
    }

    // the same video asked for twice (a double click, a page sent again) is one video: both get the same answer
    const runId = await magnific.startRun({
      scenes: processedScenes,
      character1: resolvedChar1,
      character2: resolvedChar2,
      setting: resolvedSetting,
      product: resolvedProduct,
      productName: resolvedProduct,
      productDataUrl: img ? `data:${img.mime};base64,${img.data}` : null,
      logoDataUrl: logoImg ? `data:${logoImg.mime};base64,${logoImg.data}` : null,
      aspectRatio: ratio,
    });
    started = true;
    await credits.attachRun(creditHold, runId);
    // Persist runId association with authenticated user immediately
    // The video is being made now, so nothing below may turn into an error for the user
    await rememberRun(runId, req.user.id);
    if (sameVideo) sameVideo.done(runId, processedScenes.length);
    res.json({ runId, shotCount: processedScenes.length, guardrailReport: preRenderGuardrailReport });
  } catch (e) {
    console.error("[run]", e.message);
    if (creditHold && !started) await credits.refundHold(creditHold, "The video did not start");
    publicErrors.sendError(res, e, { area: "video" });
  } finally {
    releaseVideo();
    if (sameVideo) sameVideo.done(null); // does nothing once the video has started
  }
});

// ---- the user's credits: balance, prices and history ({ enabled: false } while credits are off) ----
app.get("/api/credits", authRequired, settings.middleware, async (req, res) => {
  try {
    res.set("Cache-Control", "no-store");
    res.json(await credits.summary(req.user));
  } catch (e) {
    publicErrors.sendError(res, e, { area: "general" });
  }
});

app.use("/api/admin", settings.middleware, admin.createAdminRouter({ authRequired }));

app.post("/api/credits/redeem", authRequired, settings.middleware, async (req, res) => {
  try {
    res.json(await credits.redeem(req.user, req.body?.code));
  } catch (e) {
    if (e.userMessage) return res.status(e.status).json({ error: e.userMessage, code: e.code });
    publicErrors.sendError(res, e, { area: "general" });
  }
});

// ---- 3) poll a run ----
const videoOwnership = new Map(); // videoUrl -> { userId, runId, createdAt }
const downloadTickets = new Map(); // ticketId -> { userId, videoUrl, expiresAt, used }
const DOWNLOAD_TICKET_TTL_MS = 60 * 1000; // 60 seconds

function cleanExpiredTickets() {
  const now = Date.now();
  for (const [k, v] of downloadTickets) {
    if (v.expiresAt <= now || v.used) {
      downloadTickets.delete(k);
    }
  }
}

// Hosts a finished video may be downloaded from. Magnific delivers renders from Freepik's CDN,
// pikaso.cdnpk.net (with an expiring token) — it was missing here, so every video not yet copied to
// permanent storage failed with "Unapproved or invalid video storage host".
// Permanent copies are only accepted inside our own Supabase Storage bucket (engine/videoStore.js).
// VIDEO_HOSTS_EXTRA=host1,host2 adds exact hostnames without a code change.
const APPROVED_VIDEO_HOSTS = ["cdn.example.com", "pikaso.cdnpk.net", "magnific.com", "magnific.ai", "storage.googleapis.com"];
const APPROVED_VIDEO_HOST_SUFFIXES = [".magnific.com", ".magnific.ai", ".cloudfront.net", ".amazonaws.com", ".storage.googleapis.com", ".googleusercontent.com"];

function isApprovedVideoHost(urlString) {
  try {
    const parsed = new URL(urlString);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    const disallowed = isDisallowedUrl(urlString);
    if (disallowed) return false;
    const host = parsed.hostname.toLowerCase();
    const extra = String(process.env.VIDEO_HOSTS_EXTRA || "").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);
    return (
      APPROVED_VIDEO_HOSTS.includes(host) ||
      extra.includes(host) ||
      APPROVED_VIDEO_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix)) ||
      (videoStore.isStoredUrl(urlString) && host === videoStore.storageHost())
    );
  } catch {
    return false;
  }
}

// ---- our copy of each finished video (engine/videoStorage.js) ----
// When a project is saved with its finished video, the server downloads that video and stores it at
// videos/<userId>/<projectId>.mp4: the user id is the session's, the project id the one just saved under that user,
// and the video must be a render link from that user's own run. Nothing in a request names a path. A failed
// download or upload is logged and the project keeps its render link: the render still succeeded. The next save
// of the project tries again.
const MAX_VIDEO_COPY_BYTES = 100 * 1024 * 1024;
const VIDEO_COPY_TIMEOUT_MS = 180000;
const videoCopies = new Map(); // projectId -> Promise
let copyTurn = Promise.resolve(); // one at a time: each copy holds a whole video in memory
function scheduleVideoCopy(project, userId) {
  if (!project || !project.id || !project.videoUrl || project.videoStorageKey || !userId) return null;
  if (!videoStorage.isConfigured() || videoCopies.has(project.id)) return videoCopies.get(project.id) || null;
  const started = Date.now();
  const copy = async () => {
    if (!(await db.userRenderedVideoUrl(userId, project.videoUrl))) return null; // not this user's render
    if (!isApprovedVideoHost(project.videoUrl)) throw new Error("render link is not on an approved video host");
    const src = await netguard.safeFetch(project.videoUrl, { timeoutMs: VIDEO_COPY_TIMEOUT_MS, maxBytes: MAX_VIDEO_COPY_BYTES, headers: { Accept: "video/*,*/*" } });
    if (!src.ok || !src.body || !src.body.length) throw new Error(`download failed (HTTP ${src.status})`);
    const type = String((src.headers && src.headers["content-type"]) || "").split(";")[0].trim();
    const stored = await videoStorage.storeVideo({ userId, projectId: project.id, body: src.body, contentType: /^video\/[\w.+-]+$/.test(type) ? type : "video/mp4" });
    const recorded = await db.setProjectVideoStorage(project.id, userId, stored);
    // the project (or the whole account) was deleted while its video was being copied: don't leave the file behind
    if (!recorded && !(await db.projectExists(project.id))) {
      await videoStorage.deleteVideo(stored.key);
      console.log(`[video copy] project ${project.id} was deleted during the copy: stored file removed`);
      return null;
    }
    console.log(`[video copy] project ${project.id}: ${stored.bytes} bytes stored in ${Math.round((Date.now() - started) / 100) / 10}s${recorded ? "" : " (not recorded: no storage column)"}`);
    return stored;
  };
  const job = copyTurn.then(copy)
    .catch((e) => {
      console.error(`[video copy] project ${project.id}: ${e.message} — keeping the render link`);
      return null;
    })
    .finally(() => videoCopies.delete(project.id));
  videoCopies.set(project.id, job);
  copyTurn = job;
  return job;
}

// The file to remove when a project goes: the recorded key, or, for a project with a video whose copy was never
// recorded (Postgres without projects.video_storage_key), the key its copy is always stored under. Deleting a file
// that isn't there is harmless.
function storedVideoKeyOf(p, userId) {
  if (!p || !videoStorage.isConfigured()) return null;
  if (p.videoStorageKey) return videoStorage.keyBelongsTo(p.videoStorageKey, userId) ? p.videoStorageKey : null;
  if (!p.videoUrl) return null;
  try { return videoStorage.videoKey(userId, p.id); } catch { return null; }
}

// What the browser sees of a project: whether our copy exists, never where it is
function publicProject(p) {
  if (!p || typeof p !== "object") return p;
  const { videoStorageKey, videoStoredAt, videoStorageBytes, ...rest } = p;
  return { ...rest, videoStored: Boolean(videoStorageKey) };
}

app.get("/api/status/:runId", authRequired, settings.middleware, async (req, res) => {
  try {
    const runRecord = unsavedRuns.get(req.params.runId) || (await db.getVideoRun(req.params.runId));
    if (!runRecord) {
      return res.status(404).json({ error: "Video generation run not found." });
    }
    if (runRecord.userId !== req.user.id) {
      return res.status(403).json({ error: "Access denied. You do not own this video generation task." });
    }

    const s = await magnific.runStatus(req.params.runId);
    if (s.failed) {
      // The provider's own words (and the alert) are in the log; the user gets plain language and the run ends
      const pub = publicErrors.publicMessage(s.failure, { area: "video" });
      console.error(`[render] run ${req.params.runId} failed for user ${req.user.id} (${s.status}): ${s.error} -> ${pub.code}`);
      // a failed render doesn't use up one of the user's videos for today (engine/renderLimit.js)
      await db.updateVideoRun(req.params.runId, { status: "FAILED" }).catch((e) => console.error(`[render] could not mark ${req.params.runId} failed: ${e.message}`));
      await credits.refundRun(req.params.runId, "The video could not be made");
      res.locals.publicErrorChecked = true;
      return res.json({ status: s.status, failed: true, videoUrl: "", error: pub.error, code: pub.code });
    }
    if (s.videoUrl) {
      // The render link is recorded as it came (projects keep it untouched as the fallback). Our own copy is made
      // when the finished video is saved to its project (scheduleVideoCopy), under that user's and project's path.
      const videoUrl = s.videoUrl;
      if (videoOwnership.size > 5000) videoOwnership.delete(videoOwnership.keys().next().value);
      videoOwnership.set(videoUrl, { userId: runRecord.userId, runId: req.params.runId, createdAt: Date.now() });
      await db.updateVideoRun(req.params.runId, { videoUrl, status: s.status });
      await credits.settleRun(req.params.runId);
      return res.json({ status: s.status, failed: false, videoUrl, sourceVideoUrl: s.videoUrl, archived: false });
    }
    res.json({ status: s.status, failed: false, videoUrl: s.videoUrl || "" });
  } catch (e) {
    publicErrors.sendError(res, e, { area: "video" });
  }
});

// ---- Issue short-lived, single-purpose download ticket ----
app.post("/api/download/ticket", authRequired, async (req, res) => {
  cleanExpiredTickets();
  const url = String(req.body?.url || req.body?.videoUrl || "").trim();
  if (!url) return res.status(400).json({ error: "Missing video URL." });

  // 1. SSRF and approved video storage host check
  if (!isApprovedVideoHost(url)) {
    return res.status(400).json({ error: "Unapproved or invalid video storage host." });
  }

  // 2. Ownership verification: in-memory registry or database check
  const inMemoryRecord = videoOwnership.get(url);
  let isOwner = inMemoryRecord && inMemoryRecord.userId === req.user.id;
  if (!isOwner) {
    isOwner = await db.userOwnsVideoUrl(req.user.id, url);
  }

  if (!isOwner) {
    if (inMemoryRecord || (await db.isVideoUrlRegistered(url))) {
      return res.status(403).json({ error: "Access denied. You do not own this video." });
    }
    return res.status(404).json({ error: "Video not found or access denied." });
  }

  const ticketId = `dl_${crypto.randomBytes(24).toString("hex")}`;
  const expiresAt = Date.now() + DOWNLOAD_TICKET_TTL_MS;
  downloadTickets.set(ticketId, {
    userId: req.user.id,
    videoUrl: url,
    expiresAt,
    used: false,
  });

  res.json({
    success: true,
    ticket: ticketId,
    expiresAt,
    downloadUrl: `/api/download?ticket=${encodeURIComponent(ticketId)}`,
  });
});

async function fetchApprovedVideo(initialUrl, maxRedirects = 5) {
  let currentUrl = initialUrl;
  let hops = 0;

  while (hops <= maxRedirects) {
    if (!isApprovedVideoHost(currentUrl)) {
      throw Object.assign(
        new Error(`Redirect destination host not permitted: ${currentUrl}`),
        { status: 400 }
      );
    }

    // the video host gets 20 seconds to start answering; the download itself may take longer
    const starting = new AbortController();
    const timer = setTimeout(() => starting.abort(new Error("The video host did not answer in time.")), 20 * 1000);
    let res;
    try {
      res = await fetch(currentUrl, { redirect: "manual", signal: starting.signal });
    } finally {
      clearTimeout(timer);
    }

    if ([301, 302, 303, 307, 308].includes(res.status)) {
      hops++;
      if (hops > maxRedirects) {
        throw Object.assign(new Error("Too many redirects during video download."), { status: 502 });
      }
      const location = res.headers.get("location");
      if (!location) {
        throw Object.assign(new Error("Redirect missing location header."), { status: 502 });
      }
      const nextUrl = new URL(location, currentUrl).toString();
      if (!isApprovedVideoHost(nextUrl)) {
        throw Object.assign(
          new Error(`Redirect destination host not permitted: ${nextUrl}`),
          { status: 400 }
        );
      }
      currentUrl = nextUrl;
      continue;
    }

    return res;
  }
}

// ---- 4) stream the finished video (user-isolated & host-allowlisted) ----
app.get("/api/download", async (req, res) => {
  cleanExpiredTickets();
  const ticketId = String(req.query.ticket || "").trim();
  const token = extractToken(req);

  let targetUrl = "";

  if (ticketId) {
    const ticketRecord = downloadTickets.get(ticketId);
    if (!ticketRecord) {
      return res.status(401).json({ error: "Invalid or expired download ticket." });
    }
    if (ticketRecord.expiresAt <= Date.now()) {
      downloadTickets.delete(ticketId);
      return res.status(401).json({ error: "Download ticket has expired." });
    }
    if (ticketRecord.used) {
      downloadTickets.delete(ticketId);
      return res.status(401).json({ error: "Download ticket has already been used." });
    }
    ticketRecord.used = true;
    targetUrl = ticketRecord.videoUrl;
  } else if (token) {
    const user = await db.getUserBySessionToken(token);
    if (!user) {
      return res.status(401).json({ error: "Invalid or expired session token." });
    }
    const url = String(req.query.url || "").trim();
    if (!url) return res.status(400).json({ error: "Missing video URL." });

    if (!isApprovedVideoHost(url)) {
      return res.status(400).json({ error: "Unapproved or invalid video storage host." });
    }

    const inMemoryRecord = videoOwnership.get(url);
    let isOwner = inMemoryRecord && inMemoryRecord.userId === user.id;
    if (!isOwner) {
      isOwner = await db.userOwnsVideoUrl(user.id, url);
    }

    if (!isOwner) {
      if (inMemoryRecord || (await db.isVideoUrlRegistered(url))) {
        return res.status(403).json({ error: "Access denied. You do not own this video." });
      }
      return res.status(404).json({ error: "Video not found or access denied." });
    }
    targetUrl = url;
  } else {
    return res.status(401).json({ error: "Authentication or valid download ticket required." });
  }

  if (!isApprovedVideoHost(targetUrl)) {
    return res.status(400).json({ error: "Unapproved or invalid video storage host." });
  }

  try {
    const r = await fetchApprovedVideo(targetUrl);
    if (!r.ok || !r.body) return res.status(502).json({ error: `Video fetch failed (HTTP ${r.status})` });
    res.setHeader("Content-Disposition", 'attachment; filename="commercial_video.mp4"');
    res.setHeader("Content-Type", r.headers.get("content-type") || "video/mp4");
    if (r.headers.get("content-length")) res.setHeader("Content-Length", r.headers.get("content-length"));
    // If the host drops the video halfway, or the person closes the page, only this download ends. A plain pipe()
    // would leave the error unheard, and Node stops the whole server for that.
    pipeline(Readable.fromWeb(r.body), res, (err) => {
      if (err && err.code !== "ERR_STREAM_PREMATURE_CLOSE") console.error("[download] ended early:", err.message);
    });
  } catch (e) {
    publicErrors.sendError(res, e, { area: "video" });
  }
});

// ---- health for uptime monitors: 503 while a provider is out (credits, quota, rate limit, refused key…) ----
// Public, so it says only "ok" / "unavailable" per service; the reason is in the log and the alert email.
app.get("/api/health", (req, res) => {
  const providers = providerAlerts.getProviderHealth();
  const degraded = Object.values(providers).some((state) => state !== "ok");
  res.set("Cache-Control", "no-store");
  res.status(degraded ? 503 : 200).json({ status: degraded ? "degraded" : "ok", services: { script: providers.script, video: providers.video } });
});

// ---- small config probe for the UI ----
app.get("/api/config", settings.middleware, (req, res) => {
  res.json({
    credits: { on: credits.isEnabled(), forNewUsers: credits.freeCredits() },
    anthropic: !!process.env.ANTHROPIC_API_KEY,
    magnific: !!process.env.MAGNIFIC_API_KEY,
    hooksPulled: HOOKS_PULLED,
    database: db.isPostgresConfigured() ? "postgresql" : "file_store",
  });
});



// ---- Authentication Endpoints (Phase C) ----

app.post("/api/auth/signup", limits.perVisitor("signup", 20), async (req, res) => {
  let createdUser = null;
  try {
    const { email, password, name, businessName, businessType, town } = req.body || {};
    
    // 1. Create user record (defaults to email_verified = false)
    const user = await db.createUser({ email, password, name });
    createdUser = user;

    // Optional default business
    if (businessName && String(businessName).trim()) {
      await db.saveBusiness({
        businessName,
        businessType: businessType || "Retail Store",
        town: town || "",
      }, user.id);
    }

    // 2. Generate email verification token (30-minute expiry, hash stored in DB)
    const tokenRecord = await db.createEmailVerificationToken(user.id);

    // 3. Construct verification link with configured APP_BASE_URL
    const baseUrl = emailService.getAppBaseUrl(req);
    const verifyUrl = `${baseUrl}/verify-email?token=${encodeURIComponent(tokenRecord.rawToken)}`;

    // 4. Send verification email via Resend
    const emailResult = await emailService.sendVerificationEmail({
      to: user.email,
      name: user.name,
      verifyUrl,
    });

    if (!emailResult.success) {
      // Safe cleanup: delete the newly created unverified account and associated business/tokens
      try {
        await db.deleteUser(user.id);
      } catch (cleanupErr) {
        console.error("[signup-cleanup-error]", cleanupErr.message);
      }
      console.error("[email] verification email failed:", emailResult.error, emailResult.statusCode || ""); // the provider's words stay in the log
      return res.status(502).json({
        error: "We could not send your verification email. Please check your email address and try again.",
      });
    }

    // 5. Successful response without session token
    res.json({
      success: true,
      status: "pending_verification",
      email: user.email,
      message: "Please check your inbox to verify your email address.",
    });
  } catch (err) {
    if (createdUser && createdUser.id) {
      try {
        await db.deleteUser(createdUser.id);
      } catch (cleanupErr) {
        console.error("[signup-cleanup-error]", cleanupErr.message);
      }
    }
    publicErrors.sendError(res, err, { area: "general", defaultStatus: 400 });
  }
});

// ---- Email Verification Endpoint ----
app.post("/api/auth/verify-email", limits.perVisitor("verify", 60), async (req, res) => {
  try {
    const { token } = req.body || {};
    if (!token || typeof token !== "string" || !token.trim()) {
      return res.status(400).json({
        success: false,
        code: "TOKEN_REQUIRED",
        error: "Verification token is required.",
      });
    }

    const trimmedToken = token.trim();
    const verifiedUser = await db.markEmailAsVerified(trimmedToken);

    if (!verifiedUser) {
      return res.status(400).json({
        success: false,
        code: "TOKEN_INVALID",
        error: "This verification link is invalid or has already been used.",
      });
    }

    // Automatically create authenticated session upon successful email verification
    const sessionToken = await db.createSession(verifiedUser.id);
    const businesses = await db.getBusinessesForUser(verifiedUser.id);
    const projects = await db.getProjectsForUser(verifiedUser.id);

    return res.json({
      success: true,
      code: "VERIFIED_SUCCESS",
      message: "Your email has been verified successfully!",
      email: verifiedUser.email,
      user: verifiedUser,
      token: sessionToken,
      businesses,
      projects,
    });
  } catch (err) {
    const message = err.message || "";
    if (message.includes("has expired")) {
      return res.status(400).json({
        success: false,
        code: "TOKEN_EXPIRED",
        error: "This verification link has expired. Please request a new one.",
      });
    }
    if (message.includes("already been used")) {
      return res.status(400).json({
        success: false,
        code: "TOKEN_ALREADY_USED",
        error: "This verification link is invalid or has already been used.",
      });
    }
    if (message.includes("token not found") || message.includes("not match") || message.includes("is required")) {
      return res.status(400).json({
        success: false,
        code: "TOKEN_INVALID",
        error: "This verification link is invalid or has already been used.",
      });
    }

    return res.status(500).json({
      success: false,
      code: "SERVER_ERROR",
      error: "Unable to verify email at this moment. Please try again.",
    });
  }
});

// ---- Resend Email Verification Endpoint ----
app.post("/api/auth/resend-verification", limits.perVisitor("resend", 20), async (req, res) => {
  try {
    let { email } = req.body || {};
    // An expired link can ask for a new one by its own token: the new link goes to that account's inbox,
    // and the email address is never revealed to whoever holds the old link
    const expiredToken = req.body && typeof req.body.token === "string" ? req.body.token.trim() : "";
    if (!email && expiredToken) {
      const tok = await db.getVerificationTokenByHash(db.hashVerificationToken(expiredToken));
      const owner = tok && (await db.findUserById(tok.userId));
      if (owner) email = owner.email;
    }
    if (!email || typeof email !== "string" || !email.trim() || !email.includes("@")) {
      return res.status(400).json({
        success: false,
        code: "EMAIL_REQUIRED",
        error: "A valid email address is required.",
      });
    }

    const cleanEmail = email.trim().toLowerCase();
    // Someone who only typed an email gets the same answers whether or not it has an account: one try a minute, then
    // "if it needs one, a link is on its way". The holder of an old link gets the exact answer.
    const sameForAll = !expiredToken;
    const sentAnswer = () => res.json({ success: true, message: "If this email address still needs verifying, a new link is on its way." });
    if (sameForAll) {
      const t = limits.take(`resend:${cleanEmail}`, 1, limits.MINUTE);
      if (!t.ok) return res.status(429).json({ success: false, code: "RATE_LIMITED", error: `Please wait ${t.retryAfter} seconds before requesting another verification email.`, retryAfter: t.retryAfter });
    }
    const user = await db.findUserByEmail(cleanEmail);
    if (sameForAll && (!user || user.emailVerified)) return sentAnswer();

    if (!user) {
      return res.status(404).json({
        success: false,
        code: "USER_NOT_FOUND",
        error: "No account found with this email address.",
      });
    }

    if (user.emailVerified) {
      return res.status(400).json({
        success: false,
        code: "ALREADY_VERIFIED",
        message: "This email address is already verified. You can log in directly.",
      });
    }

    // Rate limiting / Cooldown check (60-second cooldown based on most recent token)
    const latestToken = await db.getLatestVerificationTokenForUser(user.id);
    if (latestToken && latestToken.createdAt) {
      const elapsedSec = (Date.now() - new Date(latestToken.createdAt).getTime()) / 1000;
      if (elapsedSec < 60) {
        if (sameForAll) return sentAnswer(); // the last one was sent moments ago
        const waitSec = Math.ceil(60 - elapsedSec);
        return res.status(429).json({
          success: false,
          code: "RATE_LIMITED",
          error: `Please wait ${waitSec} seconds before requesting another verification email.`,
          retryAfter: waitSec,
        });
      }
    }

    // Generate fresh token (invalidates previous unused tokens for this user)
    const tokenRecord = await db.createEmailVerificationToken(user.id);

    // Build verification URL with configured or inferred base URL
    const baseUrl = emailService.getAppBaseUrl(req);
    const verifyUrl = `${baseUrl}/verify-email?token=${encodeURIComponent(tokenRecord.rawToken)}`;

    // Dispatch verification email via Resend
    const emailResult = await emailService.sendVerificationEmail({
      to: user.email,
      name: user.name,
      verifyUrl,
    });

    if (!emailResult.success) {
      console.error("[email] verification email failed:", emailResult.error, emailResult.statusCode || ""); // the provider's words stay in the log
      return res.status(502).json({
        success: false,
        code: "DELIVERY_FAILED",
        error: "Failed to send verification email. Please try again shortly.",
      });
    }

    if (sameForAll) return sentAnswer();
    return res.json({
      success: true,
      message: "A new verification link has been sent to your email address.",
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      code: "SERVER_ERROR",
      error: "Unable to resend verification email at this moment. Please try again.",
    });
  }
});

// ---- Password reset ----
// 1) Request a link. Always the same answer, so it can't be used to find out who has an account.
const FORGOT_PASSWORD_MESSAGE = "If an account exists for that email, we've sent a link to reset your password. It expires in 30 minutes.";
app.post("/api/auth/forgot-password", limits.perVisitor("forgot", 20), async (req, res) => {
  const email = String((req.body && req.body.email) || "").trim().toLowerCase();
  if (!email || !email.includes("@")) {
    return res.status(400).json({ success: false, code: "EMAIL_REQUIRED", error: "Please enter your email address." });
  }
  try {
    const user = await db.findUserByEmail(email);
    if (user) {
      // one email a minute per account, so the endpoint can't be used to flood an inbox
      const latest = await db.getLatestPasswordResetTokenForUser(user.id);
      const recent = latest && latest.createdAt && Date.now() - new Date(latest.createdAt).getTime() < 60 * 1000;
      if (!recent) {
        const tokenRecord = await db.createPasswordResetToken(user.id);
        const resetUrl = `${emailService.getAppBaseUrl(req)}/reset-password?token=${encodeURIComponent(tokenRecord.rawToken)}`;
        // an account made with Google has no password: the same link sets one (the email says so)
        const setPassword = !(user.passwordHash && user.salt);
        const result = await emailService.sendPasswordResetEmail({ to: user.email, name: user.name, resetUrl, setPassword });
        if (!result.success) console.error("[forgot-password] email delivery failed:", result.error);
      }
    }
  } catch (err) {
    console.error("[forgot-password]", err.message);
  }
  res.json({ success: true, message: FORGOT_PASSWORD_MESSAGE });
});

// 2) The reset screen checks its link first, so an expired or used link says so before any typing
app.post("/api/auth/reset-password/check", limits.perVisitor("reset-check", 60), async (req, res) => {
  const token = String((req.body && req.body.token) || "").trim();
  const state = token ? await db.checkPasswordResetToken(token) : "invalid";
  const codes = { valid: "TOKEN_VALID", expired: "TOKEN_EXPIRED", used: "TOKEN_ALREADY_USED", invalid: "TOKEN_INVALID" };
  res.json({ valid: state === "valid", code: codes[state] });
});

// 3) Set the new password. The token is consumed (works once), every other session is signed out,
//    and the user is signed in on this device — the link proved they own the inbox.
app.post("/api/auth/reset-password", limits.perVisitor("reset", 30), async (req, res) => {
  try {
    const token = String((req.body && req.body.token) || "").trim();
    const password = (req.body && req.body.password) || "";
    const user = await db.resetPasswordWithToken(token, password);
    const sessionToken = await db.createSession(user.id);
    res.json({
      success: true,
      message: "Your password has been reset.",
      user,
      token: sessionToken,
      businesses: await db.getBusinessesForUser(user.id),
      projects: await db.getProjectsForUser(user.id),
    });
  } catch (err) {
    const status = err.code ? 400 : 500;
    res.status(status).json({ success: false, code: err.code || "SERVER_ERROR", error: err.code ? err.message : "Unable to reset your password right now. Please try again." });
  }
});

// Signed-in password change from Account settings. Other devices are signed out; this one stays in.
app.post("/api/auth/change-password", authRequired, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    await db.changePassword(req.user.id, currentPassword, newPassword, req.sessionToken);
    res.json({ success: true, message: "Password updated. Other devices have been signed out." });
  } catch (err) {
    const status = err.code === "WRONG_PASSWORD" ? 403 : err.code ? 400 : 500;
    res.status(status).json({
      success: false,
      code: err.code || "SERVER_ERROR",
      error: err.code ? err.message : "Unable to change your password right now. Please try again.",
    });
  }
});

// Login needs a verified email (including accounts made before verification existed) in production.
// EMAIL_VERIFICATION_REQUIRED=true|false overrides; local development defaults to off, so a machine
// without a Resend key can still log in to existing accounts.
function isEmailVerificationRequired() {
  const v = String(process.env.EMAIL_VERIFICATION_REQUIRED || "").trim().toLowerCase();
  if (v === "true") return true;
  if (v === "false") return false;
  return process.env.NODE_ENV === "production";
}

// Email a fresh verification link, unless one was sent in the last 60 seconds (same cooldown as resend)
async function sendFreshVerificationLink(user, req) {
  const latest = await db.getLatestVerificationTokenForUser(user.id);
  if (latest && latest.createdAt && Date.now() - new Date(latest.createdAt).getTime() < 60 * 1000) return false;
  const tokenRecord = await db.createEmailVerificationToken(user.id);
  const verifyUrl = `${emailService.getAppBaseUrl(req)}/verify-email?token=${encodeURIComponent(tokenRecord.rawToken)}`;
  const result = await emailService.sendVerificationEmail({ to: user.email, name: user.name, verifyUrl });
  return Boolean(result.success);
}

// Wrong passwords: a few tries for one email from one place, then a wait. More are allowed for one email from everywhere
// (so a stranger can't easily lock someone out) and for one place (an office shares one address). A correct password
// clears that email's count.
const LOGIN_WINDOW = 10 * limits.MINUTE;
app.post("/api/auth/login", limits.perVisitor("login", 100, LOGIN_WINDOW), async (req, res) => {
  try {
    const { email, password } = req.body || {};
    const who = String(email || "").trim().toLowerCase().slice(0, 254);
    const here = `login:${who}:${limits.clientAddress(req)}`;
    for (const [key, max] of [[here, 8], [`login:${who}`, 40]]) {
      const t = limits.take(key, max, LOGIN_WINDOW);
      if (!t.ok) return limits.tooMany(res, t.retryAfter, "Too many login attempts");
    }
    const user = await db.authenticateUser({ email, password });
    limits.forget(here);
    limits.forget(`login:${who}`);
    // Correct password but unverified email: no session yet — send a link and ask the user to verify
    if (isEmailVerificationRequired() && !user.emailVerified) {
      let verificationSent = false;
      try {
        verificationSent = await sendFreshVerificationLink(user, req);
      } catch (e) {
        console.error("[login] could not send verification link:", e.message);
      }
      return res.status(403).json({
        code: "EMAIL_NOT_VERIFIED",
        email: user.email,
        verificationSent,
        error: "Please verify your email address to log in. We've sent a verification link to your inbox.",
      });
    }
    const token = await db.createSession(user.id);
    const businesses = await db.getBusinessesForUser(user.id);
    const projects = await db.getProjectsForUser(user.id);

    res.json({
      status: "success",
      user,
      token,
      businesses,
      projects,
    });
  } catch (err) {
    publicErrors.sendError(res, err, { area: "general", defaultStatus: 401 });
  }
});

// ---- Continue with Google (engine/googleAuth.js) ----
// 1) Start: send the browser to Google with a fresh state (also in an HttpOnly cookie) and a PKCE challenge.
// 2) Callback (exactly /api/auth/google/callback — registered in Google Cloud): check the state against the cookie,
//    exchange the code server-side, find or make the account (db.signInWithGoogle), and create an ordinary session.
// 3) The studio collects that session with a one-time ticket (/api/auth/google/exchange): no token in any URL.
// Anything that doesn't finish — cancelled at Google, denied, expired, misconfigured — goes back to the sign-in page
// with ?google_error=<reason>, which the page turns into a plain message.
const googleRedirectUri = (req) => `${emailService.getAppBaseUrl(req)}${googleAuth.CALLBACK_PATH}`;
const isHttps = (req) => req.secure || req.headers["x-forwarded-proto"] === "https";

app.get("/api/auth/google", limits.perVisitor("google", 60), (req, res) => {
  if (!googleAuth.isConfigured()) {
    console.warn("[google-auth] GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET are not set");
    return res.redirect(302, "/?google_error=unavailable");
  }
  const { url, state } = googleAuth.startSignIn(googleRedirectUri(req));
  res.setHeader("Set-Cookie", googleAuth.stateCookie(state, isHttps(req)));
  res.setHeader("Cache-Control", "no-store");
  res.redirect(302, url);
});

app.get(googleAuth.CALLBACK_PATH, async (req, res) => {
  const secure = isHttps(req);
  res.setHeader("Set-Cookie", googleAuth.clearStateCookie(secure));
  res.setHeader("Cache-Control", "no-store");
  const back = (reason) => res.redirect(302, `/?google_error=${encodeURIComponent(reason)}`);
  const q = req.query || {};

  // The user closed or denied Google's screen (Google sends error=access_denied, or similar)
  if (q.error) {
    console.log(`[google-auth] not completed at Google: ${String(q.error).slice(0, 60)}`);
    return back(q.error === "access_denied" ? "cancelled" : "failed");
  }
  const state = typeof q.state === "string" ? q.state : "";
  const code = typeof q.code === "string" ? q.code : "";
  if (!code) return back("expired");
  const cookieState = googleAuth.readCookie(req, googleAuth.STATE_COOKIE);
  // the state must be the one this browser was given (cookie) and one this server issued (single use)
  const pending = state && cookieState && state === cookieState ? googleAuth.takeState(state) : null;
  if (!pending) return back("expired");
  if (!googleAuth.isConfigured()) return back("unavailable");

  try {
    const profile = await googleAuth.exchangeCode({ code, redirectUri: googleRedirectUri(req), verifier: pending.verifier });
    const { user, outcome } = await db.signInWithGoogle({ email: profile.email, name: profile.name, avatar: profile.picture });
    const sessionToken = await db.createSession(user.id); // the same sessions as email and password sign-in
    console.log(`[google-auth] ${user.id}: ${outcome}`);
    return res.redirect(302, `/?google_ticket=${encodeURIComponent(googleAuth.issueTicket(sessionToken))}`);
  } catch (err) {
    console.error("[google-auth] sign-in failed:", err.code || "", err.message);
    return back(err.code === "EMAIL_NOT_VERIFIED" ? "unverified" : err.code === "ACCOUNT_BLOCKED" ? "blocked" : "failed");
  }
});

// The studio trades its one-time ticket for the session, the same reply as email and password sign-in
app.post("/api/auth/google/exchange", limits.perVisitor("google-exchange", 60), async (req, res) => {
  const ticket = String((req.body && req.body.ticket) || "").trim();
  const token = googleAuth.redeemTicket(ticket);
  const user = token ? await db.getUserBySessionToken(token) : null;
  if (!user) {
    return res.status(400).json({ code: "TICKET_INVALID", error: googleAuth.ERROR_MESSAGES.expired });
  }
  res.json({
    status: "success",
    user,
    token,
    businesses: await db.getBusinessesForUser(user.id),
    projects: await db.getProjectsForUser(user.id),
  });
});

app.post("/api/auth/logout", authRequired, async (req, res) => {
  try {
    await db.deleteSession(req.sessionToken);
    res.json({ status: "success", message: "Logged out successfully." });
  } catch (err) {
    publicErrors.sendError(res, err, { area: "general" });
  }
});

app.get("/api/auth/me", authRequired, async (req, res) => {
  try {
    const businesses = await db.getBusinessesForUser(req.user.id);
    const projects = await db.getProjectsForUser(req.user.id);
    res.json({
      status: "success",
      user: req.user,
      businesses,
      projects,
    });
  } catch (err) {
    publicErrors.sendError(res, err, { area: "general" });
  }
});

app.patch("/api/auth/profile", authRequired, async (req, res) => {
  try {
    const { name, avatar } = req.body || {};
    const updated = await db.updateUserProfile(req.user.id, { name, avatar });
    res.json({ status: "success", user: updated });
  } catch (err) {
    console.error("[auth] Update profile error:", err);
    publicErrors.sendError(res, err, { area: "general", defaultStatus: 400 });
  }
});

app.put("/api/auth/profile", authRequired, async (req, res) => {
  try {
    const { name, avatar } = req.body || {};
    const updated = await db.updateUserProfile(req.user.id, { name, avatar });
    res.json({ status: "success", user: updated });
  } catch (err) {
    console.error("[auth] Update profile error:", err);
    publicErrors.sendError(res, err, { area: "general", defaultStatus: 400 });
  }
});

// Does the signed-in person get the Admin link? Says nothing about anyone else; the admin API checks again itself.
app.get("/api/auth/access", authRequired, async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    res.json({ admin: await admin.hasAccess(req.user) });
  } catch (err) {
    publicErrors.sendError(res, err, { area: "general" });
  }
});

app.patch("/api/auth/onboarding", authRequired, async (req, res) => {
  try {
    const patch = req.body && typeof req.body === "object"
      ? (req.body.onboardingState && typeof req.body.onboardingState === "object" ? req.body.onboardingState : req.body)
      : {};
    const onboardingState = await db.updateUserOnboarding(req.user.id, patch);
    res.json({ status: "success", onboardingState });
  } catch (err) {
    console.error("[auth] Update onboarding state error:", err);
    publicErrors.sendError(res, err, { area: "general", defaultStatus: 400 });
  }
});

app.delete("/api/auth/account", authRequired, async (req, res) => {
  try {
    const userId = req.user.id;
    // The stored videos go first, while the projects still say where they are. If one can't be removed the account
    // stays, so the user can try again: "permanently deleted" is only ever said when the files are gone too.
    // (Removing a file that is already gone counts as success, so a second try is safe.)
    const storedKeys = (await db.getProjectsForUser(userId))
      .map((p) => storedVideoKeyOf(p, userId))
      .filter(Boolean);
    let failedVideos = 0;
    for (let i = 0; i < storedKeys.length; i += 10) {
      const results = await Promise.allSettled(storedKeys.slice(i, i + 10).map((key) => videoStorage.deleteVideo(key)));
      for (const r of results) {
        if (r.status !== "rejected") continue;
        failedVideos++;
        console.error(`[auth] account ${userId}: stored video not deleted: ${r.reason && r.reason.message}`);
      }
    }
    if (failedVideos) {
      return res.status(503).json({
        error: "We couldn't remove all of your videos just now, so your account has not been deleted. Please try again in a few minutes.",
        code: "ACCOUNT_VIDEOS_NOT_DELETED",
      });
    }
    const deleted = await db.deleteUser(userId);
    if (!deleted) {
      return res.status(404).json({ error: "User not found or already deleted." });
    }
    // the account's approved script records (engine/store.js keeps them in a file, outside the database)
    try { store.deleteForUser(userId); } catch (e) { console.error(`[account delete] script records for ${userId}: ${e.message}`); }
    res.json({
      status: "success",
      message: "Account and all associated projects and brand profiles have been permanently deleted.",
    });
  } catch (err) {
    console.error("[auth] Delete account error:", err);
    publicErrors.sendError(res, err, { area: "general" });
  }
});

// ---- Business Profile Endpoints (Phase D) ----

app.get("/api/businesses", authRequired, async (req, res) => {
  try {
    const businesses = await db.getBusinessesForUser(req.user.id);
    res.json({ status: "success", businesses });
  } catch (err) {
    publicErrors.sendError(res, err, { area: "general" });
  }
});

app.post("/api/businesses", authRequired, async (req, res) => {
  try {
    const saved = await db.saveBusiness(req.body, req.user.id);
    res.json({ success: true, status: "success", business: saved });
  } catch (err) {
    publicErrors.sendError(res, err, { area: "general", defaultStatus: 400 });
  }
});

app.get("/api/businesses/:id", authRequired, async (req, res) => {
  try {
    const b = await db.getBusinessById(req.params.id, req.user.id);
    if (!b) return res.status(404).json({ error: "Business profile not found." });
    res.json({ success: true, status: "success", business: b });
  } catch (err) {
    publicErrors.sendError(res, err, { area: "general" });
  }
});

// ---- Project & Script Library Endpoints (Phase E) ----

app.get("/api/projects", authRequired, async (req, res) => {
  try {
    const projects = await db.getProjectsForUser(req.user.id);
    res.json({ success: true, status: "success", projects: projects.map(publicProject) });
  } catch (err) {
    publicErrors.sendError(res, err, { area: "general" });
  }
});

app.post("/api/projects", authRequired, async (req, res) => {
  try {
    const saved = await db.saveProject(req.body, req.user.id);
    scheduleVideoCopy(saved, req.user.id); // in the background: the save answers now
    res.json({ success: true, status: "success", project: publicProject(saved) });
  } catch (err) {
    publicErrors.sendError(res, err, { area: "general", defaultStatus: 400 });
  }
});

app.get("/api/projects/:id", authRequired, async (req, res) => {
  try {
    const p = await db.getProjectById(req.params.id, req.user.id);
    if (!p) return res.status(404).json({ error: "Project not found." });
    res.json({ status: "success", project: publicProject(p) });
  } catch (err) {
    publicErrors.sendError(res, err, { area: "general" });
  }
});

// A short-lived signed link to our copy of this project's video, for playback (or ?download=1 to save it).
// The project must belong to the logged-in user (the existing ownership check); the object key is rebuilt from the
// session's user id and that project id and must equal the recorded one. Nothing from the request becomes a path.
app.get("/api/projects/:id/video", authRequired, async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const p = await db.getProjectById(req.params.id, req.user.id);
    if (!p) return res.status(404).json({ error: "Project not found." });
    let expected = null;
    try { expected = videoStorage.videoKey(req.user.id, p.id); } catch { expected = null; }
    if (!expected || !p.videoStorageKey || p.videoStorageKey !== expected || !videoStorage.keyBelongsTo(p.videoStorageKey, req.user.id)) {
      return res.status(404).json({ error: "No stored copy of this video yet.", code: "NO_STORED_COPY", hasRenderLink: Boolean(p.videoUrl) });
    }
    const download = req.query.download === "1";
    const name = `${String(p.title || "commercial_video").replace(/[^A-Za-z0-9_-]+/g, "_").slice(0, 80) || "commercial_video"}.mp4`;
    const signed = videoStorage.signedVideoUrl(p.videoStorageKey, { expiresInSeconds: download ? 120 : 15 * 60, downloadName: download ? name : null });
    res.json({ url: signed.url, expiresInSeconds: signed.expiresInSeconds, source: "storage" });
  } catch (err) {
    console.error("[projects/:id/video]", err.message);
    res.status(500).json({ error: "Could not prepare the video link." });
  }
});

app.delete("/api/projects/:id", authRequired, async (req, res) => {
  try {
    const owned = await db.getProjectById(req.params.id, req.user.id);
    const ok = await db.deleteProject(req.params.id, req.user.id);
    if (!ok) return res.status(404).json({ error: "Project not found." });
    const storedKey = storedVideoKeyOf(owned, req.user.id);
    if (storedKey) {
      videoStorage.deleteVideo(storedKey).catch((e) => console.error(`[video copy] delete for ${owned.id}: ${e.message}`));
    }
    res.json({ status: "success", message: "Project deleted." });
  } catch (err) {
    publicErrors.sendError(res, err, { area: "general" });
  }
});

app.post("/api/projects/bulk-delete", authRequired, async (req, res) => {
  try {
    const rawIds = req.body?.projectIds;
    if (!Array.isArray(rawIds) || rawIds.length === 0) {
      return res.status(400).json({ error: "projectIds must be a non-empty array of project IDs." });
    }
    const cleanIds = Array.from(
      new Set(
        rawIds
          .filter((id) => typeof id === "string" && id.trim().length > 0)
          .map((id) => id.trim())
      )
    );
    if (cleanIds.length === 0) {
      return res.status(400).json({ error: "projectIds must contain at least one valid project ID." });
    }
    if (cleanIds.length > 200) {
      return res.status(400).json({ error: "Cannot delete more than 200 projects in a single request." });
    }

    const storedKeys = new Map((await db.getProjectsForUser(req.user.id))
      .filter((p) => cleanIds.includes(p.id) && storedVideoKeyOf(p, req.user.id))
      .map((p) => [p.id, storedVideoKeyOf(p, req.user.id)]));
    const { deletedIds, notDeletedIds } = await db.deleteProjects(cleanIds, req.user.id);
    for (const id of deletedIds) {
      if (storedKeys.has(id)) videoStorage.deleteVideo(storedKeys.get(id)).catch((e) => console.error(`[video copy] delete for ${id}: ${e.message}`));
    }
    if (deletedIds.length === 0) {
      return res.status(404).json({
        error: "No matching projects found.",
        deletedIds: [],
        notDeletedIds,
      });
    }

    const isPartial = notDeletedIds.length > 0;
    res.json({
      status: isPartial ? "partial" : "success",
      deletedIds,
      notDeletedIds,
      deletedCount: deletedIds.length,
      message: isPartial
        ? `Deleted ${deletedIds.length} ${deletedIds.length === 1 ? "project" : "projects"}; ${notDeletedIds.length} could not be deleted.`
        : `Deleted ${deletedIds.length} ${deletedIds.length === 1 ? "project" : "projects"}.`,
    });
  } catch (err) {
    publicErrors.sendError(res, err, { area: "general" });
  }
});

// ---- Feedback & Issue Reporting Endpoint ----
app.post("/api/feedback", authRequired, async (req, res) => {
  try {
    const limit = feedback.checkRateLimit(req.user?.id || req.ip);
    if (!limit.allowed) {
      return res.status(429).json({
        error: `Too many feedback submissions. Please wait ${limit.retryAfterSeconds} seconds before trying again.`,
      });
    }

    const validated = feedback.validateFeedbackPayload(req.body);

    // Stored first, then emailed to the team (Reply-To: this user). A failed email still counts as received:
    // the report is stored and the failure is logged. Only "neither stored nor emailed" is an error.
    const result = await feedback.submitFeedback({
      category: validated.category,
      message: validated.message,
      attachments: validated.attachments,
      context: validated.context,
      user: req.user,
    });

    res.json({
      success: true,
      message: "Thanks for helping us improve CleverCut! Your feedback has been sent to our team.",
      feedbackId: result.id,
    });
  } catch (err) {
    const safeError = feedback.sanitizeErrorMessage ? feedback.sanitizeErrorMessage(err.message) : err.message;
    console.error("[feedback-error]", safeError);
    const isClientError =
      err.message.includes("Invalid feedback category") ||
      err.message.includes("Message is required") ||
      err.message.includes("Message exceeds") ||
      err.message.includes("Attachment") ||
      err.message.includes("Total combined size") ||
      err.message.includes("Maximum of");
    const status = isClientError ? 400 : 500;
    res.status(status).json({
      error: isClientError ? err.message : "Unable to send your feedback right now. Please try again.",
    });
  }
});

// ---- Development-Only Test Email Endpoint ----
app.post("/api/dev/test-email", authRequired, async (req, res) => {
  // Available ONLY when NODE_ENV !== 'production'. A developer diagnostic that no screen calls: it reports the real
  // sending error (API keys stripped) so the team can fix delivery, so the user-facing filter is skipped here.
  res.locals.publicErrorChecked = true;
  if (process.env.NODE_ENV === "production") {
    return res.status(404).json({ error: "Endpoint not available in production environment." });
  }

  try {
    const { to } = req.body || {};
    if (!to || !emailService.isValidEmail(to)) {
      return res.status(400).json({ error: "Valid recipient email address is required." });
    }

    const html = emailService.renderTestEmailHtml(to);
    const text = emailService.renderTestEmailText(to);

    const result = await emailService.sendEmail({
      to,
      subject: "CleverCut – Transactional Email Delivery Test",
      html,
      text,
    });

    if (!result.success) {
      console.error("[api/dev/test-email] send failed:", result.error, result.statusCode || "");
      return res.status(502).json({
        success: false,
        error: emailService.sanitizeErrorMessage(result.error),
      });
    }

    return res.json({
      success: true,
      id: result.id,
      message: "Test email dispatched successfully via Resend.",
      recipient: to.trim(),
    });
  } catch (err) {
    const safeError = emailService.sanitizeErrorMessage(err.message);
    res.status(500).json({ success: false, error: safeError });
  }
});

// Ensure API requests that fail to match any endpoint return JSON 404, NEVER HTML index.html
app.all("/api/*", (req, res) => {
  res.status(404).json({ error: `API endpoint not found: ${req.method} ${req.originalUrl}` });
});

// Global JSON error handler (prevents Express from ever sending HTML error pages)
app.use((err, req, res, next) => {
  console.error("[error-handler]", err.message);
  if (err.type === "entity.too.large" || err.status === 413) {
    return res.status(413).json({ error: "Uploaded payload is too large. Please use a smaller product photo (under 5MB)." });
  }
  publicErrors.sendError(res, err, { area: "general" });
});

// The page shell with absolute share-image URLs: link previews (WhatsApp, LinkedIn, Slack…)
// ignore relative og:image paths. The base is APP_BASE_URL, else the request's host.
function renderAppShell(req, file = path.join(__dirname, "dist", "index.html")) {
  const html = fs.readFileSync(file, "utf8");
  const base = emailService.getAppBaseUrl(req);
  return html.replace(/(content|href)="\/(og-image\.png)"/g, `$1="${base}/$2"`);
}

// The Credits page only exists while credits are switched on
app.get("/credits", async (req, res, next) => {
  await settings.load().catch((e) => console.error("[settings] could not be read:", e.message));
  res.locals.notFound = !credits.isEnabled();
  next();
});

// The public website's pages, written out in full at build time (src/site/prerender.jsx) so that search engines and
// link previews can read them. The address must be on the list, so nothing typed in the address bar reaches the disk.
function sitePageFile(pathname) {
  const p = appRoutes.normalizePath(pathname);
  if (p !== "/" && !appRoutes.isSitePath(p)) return "";
  const file = path.join(__dirname, "dist-pages", "html", `${p === "/" ? "home" : p.slice(1).replace(/\//g, "--")}.html`);
  return fs.existsSync(file) ? file : "";
}

// SPA catch-all fallback for client routing
app.get("*", (req, res) => {
  // A missing file (anything with an extension: .png, .mp4, .ico, robots.txt…) is a plain 404,
  // never the app page — otherwise broken images/videos fail confusingly
  if (path.extname(req.path)) {
    return res.status(404).type("text/plain").send("Not found");
  }
  res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
  // Unknown addresses still get the app (it shows "Page not found"), but with a real 404 status
  // (/admin is one of them, for everybody: a browser asking for a page doesn't say who is signed in)
  const sitePage = sitePageFile(req.path);
  const isPublic = appRoutes.normalizePath(req.path) === "/" || appRoutes.isSitePath(req.path);
  const status = (isPublic || appRoutes.isKnownAppPath(req.path)) && !res.locals.notFound ? 200 : 404;
  // Search engines should list the public website only, never the app's own screens
  if (!isPublic || status === 404) res.setHeader("X-Robots-Tag", "noindex");
  let html;
  try {
    html = renderAppShell(req, sitePage || undefined);
  } catch (err) {
    return res.status(503).type("text/plain").send("The app is being updated. Please refresh in a moment.");
  }
  res.status(status).type("html").send(html);
});

if (require.main === module) {
  // Every finished video is copied to our storage: refuse to start without it rather than fail at render time
  try {
    videoStorage.assertConfigured();
  } catch (e) {
    console.error(`\n  [startup] ${e.message}\n  The server will not start until they are set.\n`);
    process.exit(1);
  }
  // Something failed in the background with nobody waiting for it: log it and carry on. Node would stop the server.
  process.on("unhandledRejection", (err) => console.error("[background] failed:", (err && err.stack) || err));
  credits.startSweeping(magnific.runStatus);
  // The tables behind credits, invites and the admin page are made here, so nobody has to run a setup. They are only
  // ever added, never changed. If the database isn't reachable yet, keep trying: until then those features refuse.
  const prepareDatabase = () => db.createCreditsTable()
    .then((made) => made && console.log("[db] credits, invites and admin tables are ready"))
    .catch((e) => {
      console.error(`[db] could not prepare the credits, invites and admin tables, trying again in 30s: ${e.message}`);
      setTimeout(prepareDatabase, 30 * 1000).unref();
    });
  prepareDatabase();
  app.listen(PORT, () => console.log(`\n  Dashboard running -> http://localhost:${PORT}\n`));
}

module.exports = { app, extractProductImageFromHtml, validateForm, sessions, downloadTickets, feedback, emailService };