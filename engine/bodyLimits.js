// Reading what a request sends. Photos make some requests big, and a few big ones at once are enough to use up a small
// server's memory. So: a small request is read as before; a big one is read only for someone who is signed in, and only
// while there is room for it.
const express = require("express");

const SMALL = 300 * 1024;
const LARGEST = 25 * 1024 * 1024;
const ROOM = 60 * 1024 * 1024; // all big requests being read at the same moment
const BIG_PER_USER = 2;

const readSmall = express.json({ limit: SMALL });
const readBig = express.json({ limit: LARGEST });
let inUse = 0;
const perUser = new Map();

/** userOf(req) → the signed-in user, or null. */
function middleware(userOf) {
  return async (req, res, next) => {
    const length = Number(req.headers["content-length"]);
    if (!/json/i.test(req.headers["content-type"] || "") || (Number.isFinite(length) && length <= SMALL)) return readSmall(req, res, next);
    const refuse = (status, code, error) => {
      res.set("Connection", "close"); // the rest of the request isn't read
      return res.status(status).json({ code, error });
    };
    if (length > LARGEST) return refuse(413, "TOO_LARGE", "These files are too large. Please use smaller photos.");
    const user = await userOf(req);
    if (!user) return refuse(401, "LOGIN_NEEDED", "Session expired or invalid. Please log in again.");
    const size = Number.isFinite(length) ? length : LARGEST;
    const own = perUser.get(user.id) || 0;
    if (own >= BIG_PER_USER || inUse + size > ROOM) {
      res.set("Retry-After", "10");
      return refuse(503, "BUSY", "A lot of photos are being uploaded right now. Please try again in a few seconds.");
    }
    inUse += size;
    perUser.set(user.id, own + 1);
    let held = true;
    const release = () => {
      if (!held) return;
      held = false;
      inUse -= size;
      const left = (perUser.get(user.id) || 1) - 1;
      if (left > 0) perUser.set(user.id, left); else perUser.delete(user.id);
    };
    res.on("close", release); // also when the person closes the page halfway
    return readBig(req, res, (err) => { release(); next(err); });
  };
}

module.exports = { middleware, SMALL, LARGEST, ROOM, inUse: () => inUse };
