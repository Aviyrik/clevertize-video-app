// What each model call costs: one line per response, and a total per run.
// A run is one API request, or one background job a request starts (the brief is written after its request has been
// answered). Nested runs keep their own totals; a call made outside any run is still logged on its own line.
// Grep "[claude usage]" for calls and "[claude run]" for totals.
const { AsyncLocalStorage } = require("node:async_hooks");

const runs = new AsyncLocalStorage();
const FIELDS = ["input_tokens", "output_tokens", "cache_creation_input_tokens", "cache_read_input_tokens"];
const zero = () => ({ calls: 0, truncated: 0, ...Object.fromEntries(FIELDS.map((f) => [f, 0])) });
const num = (v) => (Number.isFinite(v) ? v : 0);
const list = (o) => FIELDS.map((f) => `${f}=${o[f]}`).join(" ");

function add(total, u) {
  total.calls += 1;
  if (u.stop_reason === "max_tokens") total.truncated += 1;
  for (const f of FIELDS) total[f] += u[f];
}

/** Logs one model response and adds it to the current run. */
function record({ stage = "unlabelled", model = "", usage = {}, stopReason = null, maxTokens = null, text = "" }) {
  const u = { stop_reason: stopReason, ...Object.fromEntries(FIELDS.map((f) => [f, num((usage || {})[f])])) };
  const searches = num(usage && usage.server_tool_use && usage.server_tool_use.web_search_requests); // billed separately
  console.log(`[claude usage] stage=${stage} model=${model} ${list(u)} stop_reason=${stopReason}${searches ? ` web_searches=${searches}` : ""}`);
  if (stopReason === "max_tokens") {
    console.warn(`[claude truncated] stage=${stage} model=${model} max_tokens=${maxTokens} output_tokens=${u.output_tokens} last_200=${JSON.stringify(String(text).slice(-200))}`);
  }
  const run = runs.getStore();
  if (!run) return;
  add(run.total, u);
  const key = `${stage} (${model})`;
  if (!run.stages.has(key)) run.stages.set(key, zero());
  add(run.stages.get(key), u);
  if (run.finished) report(run); // a call that outlived its run: log the total again rather than lose it
}

function report(run) {
  if (!run.total.calls) return;
  const { total } = run;
  console.log(`[claude run] ${run.name} calls=${total.calls} ${list(total)}${total.truncated ? ` truncated=${total.truncated}` : ""}`);
  for (const [stage, t] of run.stages) console.log(`[claude run]   ${stage} calls=${t.calls} ${list(t)}${t.truncated ? ` truncated=${t.truncated}` : ""}`);
}

const newRun = (name) => ({ name, total: zero(), stages: new Map(), finished: false });
function finish(run) {
  if (run.finished) return;
  run.finished = true;
  report(run);
}

/** Runs fn as its own run and logs the total when it settles. */
async function withRun(name, fn) {
  const run = newRun(name);
  try { return await runs.run(run, fn); } finally { finish(run); }
}

/** Express middleware: every API request is a run; its total is logged when the response ends. */
function middleware(req, res, next) {
  if (!req.path.startsWith("/api/")) return next();
  const run = newRun(`${req.method} ${req.path.replace(/\/(?=[^/]*\d)[^/]{8,}/g, "/:id")}`); // ids left out of the name
  res.on("close", () => finish(run));
  return runs.run(run, next);
}

module.exports = { record, withRun, middleware };
