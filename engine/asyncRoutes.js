// Express 4 ignores the promise an async route returns. When one fails (the database is down, say), Node sees an
// unhandled rejection and stops the whole server. This passes the failure to the error handler instead, so the one
// request gets a normal error and everyone else carries on. Load it before the app is made.
const Layer = require("express/lib/router/layer");

const original = Layer.prototype.handle_request;
Layer.prototype.handle_request = function handleRequest(req, res, next) {
  const fn = this.handle;
  if (fn.length > 3) return original.call(this, req, res, next); // an error handler: not for this request
  try {
    const result = fn(req, res, next);
    if (result && typeof result.catch === "function") result.catch((err) => next(err || new Error("The request failed.")));
  } catch (err) {
    next(err);
  }
};
