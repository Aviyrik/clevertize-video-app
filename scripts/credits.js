// Credits from the command line, for the team. The admin page (/admin) does the same without a command line.
// Uses the same .env / environment as the server.
//   npm run credits -- setup                              create the tables (Postgres)
//   npm run credits -- balance someone@brand.com          balance and latest entries
//   npm run credits -- give someone@brand.com 5 "reason"  add credits (a minus number takes them away)
//   npm run credits -- code new 3 50 --expires 2027-01-31 --note "Soft launch"
//        a promo code: 3 credits each, for up to 50 people, until the end of that day (India time)
//        --code DIWALI-SHOPS picks the wording; without it a hard-to-guess code is made
//   npm run credits -- code batch 100 1 --expires 2027-01-31 --note "Soft launch"
//        100 different codes, 1 credit each, every code for one use. One person may add as many of them as they get.
//   npm run credits -- code list                          every code and how often it was used
//   npm run credits -- code stop CLEVER-7KQ2MX            nobody can use it from now on
require("dotenv").config();
const crypto = require("crypto");
const db = require("../engine/db");
const { normalizeCode, createCodes } = require("../engine/credits");

const option = (args, name) => { const i = args.indexOf(`--${name}`); return i < 0 ? "" : args[i + 1] || ""; };

async function codes([action, ...args]) {
  if (action === "list") {
    const all = await db.listPromoCodes();
    if (!all.length) console.log("No codes yet.");
    for (const c of all) console.log(`${c.code}  ${c.credits} credits  used ${c.used} of ${c.maxUses}  ${!c.active ? "stopped" : c.expiresAt ? `until ${c.expiresAt}` : "no end date"}  ${c.note}`);
    return;
  }
  if (action === "stop") {
    const code = normalizeCode(args[0]);
    if (!(await db.setPromoCodeActive(code, false))) throw new Error(`No code ${code}`);
    return console.log(`${code} is stopped. Credits already given stay.`);
  }
  if (action !== "new" && action !== "batch") throw new Error("Use: code new <credits> <people> | code batch <codes> <credits> | code list | code stop <code>");
  const [howMany, credits, maxUses] = action === "batch" ? [args[0], args[1], 1] : [1, args[0], args[1]];
  const expires = option(args, "expires");
  const made = await createCodes({ howMany, credits, maxUses, expires, note: option(args, "note"), wanted: action === "new" ? option(args, "code") : "" });
  console.log(`${credits} credits per use, ${maxUses} ${Number(maxUses) === 1 ? "use" : "uses"} per code${expires ? `, until the end of ${expires}` : ""}. At most ${howMany * credits * maxUses} credits in total.\nKeep this private: anyone with a code can use it.\n`);
  console.log(made.join("\n"));
}

async function main([command, email, amount, ...note]) {
  if (command === "code") return codes([email, amount, ...note]);
  if (command === "setup") {
    return console.log((await db.createCreditsTable()) ? "The credits tables are ready." : "No DATABASE_URL: the file store needs no setup.");
  }
  if (!["balance", "give"].includes(command) || !email) throw new Error('Use: setup | balance <email> | give <email> <credits> "reason"');
  const user = await db.findUserByEmail(email);
  if (!user) throw new Error(`No user with the email ${email}`);
  if (command === "give") {
    const n = Number(amount);
    if (!Number.isInteger(n) || n === 0 || Math.abs(n) > 10000) throw new Error("Credits must be a whole number, up to 10000.");
    if (n < 0 && (await db.getCreditBalance(user.id)) + n < 0) throw new Error("That would take the balance below zero.");
    await db.addCredits({ userId: user.id, kind: "grant", amount: n, ref: crypto.randomUUID(), note: note.join(" ") || "Added by the team" });
  }
  console.log(`${user.email}: ${await db.getCreditBalance(user.id)} credits`);
  for (const h of await db.getCreditHistory(user.id, 10)) console.log(`  ${h.createdAt}  ${String(h.amount > 0 ? `+${h.amount}` : h.amount).padStart(5)}  ${h.kind}  ${h.note}`);
}
main(process.argv.slice(2)).then(() => process.exit(0), (e) => { console.error(e.message); process.exit(1); });
