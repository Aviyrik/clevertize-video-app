// Deleting an account removes what it leaves outside its database rows: every stored video copy (R2), whether or not
// its key was recorded on a project, its approved script records, and feedback kept in the data folder. Deleting a
// project (one or in bulk) removes its stored copy the same way, recorded or not. Nothing of another account is touched.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "account-delete-"));
process.env.ANTHROPIC_API_KEY = "test";
process.env.MAGNIFIC_API_KEY = "test";
process.env.FESTIVAL_LIVE = "off";
process.env.R2_ACCOUNT_ID = "0123456789abcdef0123456789abcdef";
process.env.R2_ACCESS_KEY_ID = "AKIDTEST0000000000000000000000AA";
process.env.R2_SECRET_ACCESS_KEY = "secret-test-key-not-real";
process.env.R2_BUCKET = "test-videos";
const R2_HOST = `${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`;

// a small fake R2: ListObjectsV2 two keys a page (so paging is exercised), DELETE removes the object
const r2 = { objects: new Set(), deletes: [], lists: [], failList: false };
const realFetch = global.fetch;
global.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u.startsWith(`https://${R2_HOST}/`)) {
    const parsed = new URL(u);
    assert.match(String(opts.headers && opts.headers.authorization), /^AWS4-HMAC-SHA256 Credential=/, "every R2 request is signed");
    if (opts.method === "GET" && parsed.searchParams.get("list-type") === "2") {
      assert.equal(parsed.pathname, `/${process.env.R2_BUCKET}`);
      const prefix = parsed.searchParams.get("prefix");
      r2.lists.push(prefix);
      if (r2.failList) return new Response("<Error><Code>AccessDenied</Code></Error>", { status: 403 });
      const keys = [...r2.objects].filter((k) => k.startsWith(prefix)).sort();
      const start = Number(parsed.searchParams.get("continuation-token") || 0);
      const more = start + 2 < keys.length;
      const page = keys.slice(start, start + 2).map((k) => `<Contents><Key>${k}</Key></Contents>`).join("");
      return new Response(`<?xml version="1.0" encoding="UTF-8"?><ListBucketResult>${page}<IsTruncated>${more}</IsTruncated>${more ? `<NextContinuationToken>${start + 2}</NextContinuationToken>` : ""}</ListBucketResult>`, { status: 200 });
    }
    if (opts.method === "DELETE") {
      const key = decodeURIComponent(parsed.pathname.replace(`/${process.env.R2_BUCKET}/`, ""));
      r2.deletes.push(key);
      r2.objects.delete(key);
      return new Response(null, { status: 204 });
    }
  }
  return realFetch(url, opts);
};

const { app } = require("../server");
const db = require("../engine/db");
const store = require("../engine/store");
const storage = require("../engine/videoStorage");

let base, server;
test.before(async () => { await new Promise((r) => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); }); });
test.after(() => server.close());

const deleteAccount = async (token) => {
  const res = await realFetch(`${base}/api/auth/account`, { method: "DELETE", headers: { authorization: `Bearer ${token}` } });
  return { status: res.status, body: await res.json() };
};
const feedbackFile = () => JSON.parse(fs.readFileSync(path.join(process.env.DATA_DIR, "feedback.json"), "utf8"));

test("listVideoKeys pages through a folder, or every video with no user", async () => {
  r2.objects = new Set(["videos/usr_p/1.mp4", "videos/usr_p/2.mp4", "videos/usr_p/3.mp4", "videos/usr_px/9.mp4"]);
  assert.deepEqual(await storage.listVideoKeys("usr_p"), ["videos/usr_p/1.mp4", "videos/usr_p/2.mp4", "videos/usr_p/3.mp4"]);
  assert.equal((await storage.listVideoKeys()).length, 4);
  await assert.rejects(storage.listVideoKeys("../x"), /invalid user id/);
});

test("deleting an account removes all its stored videos, script records and feedback, and nothing of anyone else's", async () => {
  const alice = await db.createUser({ email: "alice-delete@example.com", password: "password123", name: "Alice" });
  const bob = await db.createUser({ email: "bob-delete@example.com", password: "password123", name: "Bob" });
  const aliceToken = await db.createSession(alice.id);

  // Alice: one copy recorded on its project, one copy never recorded (as on Postgres without the column), one left
  // from a project deleted long ago. Bob has a copy too.
  const p1 = await db.saveProject({ title: "Diwali film", businessName: "Kanti Sweets", videoUrl: "https://cdn.example.com/a.mp4" }, alice.id);
  const p2 = await db.saveProject({ title: "Holi film", businessName: "Kanti Sweets", videoUrl: "https://cdn.example.com/b.mp4" }, alice.id);
  await db.setProjectVideoStorage(p1.id, alice.id, { key: storage.videoKey(alice.id, p1.id), bytes: 10 });
  r2.objects = new Set([
    storage.videoKey(alice.id, p1.id),
    storage.videoKey(alice.id, p2.id),
    storage.videoKey(alice.id, "proj_deleted_before"),
    storage.videoKey(bob.id, "proj_bob"),
  ]);
  r2.deletes = []; r2.lists = [];

  store.save(alice.id, "Kanti Sweets", "Bengaluru", { angle_route: "A" }, "h");
  store.save(bob.id, "Kanti Sweets", "Bengaluru", { angle_route: "B" }, "h");
  await db.saveFeedback({ id: "fb_alice", userId: alice.id, userName: "Alice", userEmail: "alice-delete@example.com", category: "bug", message: "x" });
  await db.saveFeedback({ id: "fb_bob", userId: bob.id, userName: "Bob", userEmail: "bob-delete@example.com", category: "bug", message: "y" });

  const r = await deleteAccount(aliceToken);
  assert.equal(r.status, 200, JSON.stringify(r.body));

  assert.deepEqual([...r2.objects], [storage.videoKey(bob.id, "proj_bob")], "only Bob's copy is left");
  assert.deepEqual([...new Set(r2.lists)], [`videos/${alice.id}/`], "only Alice's folder is listed (two pages)");
  assert.equal(r2.lists.length, 2);
  assert.equal(r2.deletes.length, 3);
  assert.ok(r2.deletes.every((k) => k.startsWith(`videos/${alice.id}/`)));
  assert.equal(await db.findUserById(alice.id), null);
  assert.deepEqual(store.previousFor(alice.id, "Kanti Sweets", "Bengaluru"), []);
  assert.deepEqual(store.previousFor(bob.id, "Kanti Sweets", "Bengaluru").map((x) => x.angle_route), ["B"]);
  assert.deepEqual(feedbackFile().map((f) => f.id), ["fb_bob"]);
});

