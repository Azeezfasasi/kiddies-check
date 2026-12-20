/**
 * Creates the MongoDB indexes the app's models declare but the database doesn't have yet.
 *
 * In production the app no longer creates indexes as it starts (that sent ~280 commands from every
 * new server instance; see server/db/connect.ts), so run this after deploying a change that adds
 * an index to a schema. Indexes are matched by their keys: one whose keys already exist is left as
 * it is, even if its options differ. It never drops or changes an existing index; indexes in the
 * database that no model declares are only listed.
 *
 * Usage:
 *   node scripts/sync-indexes.mjs           dry run: lists missing indexes, changes nothing
 *   node scripts/sync-indexes.mjs --apply   creates them
 *
 * Reads MONGODB_URI from the environment, .env.local or .env.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import createJiti from "jiti";
import mongoose from "mongoose";
import dotenv from "dotenv";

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

// Load the TypeScript models (and the "@/..." paths they import) without a build
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const jiti = createJiti(fileURLToPath(import.meta.url), { alias: { "@": path.join(root, "src") }, interopDefault: true });
jiti(path.join(root, "src/app/server/models/index.ts"));

const describe = ([fields, options]) => JSON.stringify(fields) + (options && Object.keys(options).length ? ` ${JSON.stringify(options)}` : "");
// Text indexes are stored under internal keys, so any text index counts as the same one
const keyOf = (key) => (Object.values(key).includes("text") || key._fts ? "text" : JSON.stringify(key));

try {
  await mongoose.connect(uri, { autoIndex: false, autoCreate: false });
  const db = mongoose.connection.db;
  console.log(`${apply ? "APPLY" : "DRY RUN (nothing is changed; add --apply to create)"} on database "${db.databaseName}"\n`);
  const existing = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name));
  let missing = 0;
  let created = 0;
  let failed = 0;

  for (const name of mongoose.modelNames().sort()) {
    const Model = mongoose.model(name);
    const collection = Model.collection.collectionName;
    const declared = Model.schema.indexes();
    const inDb = existing.has(collection) ? await Model.collection.indexes() : [];
    const dbKeys = new Set(inDb.map((i) => keyOf(i.key)));
    const declaredKeys = new Set(declared.map(([fields]) => keyOf(fields)));
    const toCreate = declared.filter(([fields]) => !dbKeys.has(keyOf(fields)));
    const extra = inDb.filter((i) => i.name !== "_id_" && !declaredKeys.has(keyOf(i.key))).map((i) => i.name);
    if (extra.length) console.log(`  ${name} (${collection}): in the database but not declared (left alone): ${extra.join(", ")}`);
    if (!toCreate.length) continue;
    missing += toCreate.length;
    for (const spec of toCreate) console.log(`${apply ? "creating" : "missing "}  ${name} (${collection}) ${describe(spec)}`);
    if (!apply) continue;
    for (const [fields, options] of toCreate) {
      try {
        await Model.collection.createIndex(fields, options);
        created++;
      } catch (err) {
        failed++;
        console.error(`FAILED    ${name} ${describe([fields, options])}: ${err?.message || err}`);
      }
    }
  }

  console.log(
    `\n${missing} missing index(es) across ${mongoose.modelNames().length} models.` + (apply ? ` Created ${created}, failed ${failed}.` : "")
  );
  if (failed) process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
