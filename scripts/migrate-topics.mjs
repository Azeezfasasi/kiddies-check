/**
 * One-off: build the shared topic list (the "topics" collection) from the topic names already
 * on CBT questions: question bank entries (QuestionBankItem.topics) and exam questions
 * (ExamQuestion.topics, through their exam's school and subject).
 *
 * Each school + subject gets one topic per name, ignoring capital letters and extra spaces
 * ("Fractions" and "fractions " are one topic). The most used spelling becomes the name.
 *
 * Safe to run more than once, and it never deletes or changes existing data:
 *   - it only inserts topics that don't exist yet (matched by name or by a name merged into
 *     another topic), so a second run adds nothing;
 *   - questions and assessments are only read. Old assessments get no topics; nothing is guessed.
 *   - question topics without a subject (a bank entry with no subject) are counted and skipped.
 *
 * Run `node scripts/sync-indexes.mjs --apply` first, so the unique topic index exists.
 *
 * Usage:
 *   node scripts/migrate-topics.mjs            dry run: lists what it would add, writes nothing
 *   node scripts/migrate-topics.mjs --apply    adds the topics
 *
 * Reads MONGODB_URI from the environment, .env.local or .env.
 */
import { MongoClient } from "mongodb";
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

// Same rules as src/utils/topics.ts
const cleanName = (s) => String(s ?? "").trim().replace(/\s+/g, " ").slice(0, 40).trim();
const keyOf = (s) => cleanName(s).toLowerCase();

const client = new MongoClient(uri);
try {
  await client.connect();
  const db = client.db();
  console.log(`${apply ? "APPLY" : "DRY RUN (nothing is changed; add --apply to write)"} on database "${db.databaseName}"\n`);

  if (apply) {
    const indexes = await db.collection("topics").indexes().catch(() => []);
    const hasUnique = indexes.some((i) => i.unique && JSON.stringify(i.key) === JSON.stringify({ school: 1, subject: 1, key: 1 }));
    if (!hasUnique) {
      console.error('The unique topic index is missing. Run "node scripts/sync-indexes.mjs --apply" first, then run this again.');
      process.exit(1);
    }
  }

  // [school, subject, raw name] from both sources
  const bank = await db
    .collection("questionbankitems")
    .aggregate([{ $match: { "topics.0": { $exists: true } } }, { $unwind: "$topics" }, { $project: { _id: 0, school: 1, subject: 1, name: "$topics" } }])
    .toArray();
  const exam = await db
    .collection("examquestions")
    .aggregate([
      { $match: { "topics.0": { $exists: true } } },
      { $unwind: "$topics" },
      { $lookup: { from: "exams", localField: "exam", foreignField: "_id", as: "e", pipeline: [{ $project: { school: 1, subject: 1 } }] } },
      { $unwind: "$e" },
      { $project: { _id: 0, school: "$e.school", subject: "$e.subject", name: "$topics" } },
    ])
    .toArray();

  let noSubject = 0;
  // "school|subject|key" -> { school, subject, key, spellings: Map(name -> count) }
  const wanted = new Map();
  for (const r of [...bank, ...exam]) {
    const name = cleanName(r.name);
    if (!name) continue;
    if (!r.school || !r.subject) {
      noSubject++;
      continue;
    }
    const id = `${r.school}|${r.subject}|${name.toLowerCase()}`;
    const entry = wanted.get(id) || { school: r.school, subject: r.subject, key: name.toLowerCase(), spellings: new Map() };
    entry.spellings.set(name, (entry.spellings.get(name) || 0) + 1);
    wanted.set(id, entry);
  }

  // Topics already there, by name or by a merged-in name
  const existing = await db.collection("topics").find({}, { projection: { school: 1, subject: 1, key: 1, aliasKeys: 1 } }).toArray();
  const have = new Set(existing.flatMap((t) => [t.key, ...(t.aliasKeys || [])].map((k) => `${t.school}|${t.subject}|${k}`)));

  const toAdd = [...wanted.entries()].filter(([id]) => !have.has(id)).map(([, e]) => e);
  const subjectIds = [...new Map(toAdd.map((e) => [String(e.subject), e.subject])).values()];
  const subjects = new Map((await db.collection("subjects").find({ _id: { $in: subjectIds } }, { projection: { name: 1 } }).toArray()).map((s) => [String(s._id), s.name]));

  console.log(`Topic names on questions: ${bank.length} on question bank entries, ${exam.length} on exam questions`);
  console.log(`Distinct topics (school + subject + name): ${wanted.size}`);
  console.log(`Already in the topic list: ${wanted.size - toAdd.length}`);
  console.log(`To add: ${toAdd.length}`);
  if (noSubject) console.log(`Skipped (question has no subject): ${noSubject}`);
  for (const e of toAdd.slice(0, 40)) {
    const name = [...e.spellings.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
    console.log(`  + ${subjects.get(String(e.subject)) || e.subject}: ${name}`);
  }
  if (toAdd.length > 40) console.log(`  ...and ${toAdd.length - 40} more`);

  if (apply && toAdd.length) {
    const now = new Date();
    const res = await db.collection("topics").bulkWrite(
      toAdd.map((e) => {
        const name = [...e.spellings.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
        return {
          updateOne: {
            filter: { school: e.school, subject: e.subject, key: e.key },
            update: {
              $setOnInsert: { school: e.school, subject: e.subject, key: e.key, name, classes: [], archived: false, aliasKeys: [], mergedInto: null, source: "migration", createdBy: null, updatedBy: null, createdAt: now, updatedAt: now },
            },
            upsert: true,
          },
        };
      }),
      { ordered: false }
    );
    console.log(`\nAdded ${res.upsertedCount} topic(s).`);
  } else if (!apply) {
    console.log("\nNothing was written.");
  }
} catch (error) {
  console.error("Topic migration failed:", error?.message || error);
  process.exitCode = 1;
} finally {
  await client.close();
}