test("if the storage folder can't be listed, the recorded copies are still deleted", async () => {
  const carol = await db.createUser({ email: "carol-delete@example.com", password: "password123", name: "Carol" });
  const token = await db.createSession(carol.id);
  const p = await db.saveProject({ title: "Film", businessName: "Shop", videoUrl: "https://cdn.example.com/c.mp4" }, carol.id);
  await db.setProjectVideoStorage(p.id, carol.id, { key: storage.videoKey(carol.id, p.id), bytes: 10 });
  r2.objects.add(storage.videoKey(carol.id, p.id));
  r2.failList = true;
  try {
    const r = await deleteAccount(token);
    assert.equal(r.status, 200);
    assert.ok(!r2.objects.has(storage.videoKey(carol.id, p.id)));
    assert.ok(r2.deletes.includes(storage.videoKey(carol.id, p.id)));
  } finally {
    r2.failList = false;
  }
});

const until = async (check, ms = 3000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await check()) return true; await new Promise((r) => setTimeout(r, 25)); }
  return false;
};
const callAs = async (method, p, token, body) => {
  const res = await realFetch(base + p, { method, headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: res.status, body: await res.json().catch(() => ({})) };
};

test("deleting one project removes its stored copy even when the key was never recorded", async () => {
  const dan = await db.createUser({ email: "dan-delete@example.com", password: "password123", name: "Dan" });
  const token = await db.createSession(dan.id);
  const p = await db.saveProject({ title: "Film", businessName: "Shop", videoUrl: "https://cdn.example.com/d.mp4" }, dan.id);
  const key = storage.videoKey(dan.id, p.id);
  r2.objects.add(key);
  assert.equal((await callAs("DELETE", `/api/projects/${p.id}`, token)).status, 200);
  assert.ok(await until(() => !r2.objects.has(key)), "the unrecorded copy is gone");
});

test("bulk delete removes each deleted project's copy, recorded or not, and never another account's", async () => {
  const erin = await db.createUser({ email: "erin-delete@example.com", password: "password123", name: "Erin" });
  const frank = await db.createUser({ email: "frank-delete@example.com", password: "password123", name: "Frank" });
  const token = await db.createSession(erin.id);
  const recorded = await db.saveProject({ title: "One", businessName: "Shop", videoUrl: "https://cdn.example.com/e1.mp4" }, erin.id);
  const unrecorded = await db.saveProject({ title: "Two", businessName: "Shop", videoUrl: "https://cdn.example.com/e2.mp4" }, erin.id);
  const kept = await db.saveProject({ title: "Three", businessName: "Shop", videoUrl: "https://cdn.example.com/e3.mp4" }, erin.id);
  const theirs = await db.saveProject({ title: "Frank's", businessName: "Shop", videoUrl: "https://cdn.example.com/f.mp4" }, frank.id);
  await db.setProjectVideoStorage(recorded.id, erin.id, { key: storage.videoKey(erin.id, recorded.id), bytes: 10 });
  const keys = [recorded, unrecorded, kept].map((p) => storage.videoKey(erin.id, p.id));
  const frankKey = storage.videoKey(frank.id, theirs.id);
  for (const k of [...keys, frankKey]) r2.objects.add(k);
  r2.deletes = [];

  // Frank's project id in Erin's request is refused for Erin and nothing of Frank's is deleted
  const r = await callAs("POST", "/api/projects/bulk-delete", token, { projectIds: [recorded.id, unrecorded.id, theirs.id] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.notDeletedIds, [theirs.id]);
  assert.ok(await until(() => !r2.objects.has(keys[0]) && !r2.objects.has(keys[1])), "both deleted projects' copies are gone");
  assert.ok(r2.objects.has(keys[2]), "the project that wasn't deleted keeps its copy");
  assert.ok(r2.objects.has(frankKey), "another account's copy is never touched");
  assert.ok(r2.deletes.every((k) => k.startsWith(`videos/${erin.id}/`)));

  // deleting someone else's project one at a time: 404, nothing deleted
  r2.deletes = [];
  assert.equal((await callAs("DELETE", `/api/projects/${theirs.id}`, token)).status, 404);
  await new Promise((res) => setTimeout(res, 100));
  assert.deepEqual(r2.deletes, []);
  assert.ok(r2.objects.has(frankKey));
});
