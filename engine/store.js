// Script records per business (Product Spine [PREVIOUS_SCRIPTS]). Local JSON file.
// NOTE: on hosts with ephemeral disks (Render, Railway free tiers) this file is wiped on redeploy.
//
// Every record belongs to the account that approved it, and is only ever read back for that account: a business
// name and town are typed by users and aren't unique, so two accounts that type the same ones must never see each
// other's scripts. Records saved before records had an owner can't be given one, so they are never read, and they
// are dropped from the file the next time it is written.
const fs = require("fs");
const path = require("path");

const FILE = path.join(process.env.DATA_DIR || path.join(__dirname, "..", "data"), "scripts.json");

const keyOf = (name, town) => `${String(name || "").trim().toLowerCase()}|${String(town || "").trim().toLowerCase()}`;
const ownerOf = (userId) => (userId === undefined || userId === null ? "" : String(userId).trim());

function readAll() {
  try {
    const all = JSON.parse(fs.readFileSync(FILE, "utf8"));
    return all && Array.isArray(all.scripts) ? all : { scripts: [] };
  } catch { return { scripts: [] }; }
}

/** Write the records back, keeping only those that have an owner. */
function writeOwned(scripts) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify({ scripts: scripts.filter((s) => s && ownerOf(s.userId)) }, null, 2));
}

/** The last `limit` script records this user approved for this business and town. Never another account's. */
function previousFor(userId, name, town, limit = 3) {
  const owner = ownerOf(userId);
  if (!owner) return [];
  const k = keyOf(name, town);
  return readAll().scripts.filter((s) => s && s.userId === owner && s.key === k).slice(-limit).map((s) => s.record);
}

/** Save an approved script record under the user who approved it. Returns false (and saves nothing) without one. */
function save(userId, name, town, record, header) {
  const owner = ownerOf(userId);
  if (!owner) {
    console.warn("[script records] not saved: no user id");
    return false;
  }
  const all = readAll();
  all.scripts.push({ userId: owner, key: keyOf(name, town), savedAt: new Date().toISOString(), header, record });
  writeOwned(all.scripts);
  return true;
}

/** Remove every script record this user saved (account deletion). Returns how many were removed. */
function deleteForUser(userId) {
  const owner = ownerOf(userId);
  if (!owner) return 0;
  const all = readAll();
  const kept = all.scripts.filter((s) => !(s && s.userId === owner));
  const removed = all.scripts.length - kept.length;
  if (removed) writeOwned(kept);
  return removed;
}

module.exports = { previousFor, save, deleteForUser };
