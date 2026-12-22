// A failing database must cost one request, never the whole server (engine/asyncRoutes.js).
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "async-"));
process.env.DATABASE_URL = "";
process.env.ANTHROPIC_API_KEY = "test";
process.env.MAGNIFIC_API_KEY = "test";
process.env.FESTIVAL_LIVE = "off";
const { app } = require("../server");
const db = require("../engine/db");

test("when the database is down, links get an honest error and the server stays up", async () => {
  const down = async () => { throw new Error("(ENOTFOUND) tenant/user postgres.abc not found"); };
  const real = [db.checkPasswordResetToken, db.markEmailAsVerified];
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (p) => fetch(base + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: "abc" }) });
  try {
    db.checkPasswordResetToken = down;
    db.markEmailAsVerified = down;
    for (const p of ["/api/auth/reset-password/check", "/api/auth/verify-email"]) {
      const res = await post(p);
      const body = await res.json();
      assert.ok(res.status >= 500, `${p} ${res.status}`);
      assert.notEqual(body.code, "TOKEN_INVALID", "a good link must not be called invalid");
      assert.doesNotMatch(JSON.stringify(body), /ENOTFOUND|postgres/);
    }
    assert.equal((await fetch(`${base}/api/config`)).status, 200, "still running");
    [db.checkPasswordResetToken, db.markEmailAsVerified] = real;
    assert.equal((await (await post("/api/auth/reset-password/check")).json()).code, "TOKEN_INVALID");
    assert.equal((await (await post("/api/auth/verify-email")).json()).code, "TOKEN_INVALID");
  } finally { server.close(); }
});
