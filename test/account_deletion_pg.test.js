// On Postgres, feedback is saved to feedback.json in the data folder until the feedback_submissions table exists.
// Those submissions aren't in the database, so the ON DELETE CASCADE never reaches them: deleteUser removes them too.
// Postgres is faked here (every query succeeds); nothing connects to a database.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const Module = require("module");

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "account-delete-pg-"));
process.env.DATABASE_URL = "postgres://fake.invalid/clevercut";

const queries = [];
class FakePool {
  on() {}
  async connect() { return { query: async (sql) => { queries.push(String(sql)); return { rows: [], rowCount: 0 }; }, release() {} }; }
  async query(sql, params) {
    queries.push(String(sql));
    if (/^DELETE FROM users WHERE id = \$1/.test(String(sql))) return { rows: [], rowCount: params[0] === "usr_a" ? 1 : 0 };
    return { rows: [], rowCount: 0 };
  }
}
const pgPath = require.resolve("pg");
const fake = new Module(pgPath, null);
fake.filename = pgPath;
fake.loaded = true;
fake.exports = { Pool: FakePool };
require.cache[pgPath] = fake;

const db = require("../engine/db");
const FILE = path.join(process.env.DATA_DIR, "feedback.json");

test("deleteUser on Postgres also removes the account's feedback from the fallback file", async () => {
  fs.writeFileSync(FILE, JSON.stringify([
    { id: "fb1", userId: "usr_a", userEmail: "a@example.com", message: "x" },
    { id: "fb2", userId: "usr_b", userEmail: "b@example.com", message: "y" },
    { id: "fb3", userId: "usr_a", userEmail: "a@example.com", message: "z" },
  ]));
  assert.equal(await db.deleteUser("usr_a"), true);
  assert.ok(queries.some((q) => /^DELETE FROM users WHERE id = \$1/.test(q)), "the database rows go through Postgres");
  assert.deepEqual(JSON.parse(fs.readFileSync(FILE, "utf8")).map((f) => f.id), ["fb2"]);
});
