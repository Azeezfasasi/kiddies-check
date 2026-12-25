/**
 * One-off: works out the WhatsApp (international) number for every parent account from the
 * phone number they already gave (User.phone), using the same rules as the app
 * (src/utils/phone.ts): 08012345678 becomes +2348012345678; anything that would need a guess is
 * flagged as invalid, with the reason, instead.
 *
 * Safe to run more than once, and it never deletes anything:
 *   - User.phone (what the parent typed) is never changed; the result goes in whatsapp.phone,
 *     whatsapp.phoneOriginal, whatsapp.phoneStatus and whatsapp.phoneIssue;
 *   - accounts already up to date are skipped, so a second run changes nothing;
 *   - consent is never touched or assumed: having a number on file doesn't turn alerts on.
 * It prints counts only, never numbers or names.
 *
 * Usage:
 *   node scripts/whatsapp-phones.mjs            dry run: counts what it would change, writes nothing
 *   node scripts/whatsapp-phones.mjs --apply    writes the changes
 *
 * Reads MONGODB_URI from the environment, .env.local or .env.
 */
import { MongoClient } from "mongodb";
import dotenv from "dotenv";
import { normalizePhone } from "../src/utils/phone.ts";

dotenv.config({ path: ".env.local", quiet: true });
dotenv.config({ path: ".env", quiet: true });

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const unknown = args.filter((a) => !["--apply", "--dry-run"].includes(a));
if (unknown.length) {
  console.error(`Unknown argument(s): ${unknown.join(" ")}`);
  process.exit(1);
}
const uri = process.env.MONGODB_URI;
if (!uri) {
  console.error("MONGODB_URI is not set (looked in the environment, .env.local and .env).");
  process.exit(1);
}

const client = new MongoClient(uri);
try {
  await client.connect();
  const db = client.db();
  console.log(`${apply ? "APPLY" : "DRY RUN (nothing is changed; add --apply to write)"} on database "${db.databaseName}"\n`);

  const users = db.collection("users");
  const counts = { parents: 0, valid: 0, invalid: 0, missing: 0, alreadyUpToDate: 0, toUpdate: 0, updated: 0 };
  const issues = new Map();
  const numbers = new Map();
  let batch = [];
  const flush = async () => {
    if (!batch.length) return;
    if (apply) counts.updated += (await users.bulkWrite(batch, { ordered: false })).modifiedCount;
    batch = [];
  };

  const cursor = users.find({ role: "parent", accountStatus: { $ne: "deleted" } }).project({ phone: 1, whatsapp: 1 });
  for await (const u of cursor) {
    counts.parents += 1;
    const check = normalizePhone(u.phone);
    counts[check.status] += 1;
    if (check.status === "invalid") issues.set(check.issue, (issues.get(check.issue) || 0) + 1);
    if (check.e164) numbers.set(check.e164, (numbers.get(check.e164) || 0) + 1);

    const wa = u.whatsapp || {};
    const same = (wa.phone || null) === check.e164 && (wa.phoneOriginal || "") === check.original && wa.phoneStatus === check.status && (wa.phoneIssue || "") === check.issue;
    if (same) {
      counts.alreadyUpToDate += 1;
      continue;
    }
    counts.toUpdate += 1;
    batch.push({
      updateOne: {
        filter: { _id: u._id },
        update: {
          $set: {
            "whatsapp.phone": check.e164,
            "whatsapp.phoneOriginal": check.original,
            "whatsapp.phoneStatus": check.status,
            "whatsapp.phoneIssue": check.issue,
            "whatsapp.phoneCheckedAt": new Date(),
          },
        },
      },
    });
    if (batch.length >= 500) await flush();
  }
  await flush();

  const shared = [...numbers.values()].filter((n) => n > 1);
  console.log(`Parent accounts:          ${counts.parents}`);
  console.log(`  Valid for WhatsApp:     ${counts.valid}`);
  console.log(`  Invalid (flagged):      ${counts.invalid}`);
  for (const [issue, n] of [...issues.entries()].sort((a, b) => b[1] - a[1])) console.log(`    ${n}  ${issue}`);
  console.log(`  No phone number:        ${counts.missing}`);
  console.log(`  Numbers used by 2+ parent accounts: ${shared.length} (${shared.reduce((a, b) => a + b, 0)} accounts)`);
  console.log(`\nAlready up to date:       ${counts.alreadyUpToDate}`);
  console.log(`${apply ? "Updated" : "Would update"}:${apply ? "                  " : "             "}${apply ? counts.updated : counts.toUpdate}`);
  console.log("\nConsent was not changed for anyone.");
} finally {
  await client.close();
}
