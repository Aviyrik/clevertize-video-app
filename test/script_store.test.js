// Script records (engine/store.js) belong to the account that approved them: a business name and town are typed by
// users and aren't unique, so one account must never read another's records.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "script-store-"));
const FILE = path.join(process.env.DATA_DIR, "scripts.json");
const store = require("../engine/store");
const read = () => JSON.parse(fs.readFileSync(FILE, "utf8")).scripts;

test("records saved before they had an owner are never read, and are dropped on the next write", () => {
  fs.writeFileSync(FILE, JSON.stringify({ scripts: [
    { key: "kanti sweets|bengaluru", savedAt: "2026-11-01T00:00:00.000Z", header: "old", record: { angle_route: "legacy" } },
  ] }));
  assert.deepEqual(store.previousFor("usr_a", "Kanti Sweets", "Bengaluru"), []);
  assert.deepEqual(store.previousFor(null, "Kanti Sweets", "Bengaluru"), []);
  assert.equal(store.save("usr_a", "Kanti Sweets", "Bengaluru", { angle_route: "A1" }, "h"), true);
  assert.deepEqual(read().map((s) => s.record.angle_route), ["A1"], "the record with no owner is gone");
});

test("two accounts with the same business name and town never see each other's scripts", () => {
  store.save("usr_b", " kanti sweets ", "BENGALURU", { angle_route: "B1" }, "h");
  store.save("usr_a", "Kanti Sweets", "Bengaluru", { angle_route: "A2" }, "h");
  assert.deepEqual(store.previousFor("usr_a", "Kanti Sweets", "Bengaluru").map((r) => r.angle_route), ["A1", "A2"]);
  assert.deepEqual(store.previousFor("usr_b", "Kanti Sweets", "Bengaluru").map((r) => r.angle_route), ["B1"]);
  assert.deepEqual(store.previousFor("usr_c", "Kanti Sweets", "Bengaluru"), []);
  assert.ok(read().every((s) => s.userId === "usr_a" || s.userId === "usr_b"));
});

test("the last three of the account's own records; nothing is saved without an account", () => {
  for (const n of [3, 4, 5]) store.save("usr_a", "Kanti Sweets", "Bengaluru", { angle_route: `A${n}` }, "h");
  assert.deepEqual(store.previousFor("usr_a", "Kanti Sweets", "Bengaluru").map((r) => r.angle_route), ["A3", "A4", "A5"]);
  const before = read().length;
  assert.equal(store.save("", "Kanti Sweets", "Bengaluru", { angle_route: "X" }, "h"), false);
  assert.equal(store.save(undefined, "Kanti Sweets", "Bengaluru", { angle_route: "X" }, "h"), false);
  assert.equal(read().length, before);
});

test("account deletion removes that account's records only", () => {
  assert.equal(store.deleteForUser("usr_a"), 5);
  assert.deepEqual(store.previousFor("usr_a", "Kanti Sweets", "Bengaluru"), []);
  assert.deepEqual(store.previousFor("usr_b", "Kanti Sweets", "Bengaluru").map((r) => r.angle_route), ["B1"]);
  assert.equal(store.deleteForUser("usr_a"), 0);
  assert.equal(store.deleteForUser(""), 0);
});
