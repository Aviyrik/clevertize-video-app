// Product Spine Section 8 quality gate — the checks that code can verify reliably.
// Claude also self-checks (M18); this is the backstop that can't be talked out of.
const { dialogueOf } = require("./parse");
const { festiveDecorFor } = require("./festive");
const { hasActiveGuardrails, validateOutputAgainstGuardrails } = require("./guardrails");

const DEVANAGARI = /[ऀ-ॿ]/;
const LATIN = /[A-Za-z]/;

const CLAIM_TERMS = [
  /best in town/i, /best in the city/i, /lowest price/i, /cheapest/i, /\bno\.?\s*1\b/i, /\bnumber (one|1)\b/i, /#1\b/,
  /100\s*%/, /\bguarantee(d)?\b/i, /सबसे सस्ता/, /सबसे सस्ते/, /सबसे अच्छा/, /सबसे बढ़िया/, /नंबर\s*(1|वन)/, /गारंटी/,
];
const FREE_TERMS = [/\bfree\b/i, /फ्री/, /मुफ़्त/, /मुफ्त/];
const ONSCREEN_TEXT = /\b(caption|subtitle|title card|text (reads|says|appears)|on-?screen text|lower[- ]third|written on screen)\b/i;
const PHONE_UI = /\b(screen (shows|showing|displays)|app (interface|screen)|notification|whatsapp (chat|message) on screen|incoming call|call screen|caller id|video call screen)\b/i;
const DEITY = /\b(idol|idols|deity|deities|goddess|murti)\b/i;
const EMOTION_DIRECTION = /\b(feels?|feeling|felt)\s+(so\s+|very\s+)?(happy|sad|relieved|hopeful|proud|worried|nervous|confident|embarrassed|excited|anxious|grateful|satisfied|glad|upset|ashamed|shy|stressed|calm)\b/i;
const STARE_OFF = /\b(stares?|staring|gazes?|gazing|looks?|looking)\s+(off|away|out|blankly|into (the )?(distance|space|nothing)|past (him|her|them))\b|\binto the distance\b|\bthousand-yard\b/i;
const LOOK_AT = /\b(looks?|looking|glances?|glancing|smiles?|smiling|nods?|nodding)\s+(up\s+)?(at|towards|to)\b|\b(turns?|turning)\s+(to|towards)\b|\b(faces?|facing)\b|\beye contact\b|\bmeets? (his|her|their) (eyes|gaze)\b|\bover-the-shoulder\b/i;
const DOWNMARKET = /\b(run-?down|dilapidated|shabby|grimy|dingy|dirty|filthy|peeling (paint|plaster|walls?)|crumbling|slum|squalid|cluttered and dusty|rusty tin|cobwebs?)\b/i;
const LUXURY = /\b(luxur(y|ious)|opulent|chandeliers?|marble (floor|walls?|counter)|five-star|palatial|lavish|high-end boutique)\b/i;
const AD_SPEAK = /visit (us )?today|best quality|one-?stop shop|आज ही (आएँ|आइए|पधारें)|सर्वोत्तम गुणवत्ता|उत्तम गुणवत्ता|हमारी दुकान पर पधारें/i;
const TIME_WORDS = ["morning", "afternoon", "evening", "night", "dusk", "dawn", "sunset", "sunrise", "midday", "noon"];
const TIME_GROUP = { dusk: "evening", sunset: "evening", dawn: "morning", sunrise: "morning", midday: "afternoon", noon: "afternoon" };
const timesOf = (t) => [...new Set((String(t).toLowerCase().match(new RegExp(`\\b(${TIME_WORDS.join("|")})\\b`, "g")) || []).map((w) => TIME_GROUP[w] || w))];
const MULTI_LOCATION = /\b(two|2|three|3|multiple|several|both) (locations|settings|places|spaces)\b|\blocation\s*[ab12]\b|\(scenes?\s*\d+\s*[–-]/i;
const MULTI_PERSON = /\s(and|&)\s|\b(couple|family|group|friends|kids|children)\b/i;
const MUSIC_WORD = /\b(music|song|melody|bgm|soundtrack)\b/i;

function nameCore(charLine) {
  return String(charLine).split(/\s[—–-]\s|,|—/)[0].replace(/\(.*?\)/g, "").trim().toLowerCase();
}

function speakerMatches(speaker, charLine) {
  const s = speaker.toLowerCase().replace(/\(.*?\)/g, "").trim();
  const line = String(charLine).toLowerCase();
  const core = nameCore(charLine);
  return !!s && (line.includes(s) || (core && s.includes(core)));
}

function sectionOf(scene, label, next) {
  const re = new RegExp(`${label}\\s*:([\\s\\S]*?)(?:\\n\\s*(?:${next.join("|")})\\s*[:(]|$)`, "i");
  const m = scene.match(re);
  return m ? m[1] : "";
}

function formatMatches(hFormat, approved) {
  if (!approved || !hFormat) return true;
  const h = String(hFormat).toLowerCase().trim();
  const a = String(approved).toLowerCase().trim();
  if (h === a) return true;
  if ((h.includes("ugc") || h.includes("creator")) && (a.includes("ugc") || a.includes("creator"))) return true;
  if ((h.includes("story") || h.includes("storytelling")) && (a.includes("story") || a.includes("storytelling"))) return true;
  if (h.includes("demo") && a.includes("demo")) return true;
  if (h.includes("comedy") && a.includes("comedy")) return true;
  if ((h.includes("dialogue") || h.includes("conversational") || h.includes("drama")) && (a.includes("story") || a.includes("dialogue") || a.includes("conversational") || a.includes("drama"))) return true;
  if (h.includes("problem") && (a.includes("ugc") || a.includes("problem") || a.includes("story"))) return true;
  return h.startsWith(a) || a.startsWith(h);
}

/**
 * parsed: output of parseOutput; f: validated form; opts: { scriptMode, previous }
 * Returns an array of failure strings (empty = pass).
 */
function runGate(parsed, f, { scriptMode = "devanagari", previous = [], approvedFormat = "", festival = "", allowVo = false, audioDeliveryMode = "", targetDuration = "", allowSceneCount = null, creativeGuardrails = null } = {}) {
  const fails = [];
  const h = parsed.header;
  const isVoMode = Boolean(
    allowVo ||
    audioDeliveryMode === "voiceover" ||
    (h.format && /voiceover|vo\b/i.test(h.format)) ||
    (f.format && /voiceover|vo\b/i.test(f.format))
  );

  // header
  for (const k of ["business", "format", "lens", "hook", "moment"]) {
    if (!h[k]) fails.push(`Header is missing "${k[0].toUpperCase() + k.slice(1)}:".`);
  }
  const format = (h.format || "").toLowerCase();
  const isValidFormat = isVoMode || /^(ugc|storytelling|demo|product demo|comedy|situational comedy|conversational|dialogue|problem|voiceover|vo)\b/.test(format);
  if (h.format && !isValidFormat) fails.push(`Format must be UGC or Storytelling (VO-led is switched off); got "${h.format}".`);
  if (approvedFormat && h.format && !formatMatches(format, approvedFormat)) fails.push(`Format "${h.format}" differs from the owner-approved format "${approvedFormat}" (Checkpoint 3).`);

  // context block
  for (const [k, v] of [["CHARACTER1", parsed.character1], ["CHARACTER2", parsed.character2]]) {
    if (k === "CHARACTER2" && isVoMode) {
      continue;
    }
    if (!v || /^none\b/i.test(v)) fails.push(`${k} is empty — the Context Block needs exactly 2 characters.`);
    else if (v.length < 40) fails.push(`${k} is too thin — give age, gender, skin tone, hair, clothing, accessories.`);
  }
  if (!parsed.setting || parsed.setting.length < 60) fails.push("SETTING is missing or too thin — give location, time of day, light source, surfaces, background activity.");
  // M13-class: middle / upper-middle-class look
  if (DOWNMARKET.test(parsed.setting || "")) fails.push(`SETTING looks run-down ("${(parsed.setting.match(DOWNMARKET) || [""])[0]}") — keep a clean, well-kept middle-class / upper-middle-class look (M13-class).`);
  if (LUXURY.test(parsed.setting || "")) fails.push(`SETTING looks luxury ("${(parsed.setting.match(LUXURY) || [""])[0]}") — keep it middle-class / upper-middle-class, believable for a local business (M13-class).`);
  // M13e: festival decor in the SETTING (so it shows in every scene)
  const decor = festiveDecorFor(festival || parsed.header.moment);
  if (decor && !decor.keywords.test(parsed.setting || "")) fails.push(`SETTING has no ${decor.name} decor — add ${decor.decor} (M13e).`);
  if (MULTI_LOCATION.test(parsed.setting || "")) fails.push("SETTING describes more than one location — the whole film must happen in ONE setting (M13a).");
  for (const [k, v] of [["CHARACTER1", parsed.character1], ["CHARACTER2", parsed.character2]]) {
    if (MULTI_PERSON.test(nameCore(v || ""))) fails.push(`${k} describes more than one person — each character line is one person (M13a).`);
  }

  // scenes
  const n = parsed.scenes.length;
  const durationSec = parseInt(targetDuration || f.targetDuration || f.duration || "15s", 10) || 15;
  const hasDurationOverride = Boolean(targetDuration || f.targetDuration || allowSceneCount);

  if (hasDurationOverride) {
    let allowedCounts;
    if (allowSceneCount) {
      allowedCounts = Array.isArray(allowSceneCount) ? allowSceneCount : [allowSceneCount];
    } else {
      if (durationSec <= 15) allowedCounts = [3, 4];
      else if (durationSec <= 20) allowedCounts = [4, 5];
      else allowedCounts = [5, 6, 7];
    }
    if (!allowedCounts.includes(n)) {
      fails.push(`Script has ${n} scenes; for a ${durationSec}s video it must have ${allowedCounts.join(" or ")} scenes (M6).`);
    }
  } else {
    if (n !== 4) fails.push(`Script has ${n} scenes; it must have exactly 4 (M6).`);
  }

  const guardrailAllowText = hasActiveGuardrails(creativeGuardrails)
    ? (creativeGuardrails.dos || []).map((d) => d.text).join(" ").toLowerCase()
    : "";
  const allowText = `${f.offer || ""} ${f.specialty || ""} ${f.contact || ""} ${guardrailAllowText}`.toLowerCase();
  const offerDigits = `${f.offer || ""} ${guardrailAllowText}`.replace(/[^\d]/g, " ").split(/\s+/).filter(Boolean);
  const scriptDialogue = ["hindi", "hinglish", "marathi"].includes(String(f.language).toLowerCase());
  // M4: only names the owner typed (business, owner, brand/product names in the form) may stay in Roman letters
  const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const allowedLatin = [f.businessName, f.ownerName, ...`${f.specialty || ""} ${f.offer || ""}`.split(/[^A-Za-z0-9]+/)]
    .filter((w) => w && /[A-Za-z]/.test(w) && (w === f.businessName || w === f.ownerName || /[A-Z0-9]/.test(w)))
    .sort((a, b) => b.length - a.length);
  const nameRe = allowedLatin.length ? new RegExp(`(^|[^A-Za-z])(${allowedLatin.map(esc).join("|")})(?![A-Za-z])`, "gi") : /$^/;

  const speakerScenes = {}; // speaker -> number of scenes they speak in
  const spokenAll = []; // every dialogue line, for claim checks
  let totalLines = 0;

  parsed.scenes.forEach((scene, i) => {
    const S = `Scene ${i + 1}`;
    for (const label of ["Visual", "Animation Elements", "Audio / Dialogue / Voiceover", "Sound Design", "Editing Notes"]) {
      const re = new RegExp(label.replace(/\s*\/\s*/g, "\\s*\\/\\s*").replace(/ /g, "\\s+"), "i");
      if (!re.test(scene)) fails.push(`${S} is missing the "${label}" section.`);
    }
    for (const bullet of ["Camera", "Text overlay", "UI element", "Transition", "Motion graphics"]) {
      if (!new RegExp(`${bullet}\\s*:`, "i").test(scene)) fails.push(`${S} Animation Elements is missing the "${bullet}:" bullet.`);
    }
    if (!/Text overlay\s*:\s*none/i.test(scene)) fails.push(`${S}: "Text overlay" must be "none" (M8).`);
    if (!/UI element\s*:\s*none/i.test(scene)) fails.push(`${S}: "UI element" must be "none" (M11).`);
    if (!/Motion graphics\s*:\s*none/i.test(scene)) fails.push(`${S}: "Motion graphics" must be "none".`);

    const visual = sectionOf(scene, "Visual", ["Animation Elements"]);
    if (ONSCREEN_TEXT.test(visual)) fails.push(`${S} Visual describes on-screen text (M8).`);
    if (PHONE_UI.test(visual)) fails.push(`${S} Visual describes a phone/app screen (M8).`);
    if (DEITY.test(visual)) fails.push(`${S} Visual shows deities or idols (M24).`);
    if (/\blocation\s*[ab12]\b|\b(cut|cuts|cutaway) to (a|her|his|their|the) (home|house|street|kitchen|office)\b/i.test(visual)) fails.push(`${S} Visual moves to another location — every scene stays in the one setting (M13a).`);
    if (!/^\s*same setting\b/i.test(visual)) fails.push(`${S} Visual must start with "Same setting:" so every scene keeps the one setting (M13b).`);
    const settingTimes = timesOf(parsed.setting || "");
    const otherTime = timesOf(visual).find((t) => settingTimes.length && !settingTimes.includes(t));
    if (otherTime) fails.push(`${S} Visual changes the time of day to "${otherTime}" — keep SETTING's ${settingTimes.join("/")} in every scene (M13b).`);
    if (STARE_OFF.test(visual)) fails.push(`${S} Visual has a character staring off / looking away — characters look at each other when they talk (M13d).`);
    if (!isVoMode) {
      const d0 = dialogueOf(scene);
      const both = [parsed.character1, parsed.character2].every((c) => { const n = nameCore(c); return n && visual.toLowerCase().includes(n.split(" ")[0]); });
      if (d0.lines.length && both && !LOOK_AT.test(visual)) fails.push(`${S} has dialogue between the two characters but the Visual never says they look at each other (M13d).`);
    }
    if (EMOTION_DIRECTION.test(visual)) fails.push(`${S} Visual uses emotion as direction ("feels…") — write physical actions only (M9).`);

    const sound = sectionOf(scene, "Sound Design", ["Editing Notes"]);
    const soundNoMood = sound.split("\n").filter((l) => !/music mood note/i.test(l)).join("\n");
    if (MUSIC_WORD.test(soundNoMood)) fails.push(`${S} Sound Design mentions music outside the music mood note (M8, M12).`);
    const editing = (scene.match(/Editing Notes[^\n]*:([\s\S]*)$/i) || [, ""])[1];
    if (/\bgenerat/i.test(editing)) fails.push(`${S} Editing Notes contain generation instructions (M12).`);

    const d = dialogueOf(scene);
    if (d.stray.length) fails.push(`${S} has dialogue without a "Speaker: \\"line\\"" label: ${d.stray[0].slice(0, 60)}`);
    const perSpeaker = {};
    for (const { speaker, text } of d.lines) {
      totalLines++;
      spokenAll.push(text);
      const isVoSpeaker = /^(?:text\s*[\+&]\s*)?(?:vo|v\.o\.|v\/o|voiceover|voice[\s-]over|narrator|narration|off[\s-]screen|audio)$/i.test(speaker);
      if (isVoSpeaker) {
        if (!isVoMode) {
          fails.push(`${S} uses a VO/narrator — VO-led is switched off; dialogue must come from a character.`);
        }
      } else if (!speakerMatches(speaker, parsed.character1) && !speakerMatches(speaker, parsed.character2)) {
        fails.push(`${S} speaker "${speaker}" is not one of the two Context Block characters.`);
      }
      perSpeaker[speaker] = (perSpeaker[speaker] || 0) + 1;

      if (scriptDialogue) {
        const spoken = text.replace(nameRe, "$1");
        if (scriptMode === "devanagari") {
          if (LATIN.test(spoken)) fails.push(`${S} dialogue has Roman letters — Hindi/Hinglish/Marathi lines must be fully in Devanagari, including mixed-in English words (e.g. "डिलीवरी", not "delivery") (M4): "${text.slice(0, 50)}"`);
          else if (!DEVANAGARI.test(spoken)) fails.push(`${S} dialogue is not in Devanagari (M4): "${text.slice(0, 50)}"`);
        } else if (DEVANAGARI.test(text)) {
          fails.push(`${S} dialogue uses Devanagari but the romanized test mode is on: "${text.slice(0, 50)}"`);
        }
      } else {
        const isEng = !f.language || /eng/i.test(String(f.language).trim());
        if (isEng && DEVANAGARI.test(text)) {
          fails.push(`${S} dialogue contains Devanagari script — film language is English; dialogue must be written in English (Rule M4): "${text.slice(0, 50)}"`);
        }
      }
    }
    for (const [sp, count] of Object.entries(perSpeaker)) {
      if (count > 2) fails.push(`${S}: ${sp} has ${count} lines; max 2 per character per scene (M10).`);
      speakerScenes[sp] = (speakerScenes[sp] || 0) + 1;
    }
  });

  // story arc (M27): scene titles carry the beats in order
  const BEATS = ["HOOK", "BUILD", "TURN", "RESOLUTION"];
  const getSceneTitle = (sc) => ((sc || "").split("\n").find((l) => l.trim() && !/^ANNEX\s*A/i.test(l.trim())) || "").trim();
  const isLogoOutro = /outro|logo/i.test(getSceneTitle(parsed.scenes[n - 1]));
  if (n === 4 && !isLogoOutro && !hasDurationOverride) {
    parsed.scenes.forEach((sc, i) => {
      const title = getSceneTitle(sc);
      if (BEATS[i] && !new RegExp(`\\b${BEATS[i]}\\b`, "i").test(title)) fails.push(`Scene ${i + 1} title must be "SCENE ${i + 1} – ${BEATS[i]}: …" — the 4 scenes follow HOOK → BUILD → TURN → RESOLUTION (M27).`);
    });
  } else if (n > 0) {
    const firstTitle = getSceneTitle(parsed.scenes[0]);
    const lastTitle = getSceneTitle(parsed.scenes[n - 1]);
    if (!/HOOK/i.test(firstTitle)) fails.push(`Scene 1 title must contain "HOOK" (M27).`);
    if (!/RESOLUTION|PAYOFF|CTA|OUTRO|LOGO/i.test(lastTitle)) fails.push(`Scene ${n} title must contain "RESOLUTION", "PAYOFF", "CTA", or "OUTRO" (M27).`);
  }
  // ad-speak in dialogue (M26)
  const adSpeak = spokenAll.join(" ").match(AD_SPEAK);
  if (adSpeak) fails.push(`Dialogue uses ad-speak ("${adSpeak[0]}") — keep it punchy and natural, like a real person or creator (M26).`);

  // camera variety (M13c): at least 3 different camera setups, no two consecutive scenes identical
  const cams = parsed.scenes.map((sc) => ((sc.match(/Camera\s*:\s*([^\n]+)/i) || [, ""])[1]).trim().toLowerCase().replace(/[.\s]+$/, ""));
  if (cams.length === 4 && cams.every(Boolean)) {
    if (new Set(cams).size < 3) fails.push("Camera barely changes across scenes — use at least 3 different camera setups (shot size, angle, movement) (M13c).");
    cams.forEach((c, i) => { if (i && c === cams[i - 1]) fails.push(`Scenes ${i} and ${i + 1} use the same camera setup ("${c}") — vary shot size or angle (M13c).`); });
    if (cams.every((c) => /^static\b/.test(c))) fails.push("Every scene uses a static camera — add gentle motivated movement where it fits (M13c).");
  }

  // rotation
  const speakers = Object.keys(speakerScenes);
  if (format.startsWith("ugc")) {
    if (!isVoMode) {
      const ownerScenes = speakers.filter((s) => speakerMatches(s, parsed.character1)).reduce((a, s) => a + speakerScenes[s], 0);
      if (ownerScenes > 3) fails.push(`UGC: the owner speaks in ${ownerScenes} scenes; max 3 of the 4, the other is B-roll (Section 6).`);
    }
  } else if (format.includes("demo")) {
    // Product Demo: visual proof and product action leads. Single presenter or rotated dialogue both allowed.
  } else if (!isVoMode && totalLines >= 3 && speakers.length < 2) {
    fails.push("Storytelling: all dialogue comes from one character — rotate speakers (M10).");
  }

  // claims (M22) — spoken lines only (nothing is on screen); skip any term the owner wrote themselves
  const fullText = spokenAll.join("\n");
  for (const re of [...CLAIM_TERMS, ...FREE_TERMS]) {
    const m = fullText.match(re);
    if (m && !allowText.includes(m[0].toLowerCase())) fails.push(`Claim "${m[0]}" is not in the owner's form (M22).`);
  }
  const priceRe = /(?:₹|rs\.?|inr|rupees?|रुपये|रुपए|रु\.?)\s*([\d,]+)|([\d,]+)\s*(?:₹|rupees?|रुपये|रुपए|रु\b)/gi;
  let pm;
  while ((pm = priceRe.exec(fullText))) {
    const num = (pm[1] || pm[2] || "").replace(/,/g, "");
    if (num && !offerDigits.includes(num)) fails.push(`Price "${pm[0].trim()}" is not in the owner's offer (M22).`);
  }

  // freshness (M19)
  const last = previous[previous.length - 1];
  if (last && parsed.record) {
    const same = (a, b) => a && b && String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
    if (same(parsed.record.hook_pattern, last.hook_pattern)) fails.push(`Hook pattern "${last.hook_pattern}" repeats the previous script (M19).`);
    if (same(parsed.record.tension, last.tension)) fails.push("Tension repeats the previous script (M19).");
  }

  // record
  if (!parsed.record) fails.push("The @@RECORD@@ JSON is missing or invalid.");

  // Creative Guardrails (critical Do's / Don'ts enforcement)
  if (hasActiveGuardrails(creativeGuardrails)) {
    const checkCorpus = [parsed.setting || "", parsed.character1 || "", parsed.character2 || "", ...(parsed.scenes || [])].join("\n");
    const report = validateOutputAgainstGuardrails({
      outputText: checkCorpus,
      stage: "script",
      guardrails: creativeGuardrails,
    });
    if (report.hasCriticalViolation) {
      for (const v of report.automatedChecks.criticalViolations) {
        if (v.type !== "conflicting_guardrails") {
          fails.push(`Creative Guardrail violation: ${v.explanation}`);
        }
      }
    }
  }

  return [...new Set(fails)];
}

// =====================================================================================================
// Script & Storyboard Spine — Section 5 quality gate (Annex B automated checklist) on script.json.
// runGate above is the legacy Product Spine v2 (Section 8, M1–M28) gate; only the two legacy endpoints
// with no UI caller (/api/session/*, /api/pipeline/generate) still use it.
// Checks the code can verify run here; the ones that need judgement (ending pays off the hook, human
// truth and emotional turn, mood held, occasion used as specified) are the writer's self-check (S-M11)
// and are reported as "self-check".
// =====================================================================================================
const contracts = require("./spines/contracts");
const storyboardLib = require("./spines/storyboard");
const { lineProblem, notEnglish } = require("./languageCheck");

const SCRIPT_BEATS = ["Hook", "Real moment", "Turn", "Payoff"];
const BROCHURE = /\b(best quality|premium quality|best-in-class|100% natural|no\.?\s*1\b|number one|trusted by millions|world[- ]class|one-?stop shop)\b|सर्वोत्तम गुणवत्ता|उत्तम गुणवत्ता|नंबर\s*(1|वन)/i;
// "Shop now" is a brochure line in someone's mouth, but the plain action S-M15 asks for as the closing spoken CTA
const SALES_LINE = /\b(shop|download) now\s*[.!]?$/i;
const TESTIMONIAL = /\b(real customer|genuine review|customer review|testimonial|5[- ]star review)\b|असली ग्राहक/i;
const NAMED_TRACK = /\b(song|track)\s*[:"“]|"[^"]+"\s+by\s+[A-Z]|\bby (arijit|a\.?\s*r\.?\s*rahman|badshah|diljit)\b/i;
const FLAT_CUT = /^(hard\s+|flat\s+|straight\s+|plain\s+)?cut\.?$/i;
const words = (s) => String(s || "").trim().split(/\s+/).filter(Boolean);
// a frame sentence about keeping space clear, or about what to avoid, isn't asking for that thing
// …and neither is a note on what Production adds later ("the callout will be placed by Production", "composited in post")
const FRAME_CAUTION = /\b(clear|free|empty|kept|keep|keeps|reserved|space for|room for|leave|leaves|left open|no|not|never|without|avoid|avoids|nothing|none|production|in post|composit\w*|placed by|will be placed|will sit|overlay zones?)\b/i;
const isNone = (s) => /^\s*(none|n\/a|-)?\s*$/i.test(String(s || ""));
const filled = (s) => String(s || "").trim().length > 0;
// S-M7 and S-M17: "up to about 12 words in a 5-second scene" (every scene is 5 seconds); one word of slack for "about".
const MAX_LINE_WORDS = 13;

// ---------- S-M15: the CTA is spoken in VO in the last scene and never shown on screen ----------
const MAX_CTA_WORDS = 8; // "a few words like 'Book your visit today'"
// an action, not a slogan: the words a call to action is made of, looked for in what the CTA says in English
const CTA_ACTION = /\b(order|book|reserve|call|phone|ring|whatsapp|message|text|dm|visit|come|drop (by|in)|stop by|walk in|step in|head|go|swing by|shop|buy|get|grab|pick|claim|download|install|try|taste|start|begin|join|sign up|register|enrol+|subscribe|follow|apply|ask|request|enquire|inquire|contact|chat|talk|speak|write|meet|check|see|find|explore|discover|browse|choose|switch|scan|tap|click|search|learn|schedule|plan|bring|send|share|donate|play|watch|save|open|log ?in|compare|upgrade|rent|hire|gift|collect|take)\b/i;
// an English super or callout that is a call to action, whatever the spoken one says
const CTA_ON_SCREEN = /^\W*(order|book|call|whatsapp|message|visit|shop|buy|download|explore|get a quote|sign up|register|apply|reserve|enquire)\b(\W+\w+){0,2}\W+(now|today|us)\W*$|^\W*(shop|order|buy|book|call|download|explore) now\W*$/i;
const CTA_FILLER = new Set(["now", "today", "your", "our", "the", "for", "and", "with", "from", "this", "here", "just", "one"]);
/** The CTA in the last scene's VO: all of it, or in a VO-led film (whose VO also tells the story) its last sentence. */
function ctaLineOf(vo, hasVo) {
  const parts = String(vo || "").trim().split(/(?<=[.!?।॥…])\s+/).filter((p) => /\p{L}/u.test(p));
  return hasVo ? parts[parts.length - 1] || "" : parts.join(" ");
}

// ---------- S-M10 with S-M2: callouts and disclaimers are translated, the brief is in English ----------
const wordTokens = (s) => String(s || "").normalize("NFC").toLowerCase().split(/[^\p{L}\p{M}\p{N}%₹]+/u).filter((t) => t.length > 2);
/** The figures in a text, Indian digits included: "₹१,५००" → ["1500"]. */
const figuresIn = (s) => (String(s || "").replace(/\p{Nd}/gu, (c) => (c <= "9" ? c : String((c.codePointAt(0) & 0xf) - 6))).match(/\d[\d,]*(?:\.\d+)?/g) || []).map((n) => n.replace(/,/g, ""));
// "free" in the nine Indian languages (and as the English word is spoken in their scripts): the claim most often made up
const SAYS_FREE = new RegExp(["मुफ़्त", "मुफ्त", "मोफत", "निःशुल्क", "नि:शुल्क", "फ़्री", "फ्री", "ਮੁਫ਼ਤ", "ਮੁਫਤ", "ਫ੍ਰੀ", "ਫ਼੍ਰੀ", "বিনামূল্যে", "বিনা মূল্যে", "ফ্রি", "ফ্রী", "ମାଗଣା", "ମୁଫତ", "ଫ୍ରି", "இலவச", "ஃப்ரீ", "ఉచిత", "ఫ్రీ", "ಉಚಿತ", "ಫ್ರೀ", "സൗജന്യ", "ഫ്രീ"]
  .map((w) => (/फ|ਫ|ফ|ଫ|ஃ|ఫ|ಫ|ഫ/.test(w[0]) ? `${w}(?![\\p{L}\\p{M}])` : w).normalize("NFC")).join("|"), "u");
const BRIEF_SAYS_FREE = /\bfree\b|complimentary|\bbogo\b|\bget (one|1)\b|on the house|\b(no|zero|without) (\w+ ){0,2}(cost|charge|fee)s?\b/i;

// S-M5 (Script Spine 3.0.0): no baked-in text. The one exception is a phone, app or website screen: the AI may draw a
// screen, an app view or a product interface the scene needs, described exactly in the scene's "Screen / UI asset"
// bullet (script.json ui_mockup) and kept simple, clean and true to the brand's real product. Any other writing asked
// for inside the picture (a sign, a board, a poster, a note, writing on a cake) is a hard stop: it is rewritten as a
// Super or Callout, which Production renders. Supers, callouts, CTA and disclaimers stay Production's; logos are never
// generated. (Text on the product's own packaging isn't checked here: that question is still open.)
const OVERLAY_TEXT = /\b(caption|captions|subtitle|subtitles|title card|on-?screen text|text overlay|overlay text|lower[- ]third (super|caption|graphic|title|text|banner))\b/i;
const SCREEN_CUE = /\b(phone|app|website|web ?page|laptop|tablet|order|checkout|payment|cart)\s+(screen|page|display)\b|\bscreen\s+(shows|showing|displays|reads|lights up with)\b|\b(app (interface|screen|view)|chat|whatsapp|message|messages|notification|incoming call|call screen|caller id|order confirmation)\b/i;
// writing that isn't on a screen: the boards and cakes S-M5's hard stop names, and their kin
const WRITING_CUE = /\b(signboard|signage|shop sign|sign (reads|says)|banner (reads|says)|poster|placard|handwritten|hand-written|sticky note|note (reads|says)|chit|checklist|menu card|menu board|chalkboard|blackboard|whiteboard|notice board|receipt|invoice|price tag|(icing|frosting) (reads|says|spells)|written in (icing|frosting|chocolate)|piped (message|letters|words))\b/i;
// "written on" / "the text reads" ask for writing too, unless the sentence is about the product's own packaging
const WRITING_WEAK = /\b(written on|text (reads|says))\b/i;
const PACKAGING_WORD = /\b(box|lid|pack|packet|packaging|label|jar|bottle|tin|carton|wrapper|pouch|bag)\b/i;
const NOT_SHOWN = /\b(dark|blank|black screen|turned off|switched off|screen off|face[- ]down|unreadable|not visible|no text|nothing on|out of focus)\b/i;
// a sentence that keeps writing out ("no signage", "a plain, unmarked box") isn't asking for it
const NO_WRITING = /\b(no|not|never|without|avoid|unmarked|unlabelled|unlabeled)\b/i;
// what the "Screen / UI asset" bullet must be about: a device or a screen
const UI_IS_SCREEN = /\b(screens?|phone|mobile|app|apps|website|web ?page|laptop|tablet|monitor|display|chat|whatsapp|instagram|notification|interface|ui)\b/i;
const SCREEN_MAX_WORDS = 12; // "keep it simple, clean": one piece of screen text, read in a 5-second scene
const sentencesOf = (text) => String(text || "").split(/(?<=[.;!?])\s+/);
/** Does this text show a phone, app or website screen the viewer can read? */
const showsScreen = (text) => sentencesOf(text).some((sn) => SCREEN_CUE.test(sn) && !NOT_SHOWN.test(sn));
/** The writing this text asks for inside the picture other than on a screen (a sign, a poster, a note), or "". */
function asksForWriting(text) {
  for (const sn of sentencesOf(text)) {
    if (SCREEN_CUE.test(sn) || NOT_SHOWN.test(sn) || NO_WRITING.test(sn)) continue;
    const m = sn.match(WRITING_CUE) || (!PACKAGING_WORD.test(sn) && sn.match(WRITING_WEAK));
    if (m) return m[0];
  }
  return "";
}
/** The exact words given for a screen: each piece in quotes. */
function quotedPieces(text) {
  const t = String(text || "");
  const out = [];
  for (const m of t.matchAll(/["“]([^"”]{1,240})["”]|‘([^’]{1,240})’|(?:^|[\s:(,—–-])'([^']{2,240})'(?=[\s.,;:)!?—–-]|$)/g)) out.push((m[1] || m[2] || m[3] || "").trim());
  return out.filter(Boolean);
}

/**
 * english: one entry per scene, the writer's note of what it translated — { callout, disclaimer } are the brief's own
 * words behind the scene's callout and disclaimer, { cta } says the spoken CTA in English. Only read for a film that
 * isn't in English; the note itself is checked against the brief, so it can't vouch for a claim the brief doesn't make.
 */
function runScriptGate(script, { header = {}, brief = {}, concept = null, storyboard = null, english = [] } = {}) {
  const fails = [];
  const checks = [];
  const check = (id, text, problems, status) => {
    const s = status || (problems.length ? "fail" : "pass");
    checks.push({ id, text, status: s, details: problems });
    if (s === "fail") fails.push(...problems);
  };
  const scenes = script.scenes || [];
  const format = script.format || "UGC";
  const rules = contracts.FORMAT_RULES[format] || contracts.FORMAT_RULES.UGC;
  const S = (sc, i) => `Scene ${sc.n || i + 1}`;

  // 1. Script header complete
  const headerFields = ["brand", "objective", "platform_format", "film_format", "angle", "lens", "hook", "ending", "mood", "moment", "language"];
  check("header", "Script header complete", headerFields.filter((k) => !filled(header[k])).map((k) => `Script header is missing "${k}" (it comes from brief.json / concept.json).`));

  // 2. Context Block fully filled, with product and character reference IDs
  const cb = script.context_block || {};
  const cbProblems = [];
  const chars = Array.isArray(cb.characters) ? cb.characters : [];
  if (chars.length !== 2) cbProblems.push(`Context Block has ${chars.length} character${chars.length === 1 ? "" : "s"} — every film has exactly two, and the story plays out between them.`);
  chars.forEach((c, i) => {
    const o = c && typeof c === "object" ? c : { description: c };
    if (!filled(o.ref || o.reference || o.ref_id)) cbProblems.push(`Context Block character ${i + 1} has no reference image ID.`);
    const desc = Object.values(o).filter((v) => typeof v === "string").join(" ");
    if (words(desc).length < 6) cbProblems.push(`Context Block character ${i + 1} is too thin — give age, gender, skin tone, hair, build, wardrobe, accessories.`);
  });
  if (!cb.product || !Object.keys(cb.product).length) cbProblems.push("Context Block product is empty.");
  else if (!filled(cb.product.ref || cb.product.reference || cb.product.ref_id)) cbProblems.push("Context Block product has no reference image ID.");
  if (!cb.setting || !Object.keys(cb.setting).length) cbProblems.push("Context Block setting is empty.");
  if (!cb.brand_elements || !Object.keys(cb.brand_elements).length) cbProblems.push("Context Block brand elements are empty.");
  check("context_block", "Context Block fully filled, with product and character reference IDs", cbProblems);

  // 3. Visual fields: complete pictures, physical actions only
  const visProblems = [];
  scenes.forEach((sc, i) => {
    if (words(sc.visual).length < 8) visProblems.push(`${S(sc, i)} Visual is not a complete picture.`);
    if (EMOTION_DIRECTION.test(sc.visual)) visProblems.push(`${S(sc, i)} Visual uses emotion as direction ("${(sc.visual.match(EMOTION_DIRECTION) || [""])[0]}") — physical actions only (S-M6).`);
    // writing and screens in the scene are allowed (S-M5) and checked below; words laid over the picture are not
    if (OVERLAY_TEXT.test(sc.visual)) visProblems.push(`${S(sc, i)} Visual asks for a caption or headline over the picture — put those words in the Super or Callout bullet; Production adds them (S-M5).`);
    if (!filled(sc.shot) || !filled(sc.camera)) visProblems.push(`${S(sc, i)} is missing the shot size or camera move.`);
  });
  check("visual", "Visual fields are complete pictures, physical actions only, inside the safe zones", visProblems);

  // 4. On-screen elements filled for every scene (Section 3's five; the CTA is no longer one of them, S-M15)
  const osProblems = [];
  scenes.forEach((sc, i) => {
    for (const k of ["super", "callout", "disclaimer", "ui_mockup", "logo"]) if (!filled(sc[k])) osProblems.push(`${S(sc, i)} on-screen element "${k === "ui_mockup" ? "Screen / UI asset" : k}" is empty — write it, or "none".`);
    if (!isNone(sc.super) && words(sc.super).length > 6) osProblems.push(`${S(sc, i)} super is longer than 6 words.`);
  });
  check("on_screen", "On-screen elements filled for every scene", osProblems);

  // 5. Dialogue rules (S-M7, per format)
  const dlgProblems = [];
  const speakerScenes = {};
  let totalLines = 0;
  scenes.forEach((sc, i) => {
    const lines = (sc.dialogue || []).filter((d) => filled(d.line));
    const per = {};
    for (const d of lines) {
      const who = String(d.speaker || "").trim() || "?";
      per[who] = (per[who] || 0) + 1;
      totalLines++;
      if (words(d.line).length > MAX_LINE_WORDS) dlgProblems.push(`${S(sc, i)}: ${who}'s line has ${words(d.line).length} words — keep it to about 12 in a 5-second scene (S-M7).`);
    }
    for (const [who, n] of Object.entries(per)) {
      if (n > 1) dlgProblems.push(`${S(sc, i)}: ${who} has ${n} lines — max 1 line per character per scene (S-M7).`);
      speakerScenes[who] = (speakerScenes[who] || 0) + 1;
    }
    if (rules.hasVo) {
      if (lines.length) dlgProblems.push(`${S(sc, i)} has on-screen dialogue — VO-led films use one voice; people act but don't speak.`);
      if (!filled(sc.vo)) dlgProblems.push(`${S(sc, i)} has no VO line — VO-led films have one crisp VO line per scene.`);
    }
  });
  if (rules.speakerSceneCap) {
    const cap = Math.max(1, scenes.length - 1);
    for (const [who, n] of Object.entries(speakerScenes)) if (n > cap) dlgProblems.push(`UGC: ${who} speaks in ${n} of ${scenes.length} scenes — at most ${cap}; the other beat is B-roll (S-M7, Section 6).`);
  }
  if (format === "Storytelling" && totalLines >= 3 && Object.keys(speakerScenes).length < 2) dlgProblems.push("Storytelling: every line comes from one character — rotate speakers across scenes (S-M7).");
  check("dialogue", "Dialogue ≤ 1 line per character per scene, up to about 12 words in a 5-second scene, spread across characters (UGC/Founder: speaker in ≤ 3 scenes)", dlgProblems);

  // Two characters, everywhere (the app's production rule): only the Context Block's two people speak or are
  // featured in a scene; anyone else in a visual is a third featured person (background activity excepted).
  const twoProblems = [];
  const castOf = chars.slice(0, 2);
  const castNames = castOf.map((c) => (c && typeof c === "object" ? c.name || c.role : String(c || "")) || "the character").join(" and ") || "the two characters";
  const isCast = (speaker) => castOf.some((c) => storyboardLib.mentions(speaker, c));
  scenes.forEach((sc, i) => {
    for (const d of (sc.dialogue || []).filter((x) => filled(x.line))) {
      const who = String(d.speaker || "").trim();
      if (/^(vo|v\.o\.|voiceover|narrator)$/i.test(who)) continue;
      if (castOf.length === 2 && !isCast(who)) twoProblems.push(`${S(sc, i)}: "${who}" speaks but isn't one of the two characters — the story plays out between them.`);
    }
    const extra = contracts.extraPeople(sc.visual, castOf);
    if (extra.length) twoProblems.push(`${S(sc, i)} features a third person (${extra.map((w) => `"${w}"`).join(", ")}) — rewrite the visual with only ${castNames} in it (or move anyone else to the unnamed, out-of-focus background).`);
  });
  // hands that belong to neither character ("two hands, no character named, tie the ribbon") are a third person:
  // the video model invents whose hands they are, and they don't match either character
  // Hands are stray when no sentence about hands says whose they are (a character's name, or "he/she/they/his/her/
  // their"); a later "both pairs of hands" refers back to hands already named. Anonymous wording ("anonymous hands",
  // "a pair of hands") is caught as a third person by contracts.extraPeople.
  const strayHands = (text) => {
    const withHands = String(text || "").split(/(?<=[.!?;])\s+/).filter((sn) => /\bhands?\b/i.test(sn));
    const owned = (sn) => /\b(he|she|they|his|her|their|him|them)\b/i.test(sn) || castOf.some((c) => storyboardLib.mentions(sn, c, { ruleOut: false }));
    return withHands.length > 0 && !withHands.some(owned);
  };
  scenes.forEach((sc, i) => {
    if (castOf.length === 2 && strayHands(sc.visual)) twoProblems.push(`${S(sc, i)} shows hands that belong to neither character — make them ${castOf.map((c) => `${(c && c.name) || "a character"}'s`).join(" or ")} (no third person, not even hands).`);
  });
  // both characters are seen: the story plays out between two people on screen, not one person and a voice
  castOf.forEach((c, i) => {
    const o = c && typeof c === "object" ? c : { description: String(c || "") };
    const desc = Object.values(o).filter((v) => typeof v === "string").join(" ");
    const who = o.name || o.role || `Character ${i + 1}`;
    if (/\b(not seen|unseen|never seen|voice[- ]only|only (a |as a )?voice|off-?screen|heard only|only heard)\b/i.test(desc)) twoProblems.push(`Context Block character ${i + 1} (${who}) is never seen — both characters appear on screen; the story plays out between them.`);
    else if (castOf.length === 2 && !scenes.some((sc) => storyboardLib.mentions(sc.visual, c))) twoProblems.push(`${who} doesn't appear in any scene's visual — both characters appear on screen.`);
  });
  check("two_characters", "Exactly two characters; no third featured person in any scene", twoProblems);

  // 6. Everything the audience hears or reads is in brief.language and its script (S-M2): dialogue, VO, supers,
  // callouts and disclaimers. The words on a phone screen are the brand's real product and stay as the writer quotes them.
  const langProblems = [];
  const scriptName = (script.language && script.language.script) || "Latin";
  const languageName = (script.language && script.language.name) || "English";
  const inEnglish = scriptName === "Latin" && /^english$/i.test(languageName);
  const brandName = (brief.company && brief.company.brand) || "";
  const spoken = [];
  scenes.forEach((sc, i) => {
    for (const d of sc.dialogue || []) if (filled(d.line)) spoken.push([S(sc, i), d.line]);
    if (filled(sc.vo)) spoken.push([S(sc, i), sc.vo]);
  });
  for (const [where, line] of spoken) {
    const why = lineProblem(line, scriptName, { names: [brandName] });
    if (why) langProblems.push(`${where}: "${line.slice(0, 40)}" ${why} (S-M2).`);
  }
  scenes.forEach((sc, i) => {
    for (const k of ["super", "callout", "disclaimer"]) {
      const why = isNone(sc[k]) ? "" : lineProblem(sc[k], scriptName, { names: [brandName], onScreen: true });
      if (why) langProblems.push(`${S(sc, i)} ${k} "${String(sc[k]).slice(0, 40)}" ${why} (S-M2).`);
    }
  });
  check("language", "Dialogue, VO, supers, callouts and disclaimers in brief.language and its correct script", langProblems);

  // 6b. Everything else is in English (S-M2). Annex B has no line for this: it enforces the rule itself. The brand and
  // product names, the user's event and the user's own Do's keep their spelling; quoted words (a spoken line, a
  // screen's text) are the film's. Brand elements aren't checked: they are only placement and on/off.
  const englishProblems = [];
  const ownNames = [brandName, brief.company && brief.company.product, brief.occasion && brief.occasion.event];
  const userRules = (brief.dos_donts || []).filter((d) => d.source === "user" && d.rule).map((d) => String(d.rule));
  const foreign = (text, opts) => notEnglish(userRules.reduce((t, r) => t.split(r).join(" "), String(text || "")), { names: ownNames, ...opts });
  const flat = (v) => (v && typeof v === "object" ? Object.values(v).map(flat).join(" ") : String(v || ""));
  const onlyWords = `only what the audience hears or reads is in ${languageName} (S-M2)`;
  for (const k of ["objective", "film_format", "angle", "lens", "hook", "ending", "mood", "moment"]) {
    if (foreign(header[k], { quoted: k === "ending" })) englishProblems.push(`Script header "${k}" must be in English — ${onlyWords}.`);
  }
  for (const k of ["characters", "product", "setting"]) {
    if (foreign(flat(cb[k]))) englishProblems.push(`Context Block ${k} must be in English — ${onlyWords}.`);
  }
  scenes.forEach((sc, i) => {
    const bad = ["visual", "shot", "camera", "ui_mockup", "logo", "ambience", "sfx", "music_mood", "transition_out", "edit_notes"].filter((k) => foreign(sc[k]));
    if (bad.length) englishProblems.push(`${S(sc, i)} ${bad.join(", ")} must be in English — ${onlyWords}.`);
  });
  for (const f of (storyboard && storyboard.frames) || []) {
    const bad = [["composition", storyboardLib.ownComposition(f)], ["subject", String(f.subject || "").split(" As in the Context Block: ")[0]], ["product", String(f.product || "").split(" — ").slice(1).join(" — ")]].filter(([, v]) => foreign(v)).map(([k]) => k);
    if (bad.length) englishProblems.push(`Frame ${f.scene} ${bad.join(", ")} must be in English — ${onlyWords}.`);
  }
  check("english_fields", "Script header, Context Block, Visual, Sound Design, Editing Notes and frame descriptions in English (S-M2; not in Annex B)", englishProblems);

  // 6c. The last scene carries the CTA, spoken in VO only and never on screen (S-M15)
  const ctaProblems = [];
  const lastIndex = scenes.length - 1;
  const last = scenes[lastIndex] || {};
  const ctaLine = ctaLineOf(last.vo, rules.hasVo);
  const lastName = S(last, lastIndex);
  if (!ctaLine) ctaProblems.push(`${lastName} has no spoken CTA — after the payoff beat, end on a short call to action in "vo", said off-screen (S-M15).`);
  else {
    if (words(ctaLine).length > MAX_CTA_WORDS) ctaProblems.push(`${lastName} CTA has ${words(ctaLine).length} words — a few words only (${MAX_CTA_WORDS} at most), as its own ${rules.hasVo ? "last sentence in \"vo\"" : "VO line"} (S-M15).`);
    const says = inEnglish ? ctaLine : String((english[lastIndex] && english[lastIndex].cta) || "");
    if (!says.trim()) ctaProblems.push(`${lastName} CTA: write what "${ctaLine.slice(0, 60)}" says in English in that scene's "english" → "cta", so it can be checked (S-M15).`);
    else {
      // the user's own CTA, in whatever words they typed it, is right as it is; without one, the CTA has to ask for an action
      const wanted = wordTokens(brief.mandatories && brief.mandatories.cta).filter((t) => /\p{L}/u.test(t) && !CTA_FILLER.has(t));
      const saysTheirs = wordTokens(`${says} ${ctaLine}`).some((t) => wanted.includes(t));
      if (wanted.length && !saysTheirs) ctaProblems.push(`${lastName} CTA doesn't say the brief's CTA, "${brief.mandatories.cta}"${inEnglish ? "" : ` — say it in ${languageName}, and use the brief's words in "english" → "cta"`} (S-M15).`);
      else if (!wanted.length && !CTA_ACTION.test(says)) ctaProblems.push(`${lastName} CTA ("${says.slice(0, 60)}") isn't an action — ask the viewer to do one thing: order, book, call, visit… (S-M15).`);
    }
  }
  const ctaTokens = new Set(wordTokens(ctaLine));
  scenes.forEach((sc, i) => {
    if (!isNone(sc.cta)) ctaProblems.push(`${S(sc, i)} has an on-screen CTA ("${String(sc.cta).slice(0, 40)}") — the CTA is only spoken, in the last scene's VO; write "none" (S-M15).`);
    for (const k of ["super", "callout"]) {
      if (isNone(sc[k])) continue;
      const t = [...new Set(wordTokens(sc[k]))];
      const same = t.filter((w) => ctaTokens.has(w)).length;
      const repeats = t.length > 0 && same >= 2 && same / Math.max(t.length, ctaTokens.size) >= 0.6;
      if (repeats || CTA_ON_SCREEN.test(sc[k])) ctaProblems.push(`${S(sc, i)} ${k} "${String(sc[k]).slice(0, 40)}" puts the CTA on screen — it is only spoken, in the last scene's VO (S-M15).`);
    }
  });
  check("cta", "Last scene carries the CTA (spoken in VO only, never on screen)", ctaProblems);

  // 4b. Nothing asks the model to generate text or a logo; screen / UI assets are described exactly (S-M5, Annex B).
  // Writing inside the picture is only ever a phone, app or website screen. A scene that shows one says exactly what it
  // shows in "Screen / UI asset", each piece of text on it in quotes: simple (12 words at most a piece) and with no
  // figure the brief doesn't back (S-M10). Any other writing asked for (a sign, a poster, a note) is a hard stop: those
  // words become a Super or Callout, which Production renders.
  const inSceneProblems = [];
  const backedText = [...((brief.rtbs || []).map((r) => `${r.claim} ${r.proof}`)), brief.mandatories && brief.mandatories.offer, brief.company && brief.company.offer].filter(Boolean).join(" ").toLowerCase().replace(/\s+/g, "");
  const FIGURE = /(?:₹|rs\.?\s?|inr\s?)\s?\d[\d,]*|\d+(?:\.\d+)?\s?%|\d+\s?(?:%\s?)?off\b/gi;
  scenes.forEach((sc, i) => {
    const ui = String(sc.ui_mockup || "");
    const pieces = isNone(ui) ? [] : quotedPieces(ui);
    const offScreen = asksForWriting(sc.visual);
    if (offScreen) inSceneProblems.push(`${S(sc, i)} asks for writing inside the picture ("${offScreen}") — only a phone, app or website screen is drawn in the scene; put those words in the Super or Callout, which Production adds (S-M5).`);
    if (!isNone(ui) && !UI_IS_SCREEN.test(ui)) inSceneProblems.push(`${S(sc, i)} "Screen / UI asset" isn't a phone, app or website screen — any other words inside the picture go in the Super or Callout, which Production adds (S-M5).`);
    if (showsScreen(sc.visual) && !pieces.length) inSceneProblems.push(`${S(sc, i)} shows a phone, app or website screen — say exactly what it shows in "Screen / UI asset", each piece of text on it in quotes (S-M5).`);
    else if (!isNone(ui) && !pieces.length) inSceneProblems.push(`${S(sc, i)} "Screen / UI asset" doesn't say exactly what the screen shows — put each piece of text on it in quotes, or write "none" (S-M5).`);
    if (/\b(logo|brand ?mark)\b/i.test(ui)) inSceneProblems.push(`${S(sc, i)} asks the model to draw a logo — Production adds the logo (S-M5).`);
    for (const p of pieces) {
      if (words(p).length > SCREEN_MAX_WORDS) inSceneProblems.push(`${S(sc, i)} screen text "${p.slice(0, 40)}…" is too long — keep the screen simple: ${SCREEN_MAX_WORDS} words at most per piece (S-M5).`);
      for (const fig of p.match(FIGURE) || []) {
        if (!backedText.includes(fig.toLowerCase().replace(/\s+/g, ""))) inSceneProblems.push(`${S(sc, i)} screen text shows "${fig.trim()}", which isn't in the brief's offer or proof points (S-M10).`);
      }
    }
  });
  check("in_scene_text", "Nothing asks the model to generate text or a logo; screen / UI assets are described exactly", inSceneProblems);

  // 7. Sound Design = ambience + SFX + music mood note; no named tracks
  const sndProblems = [];
  scenes.forEach((sc, i) => {
    for (const k of ["ambience", "sfx", "music_mood"]) if (!filled(sc[k])) sndProblems.push(`${S(sc, i)} Sound Design is missing "${k}".`);
    if (NAMED_TRACK.test(`${sc.music_mood} ${sc.sfx}`)) sndProblems.push(`${S(sc, i)} names a song or track — use a music mood note only.`);
  });
  check("sound", "Sound Design = ambience + SFX + music mood note; no named tracks", sndProblems);

  // 8. Transition out for every scene; no flat hard cut after the hook
  const trProblems = [];
  scenes.forEach((sc, i) => {
    if (!filled(sc.transition_out)) trProblems.push(`${S(sc, i)} has no "Transition out".`);
    else if (i < scenes.length - 1 && FLAT_CUT.test(String(sc.transition_out).split(/[–—-]/)[0].trim())) trProblems.push(`${S(sc, i)} uses a flat hard cut — link the scenes with a match, motion, prop, sound or eye-line.`);
  });
  check("transitions", "Transition out written for every scene; no flat hard cut after the hook", trProblems);

  // 9. Editing Notes = edit-step cues only
  // (a note about what Production adds or what is not generated — "the super is not in the generated frame" — isn't a
  // generation instruction; "generate with a zoom effect" is)
  const genInstruction = (notes) => String(notes || "").split(/(?<=[.;!?])\s+/).some((sn) => /\bgenerat/i.test(sn) && !FRAME_CAUTION.test(sn));
  check("edit_notes", "Editing Notes = edit-step cues only", scenes.filter((sc) => genInstruction(sc.edit_notes)).map((sc, i) => `${S(sc, i)} Editing Notes contain generation instructions (S-M9).`));

  // 10. Scene count matches the length; VO-led within about 40–50 words per 20s
  const plan = contracts.scenePlan(script.length_s);
  const countProblems = [];
  if (scenes.length !== plan.count) countProblems.push(`The script has ${scenes.length} scenes; a ${plan.length_s}s film has ${plan.count} (S-M3).`);
  scenes.forEach((sc, i) => { if (!SCRIPT_BEATS.includes(sc.beat)) countProblems.push(`${S(sc, i)} beat "${sc.beat}" is not one of Hook, Real moment, Turn, Payoff.`); });
  if (scenes.length && scenes[0].beat !== "Hook") countProblems.push("Scene 1 must be the Hook.");
  if (scenes.length && scenes[scenes.length - 1].beat !== "Payoff") countProblems.push(`Scene ${scenes.length} must be the Payoff.`);
  if (rules.hasVo) {
    const voWords = scenes.reduce((n, sc) => n + words(sc.vo).length, 0);
    const r = contracts.voWordRange(plan.length_s);
    // the writer is asked for 40–50 words per 20s; the spine says "about", so the check allows 10% either side
    if (voWords < Math.floor(r.min * 0.9) || voWords > Math.ceil(r.max * 1.1)) countProblems.push(`VO runs ${voWords} words; a ${plan.length_s}s VO-led film runs about ${r.min}–${r.max}.`);
  }
  check("scene_count", "Scene count matches the length; VO-led within about 40–50 words per 20s", countProblems);

  // 11–13. Judgement items: the writer's self-check (S-M11)
  check("ending_payoff", "The ending pays off the hook (same place, prop, line or question resolved)", [], "self-check");
  const moodProblems = [];
  if (!filled(header.mood)) moodProblems.push("No mood chosen.");
  scenes.forEach((sc, i) => { if (!filled(sc.music_mood)) moodProblems.push(`${S(sc, i)} has no music mood note.`); });
  check("mood", "One mood chosen and held across all scenes", moodProblems, moodProblems.length ? "fail" : "self-check");
  check("human_truth", "One human truth and one clear emotional turn (Scene 3 or 4)", [], "self-check");

  // 14. No brochure or slogan lines
  check("brochure", "No brochure or slogan lines; the last line or beat is specific to this brand", spoken.filter(([, l]) => BROCHURE.test(l) || (SALES_LINE.test(l) && !String(l).trim().endsWith(ctaLine || "\n"))).map(([w, l]) => `${w}: "${l.slice(0, 40)}" is a brochure line — write how people actually talk.`));

  // 15. Claims and callouts from brief.rtbs or the offer; all required disclaimers present
  const claimProblems = [];
  const allowedClaims = [...((brief.rtbs || []).map((r) => `${r.claim} ${r.proof}`)), brief.mandatories && brief.mandatories.offer, brief.company && brief.company.offer].filter(Boolean).join(" ").toLowerCase();
  const tokens = wordTokens;
  const allowedTokens = tokens(allowedClaims);
  const allowedFigures = new Set(figuresIn(allowedClaims));
  // a translated callout's source is the brief's own words, near enough word for word: at most one word in three is new
  const inBrief = (t) => allowedTokens.some((a) => a === t || (Math.min(a.length, t.length) >= 4 && (a.startsWith(t) || t.startsWith(a))));
  const plainText = (s) => String(s || "").toLowerCase().replace(/[^\p{L}\p{M}\p{N}%₹&]+/gu, " ").trim();
  const fromBrief = (source) => {
    const t = tokens(source);
    if (!t.length) return plainText(source).length > 0 && ` ${plainText(allowedClaims)} `.includes(` ${plainText(source)} `); // "24/7"
    return t.filter((w) => !inBrief(w)).length <= Math.floor(t.length / 3);
  };
  const noteOf = (i, k) => String((english[i] && english[i][k]) || "").trim();
  scenes.forEach((sc, i) => {
    if (isNone(sc.callout)) return;
    const where = `${S(sc, i)} callout "${sc.callout}"`;
    const t = tokens(sc.callout);
    if (inEnglish) {
      if (!allowedClaims || (t.length && !t.some((w) => allowedClaims.includes(w)))) claimProblems.push(`${where} is not from brief.rtbs or the offer (S-M10).`);
      return;
    }
    // The brief is in English and the callout is in the film's language, so their words can't be compared. The writer
    // says which words of the brief it translated; that note must be in the brief, and no figure or "free" can be new.
    const source = noteOf(i, "callout");
    const briefInLanguage = t.some((w) => /\p{M}|[\u0900-\u0D7F]/u.test(w) && allowedTokens.includes(w)); // the user wrote the offer in the language
    if (!allowedClaims || (source && !fromBrief(source))) claimProblems.push(`${where}${source ? ` ("${source}")` : ""} is not from brief.rtbs or the offer (S-M10).`);
    else if (!source && !briefInLanguage && t.some((w) => /\p{L}/u.test(w))) claimProblems.push(`${where}: copy the words of brief.rtbs or the offer it translates into that scene's "english" → "callout", so it can be checked (S-M10).`);
    const newFigure = [...figuresIn(sc.callout), ...figuresIn(source)].find((n) => !allowedFigures.has(n));
    if (newFigure) claimProblems.push(`${where} shows "${newFigure}", which isn't in brief.rtbs or the offer (S-M10).`);
    if (SAYS_FREE.test(String(sc.callout).normalize("NFC")) && !BRIEF_SAYS_FREE.test(allowedClaims) && !SAYS_FREE.test(allowedClaims.normalize("NFC"))) claimProblems.push(`${where} says something is free, which isn't in brief.rtbs or the offer (S-M10).`);
  });
  const disclaimersText = scenes.map((sc) => sc.disclaimer).join(" ").toLowerCase();
  // Only the words to show are matched. An entry that is guidance about a disclaimer (a brief.json saved before the
  // Brief Spine kept these apart) is never matched word for word — it couldn't appear in any script: the words it
  // names are, and the guidance itself goes to the writer's self-check below.
  const { disclaimers: requiredDisclaimers, guidance: disclaimerGuidance } = contracts.splitDisclaimers((brief.mandatories && brief.mandatories.disclaimers) || []);
  for (const d of requiredDisclaimers) {
    const key = String(d).toLowerCase().slice(0, 24);
    // shown in the film's language: some scene has a disclaimer whose note names these words of the brief
    const translated = !inEnglish && scenes.some((sc, i) => !isNone(sc.disclaimer) && plainText(noteOf(i, "disclaimer")).includes(plainText(d)));
    if (!disclaimersText.includes(key) && !translated) claimProblems.push(`Required disclaimer missing: "${d}".${inEnglish ? "" : ` Show it in ${languageName} in one scene's Disclaimer, and copy the brief's words into that scene's "english" → "disclaimer".`}`);
  }
  if (!inEnglish) {
    const disclaimerFigures = new Set(figuresIn(JSON.stringify(brief))); // a date, a licence number or a limit, from anywhere in it
    scenes.forEach((sc, i) => {
      const n = isNone(sc.disclaimer) ? "" : figuresIn(sc.disclaimer).find((x) => !disclaimerFigures.has(x));
      if (n) claimProblems.push(`${S(sc, i)} disclaimer shows "${n}", which isn't in the brief (S-M10).`);
    });
  }
  check("claims", "Every claim and callout comes from brief.rtbs or the offer; all required disclaimers present", claimProblems);
  if (disclaimerGuidance.length) check("disclaimer_guidance", "Disclaimer guidance in the brief is followed (the writer's self-check: it is guidance, not words to show)", disclaimerGuidance, "self-check");

  // 16. No fake testimonial, no deities, no named competitors, no copied lines
  const safety = [];
  scenes.forEach((sc, i) => {
    if (DEITY.test(sc.visual)) safety.push(`${S(sc, i)} shows deities or idols.`);
    // (the Screen / UI asset too: a review on a phone screen is still a testimonial)
    if (TESTIMONIAL.test(`${sc.visual} ${(sc.dialogue || []).map((d) => d.line).join(" ")} ${sc.vo} ${isNone(sc.ui_mockup) ? "" : sc.ui_mockup}`)) safety.push(`${S(sc, i)} reads as a testimonial — acted people are acted.`);
  });
  check("safety", "No fake testimonial, no deities, no named competitors, no copied hook lines or taglines", safety);

  // 17. Frame check on every frame description (Section 4); locks saved
  const frameProblems = [];
  const frames = (storyboard && Array.isArray(storyboard.frames)) ? storyboard.frames : [];
  if (!frames.length) frameProblems.push("No frame descriptions were written (Section 4).");
  const prod = cb.product || {};
  for (const f of frames) {
    const F = `Frame ${f.scene}`;
    // only what the writer composed for this frame: the Context Block lines the app inserts word for word (a
    // product's own packaging can carry its logo) are the real product and people, not something asked for
    const subjectNote = String(f.subject || "").split(" As in the Context Block: ")[0];
    const productNote = String(f.product || "").includes(" — ") ? String(f.product).split(" — ").slice(1).join(" — ") : "";
    // (the composition's own words: the scene's "Screen / UI asset" the app appends word for word is checked with the scene)
    const written = [storyboardLib.ownComposition(f), subjectNote, productNote].join(" ");
    // the product is named and described exactly (shape, colour, label side)
    if (f.product !== "Not in frame." && !["colour", "packaging", "label_side"].every((k) => filled(prod[k]))) frameProblems.push(`${F}: the product isn't described exactly — the Context Block product needs colour, packaging and label side.`);
    // characters match the Context Block word for word
    // (who is in frame is read from the writer's note, as the frame builder reads it — the appended Context Block
    // lines can name the other character, e.g. "Priya's husband")
    for (const c of castOf) if (storyboardLib.mentions(subjectNote, c) && !String(f.subject).includes(storyboardLib.characterLine(c))) frameProblems.push(`${F}: ${c.name || "a character"} isn't described exactly as in the Context Block.`);
    // No text or logos asked for inside the frame, and no caption or headline laid over it (Production adds those); a
    // phone, app or website screen is described exactly — the frame carries the scene's "Screen / UI asset".
    // Sentences that keep a safe zone clear for a placeholder, or say what to avoid, aren't asking for anything.
    const asking = (text) => String(text || "").split(/(?<=[.;!?])\s+/).filter((sn) => !FRAME_CAUTION.test(sn)).join(" ");
    const asked = asking(written);
    if (/\b(logo|brand ?mark)\b[^.]{0,40}\b(on|in|across|printed|appears|visible)\b/i.test(asked)) frameProblems.push(`${F} asks for a logo inside the frame — Production adds the logo (S-M5).`);
    if (OVERLAY_TEXT.test(asked)) frameProblems.push(`${F} asks for a caption or headline over the picture — Production adds those (S-M5).`);
    const frameScene = scenes.find((sc) => Number(sc.n) === Number(f.scene)) || {};
    const frameWriting = asksForWriting(asked);
    if (frameWriting) frameProblems.push(`${F} asks for writing inside the picture ("${frameWriting}") — only a phone, app or website screen is drawn; Production adds the other words (S-M5).`);
    if (showsScreen(asked) && !quotedPieces(isNone(frameScene.ui_mockup) ? "" : frameScene.ui_mockup).length) frameProblems.push(`${F} shows a screen without saying exactly what it shows — spell it out in the scene's "Screen / UI asset" (S-M5).`);
    // nothing breaks safety (Do's and Don'ts are checked with the script below)
    if (DEITY.test(written) || TESTIMONIAL.test(written)) frameProblems.push(`${F} breaks safety (deities or a testimonial).`);
    // a composition is written (foreground, middle, background, where the subject sits); whether it fits the safe
    // zones is judgement (below) — the placeholder positions themselves are set inside the safe zones by the app
    if (words(f.composition).length < 8) frameProblems.push(`${F} has no composition — foreground, middle, background and where the subject sits.`);
    // two characters
    const extra = contracts.extraPeople(`${subjectNote} ${f.composition}`, castOf);
    if (extra.length) frameProblems.push(`${F} features a third person (${extra.join(", ")}).`);
    if (castOf.length === 2 && strayHands(subjectNote)) frameProblems.push(`${F} shows hands that belong to neither character — name whose hands they are.`);
  }
  const locks = (storyboard && storyboard.locks) || {};
  if (frames.length && (!Array.isArray(locks.characters) || locks.characters.length !== 2 || !filled(locks.product))) frameProblems.push("Consistency locks are incomplete — two character descriptions and the product description.");
  check("frames", "Frame check passed on every frame description; locks saved", frameProblems);
  // judgement items of the frame check: the setting looks real (S-M8) and each composition fits the safe zones
  check("frames_real_setting", "Every frame's setting looks real (S-M8)", [], "self-check");
  check("frames_safe_zones", "Every frame's composition fits the safe zones", [], "self-check");

  // 18. Do's and Don'ts that apply to the script
  const ddProblems = [];
  // the frame descriptions' written parts are checked too (Section 4: nothing breaks the Do's and Don'ts)
  const sceneText = [
    ...scenes.map((sc) => [sc.visual, (sc.dialogue || []).map((d) => d.line).join(" "), sc.vo, sc.super, sc.callout].join(" ")),
    ...frames.map((f) => [f.composition, f.subject, f.product].join(" ")),
  ].join("\n");
  const notes = scenes.map((sc) => String(sc.edit_notes || "").toLowerCase());
  const judgedDonts = [];
  for (const d of brief.dos_donts || []) {
    if (d.strength !== "must" || !(d.applies_to || []).includes("script") || contracts.FILM_FORMAT_RULE_RE.test(d.rule)) continue;
    const key = tokens(d.rule).filter((t) => !["must", "include", "never", "don't", "dont", "the", "and", "with"].includes(t));
    // Brand and category legal rules are claim limits and conditions ("omit 'pure' unless certified", "FSSAI number
    // if a quality claim is made"), not words to place: the writer self-checks them; their words to show are disclaimers.
    if (d.source !== "user" && /\b(legal|claims?|compliance|regulat\w*|disclaimers?)\b/i.test(d.type)) { judgedDonts.push(d.rule); continue; }
    if (/not include|never|don'?t/i.test(`${d.type} ${d.rule}`)) {
      // The word check is built for the user's own Don'ts ("Do not mention DiamondPlaza" → "DiamondPlaza"). Brand
      // and category Don'ts (B-M11) are sentences ("no health claims about sweet products"); matching their words
      // fails scripts that merely say "sweet". The writer self-checks those against brief.dos_donts (S-M11).
      if (d.source !== "user") { judgedDonts.push(d.rule); continue; }
      const v = validateOutputAgainstGuardrails({ outputText: sceneText, stage: "script", guardrails: { dos: [], donts: [{ id: "dd", text: d.rule, priority: "critical" }] } });
      if (v.hasCriticalViolation) ddProblems.push(`Don't broken: "${d.rule}" (the script says "${v.automatedChecks.criticalViolations[0].matchedFragment || ""}" — leave it out of every line, picture and frame, even to say it isn't there).`);
    } else if (!notes.some((n) => /must include/.test(n) && key.some((k) => n.includes(k)))) {
      ddProblems.push(`"Must include" not placed in a named scene's Editing Notes: "${d.rule}" (S-M13).`);
    }
  }
  check("dos_donts", "Every Do and Don't that applies to the script is met; each \"must include\" is placed in a named scene", ddProblems);
  if (judgedDonts.length) check("dos_donts_judged", "Brand and category Don'ts and legal rules are respected (the writer's self-check; a word match can't judge them)", judgedDonts, "self-check");

  // 19. Occasion as the concept specified — judgement
  check("occasion", "The occasion (if any) appears only as the concept specified, with its don'ts respected", [], "self-check");

  return { failures: [...new Set(fails)], checks, passed: !fails.length };
}

module.exports = { runGate, speakerMatches, formatMatches, runScriptGate, SCRIPT_BEATS, MAX_LINE_WORDS, MAX_CTA_WORDS };
