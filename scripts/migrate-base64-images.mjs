/**
 * One-off: move images stored inside MongoDB documents as base64 "data:image/..." strings
 * to Cloudinary, and store the Cloudinary URL in their place.
 *
 * Older profile pictures were saved straight into User.avatar as base64 (some over 1 MB), and
 * blog comments copied them into Blog.comments[].userAvatar. The app now uploads pictures to
 * Cloudinary, so this cleans up what is already stored. It looks at every string in every
 * document (nested objects and arrays too), so any other field holding a base64 image is
 * caught as well.
 *
 * Safe to run more than once:
 *   - values that are already URLs are left alone, so a second run finds nothing to do;
 *   - each image is uploaded under a name made from its content, so the same picture
 *     (found twice, or again after an interrupted run) reuses one Cloudinary file;
 *   - each update only applies if the field still holds the same base64 value it read.
 *
 * Usage:
 *   node scripts/migrate-base64-images.mjs                      dry run: lists what it would change, writes nothing
 *   node scripts/migrate-base64-images.mjs --apply              uploads and updates
 *   node scripts/migrate-base64-images.mjs --collection users   only this collection (repeatable)
 *
 * Reads MONGODB_URI and CLOUDINARY_CLOUD_NAME / CLOUDINARY_API_KEY / CLOUDINARY_API_SECRET
 * from the environment, .env.local or .env.
 */
import { createHash } from "node:crypto";
import { MongoClient } from "mongodb";
import { v2 as cloudinary } from "cloudinary";
import dotenv from "dotenv";

dotenv.config({ path: ".env.local", quiet: true });
dotenv.config({ path: ".env", quiet: true });

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const onlyCollections = args.flatMap((a, i) => (a === "--collection" && args[i + 1] ? [args[i + 1]] : []));
const unknown = args.filter((a, i) => !["--apply", "--dry-run", "--collection"].includes(a) && args[i - 1] !== "--collection");
if (unknown.length) {
  console.error(`Unknown argument(s): ${unknown.join(" ")}`);
  process.exit(1);
}

const uri = process.env.MONGODB_URI;
if (!uri) {
  console.error("MONGODB_URI is not set (looked in the environment, .env.local and .env).");
  process.exit(1);
}
if (apply && !(process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET)) {
  console.error("--apply needs CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET.");
  process.exit(1);
}
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const isDataImage = (v) => typeof v === "string" && v.startsWith("data:image/");
const kb = (s) => `${Math.round(s.length / 1024)} KB`;

/** Every base64 image in a document, as [dot path, value] (array items as numeric path parts). */
function findDataImages(value, path = "", found = []) {
  if (isDataImage(value)) found.push([path, value]);
  else if (Array.isArray(value)) value.forEach((v, i) => findDataImages(v, path ? `${path}.${i}` : String(i), found));
  else if (value && typeof value === "object" && value.constructor === Object) {
    for (const [k, v] of Object.entries(value)) findDataImages(v, path ? `${path}.${k}` : k, found);
  }
  return found;
}

const uploaded = new Map(); // content hash -> URL, so one picture is uploaded once per run

async function upload(dataUrl, collection) {
  const hash = createHash("sha256").update(dataUrl).digest("hex").slice(0, 32);
  if (uploaded.has(hash)) return uploaded.get(hash);
  const result = await cloudinary.uploader.upload(dataUrl, {
    folder: `kiddies-check/migrated/${collection}`,
    public_id: hash,
    overwrite: false, // already there (an earlier run): reuse it
    resource_type: "image",
  });
  uploaded.set(hash, result.secure_url);
  return result.secure_url;
}

const client = new MongoClient(uri);
const totals = { documents: 0, images: 0, bytes: 0, updated: 0, failed: 0 };

try {
  await client.connect();
  const db = client.db();
  console.log(`${apply ? "APPLY" : "DRY RUN (nothing is written; add --apply to migrate)"} on database "${db.databaseName}"\n`);

  const collections = (await db.listCollections({}, { nameOnly: true }).toArray())
    .map((c) => c.name)
    .filter((n) => !n.startsWith("system."))
    .filter((n) => !onlyCollections.length || onlyCollections.includes(n))
    .sort();
  const missing = onlyCollections.filter((n) => !collections.includes(n));
  if (missing.length) console.warn(`No such collection(s): ${missing.join(", ")}\n`);

  for (const name of collections) {
    const coll = db.collection(name);
    let inCollection = 0;
    for await (const doc of coll.find({}).batchSize(50)) {
      const images = findDataImages(doc);
      if (!images.length) continue;
      totals.documents++;
      for (const [path, dataUrl] of images) {
        totals.images++;
        totals.bytes += dataUrl.length;
        inCollection++;
        const where = `${name} ${doc._id} ${path} (${kb(dataUrl)})`;
        if (!apply) {
          console.log(`would move  ${where}`);
          continue;
        }
        try {
          const url = await upload(dataUrl, name);
          const res = await coll.updateOne({ _id: doc._id, [path]: dataUrl }, { $set: { [path]: url } });
          if (res.modifiedCount) {
            totals.updated++;
            console.log(`moved       ${where} -> ${url}`);
          } else {
            console.log(`skipped     ${where}: changed since it was read (uploaded, not written)`);
          }
        } catch (err) {
          totals.failed++;
          console.error(`FAILED      ${where}: ${err?.message || err}`);
        }
      }
    }
    if (inCollection) console.log(`  ${name}: ${inCollection} image(s)\n`);
  }

  console.log(
    `\n${totals.images} base64 image(s) in ${totals.documents} document(s), ${Math.round(totals.bytes / 1024)} KB in all.` +
      (apply ? ` Updated ${totals.updated}, failed ${totals.failed}.` : "")
  );
  if (totals.failed) process.exitCode = 1;
} finally {
  await client.close();
}
