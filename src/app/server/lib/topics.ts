import mongoose, { Types } from "mongoose";
import Topic from "@/app/server/models/Topic";
import Subject from "@/app/server/models/Subject";
import Assessment from "@/app/server/models/Assessment";
import Exam from "@/app/server/models/Exam";
import ExamQuestion from "@/app/server/models/ExamQuestion";
import QuestionBankItem from "@/app/server/models/QuestionBankItem";
import { cleanTopicName, splitTopicNames, topicKey } from "@/utils/topics";

/**
 * The shared topic list (one per school and subject), used by assessments and CBT questions.
 *  - Assessments link topics by id (Assessment.topics).
 *  - CBT questions keep topic names (ExamQuestion.topics, QuestionBankItem.topics). Saving a
 *    question adds its names to this list, and renaming or merging a topic updates those names.
 *  - A merged topic keeps its old name as an alias, so typing it again finds the topic it was merged into.
 */

export class TopicError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

type Id = string | Types.ObjectId;
const oid = (v: Id) => (typeof v === "string" ? new Types.ObjectId(v) : v);
export const isId = (v: unknown): v is string => (typeof v === "string" || v instanceof Types.ObjectId) && mongoose.isValidObjectId(v);
const escapeRx = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export type TopicView = {
  _id: string;
  name: string;
  subject: string;
  classes: string[];
  archived: boolean;
  mergedInto: string | null;
};

type TopicLean = {
  _id: Types.ObjectId;
  school: Types.ObjectId;
  subject: Types.ObjectId;
  name: string;
  key: string;
  classes?: Types.ObjectId[];
  archived?: boolean;
  aliasKeys?: string[];
  mergedInto?: Types.ObjectId | null;
};

export const viewOf = (t: TopicLean): TopicView => ({
  _id: String(t._id),
  name: t.name,
  subject: String(t.subject),
  classes: (t.classes || []).map(String),
  archived: !!t.archived,
  mergedInto: t.mergedInto ? String(t.mergedInto) : null,
});

/** The subject, if it belongs to this school. */
export async function subjectOfSchool(schoolId: Id, subjectId: unknown) {
  if (!isId(subjectId)) return null;
  return Subject.findOne({ _id: subjectId, school: schoolId }).select("_id name classes").lean<{ _id: Types.ObjectId; name: string; classes?: Types.ObjectId[] }>();
}

/** The topic with this name (or a name merged into it) in a subject, archived ones included. */
export async function topicByName(schoolId: Id, subjectId: Id, name: string) {
  const key = topicKey(name);
  if (!key) return null;
  const found = await Topic.find({ school: schoolId, subject: subjectId, $or: [{ key }, { aliasKeys: key }] })
    .limit(2)
    .lean<TopicLean[]>();
  // A direct name match wins over an alias
  return found.find((t) => t.key === key) || found[0] || null;
}

/** Follow merges to the topic in use (at most a few hops; merges never form a loop). */
async function liveTopic(t: TopicLean | null): Promise<TopicLean | null> {
  let cur = t;
  for (let i = 0; cur?.mergedInto && i < 5; i++) cur = await Topic.findById(cur.mergedInto).lean<TopicLean>();
  return cur;
}

/**
 * Finds a topic by name in a subject, or adds it. A name that only differs in capitals or
 * spaces finds the existing topic. An archived topic is returned with `archived: true` and is
 * not reopened (school leaders archive topics on purpose).
 */
export async function findOrCreateTopic(opts: {
  schoolId: Id;
  subjectId: Id;
  name: unknown;
  classIds?: Id[];
  userId?: Id | null;
  source?: "manual" | "cbt" | "migration";
}): Promise<{ topic: TopicLean; existed: boolean }> {
  const name = cleanTopicName(opts.name);
  if (!name) throw new TopicError("Type a topic name");
  const existing = await liveTopic(await topicByName(opts.schoolId, opts.subjectId, name));
  if (existing) return { topic: existing, existed: true };
  try {
    const created = await Topic.create({
      school: opts.schoolId,
      subject: opts.subjectId,
      name,
      key: topicKey(name),
      classes: (opts.classIds || []).map(oid),
      source: opts.source || "manual",
      createdBy: opts.userId || null,
    });
    return { topic: created.toObject() as TopicLean, existed: false };
  } catch (error) {
    // Two people added the same topic at the same moment: use the one that was saved
    if ((error as { code?: number })?.code === 11000) {
      const again = await liveTopic(await topicByName(opts.schoolId, opts.subjectId, name));
      if (again) return { topic: again, existed: true };
    }
    throw error;
  }
}

/** Adds topic names used on CBT questions to the shared list (existing and archived ones are left alone). */
export async function registerTopicNames(schoolId: Id, subjectId: Id | null | undefined, names: unknown, userId?: Id | null) {
  if (!subjectId) return 0;
  const list = splitTopicNames(names, 50);
  if (!list.length) return 0;
  const keys = list.map(topicKey);
  const known = await Topic.find({ school: schoolId, subject: subjectId, $or: [{ key: { $in: keys } }, { aliasKeys: { $in: keys } }] })
    .select("key aliasKeys")
    .lean<{ key: string; aliasKeys?: string[] }[]>();
  const have = new Set(known.flatMap((t) => [t.key, ...(t.aliasKeys || [])]));
  const missing = list.filter((n) => !have.has(topicKey(n)));
  if (!missing.length) return 0;
  const res = await Topic.bulkWrite(
    missing.map((name) => ({
      updateOne: {
        filter: { school: oid(schoolId), subject: oid(subjectId), key: topicKey(name) },
        update: { $setOnInsert: { name, classes: [], archived: false, aliasKeys: [], mergedInto: null, source: "cbt", createdBy: userId ? oid(userId) : null } },
        upsert: true,
      },
    })),
    { ordered: false }
  ).catch((error) => {
    if (error?.code === 11000 || error?.writeErrors) return null; // added by someone else meanwhile
    throw error;
  });
  return res?.upsertedCount ?? 0;
}

/** Topics for the picker or the leaders' list. */
export async function listTopics(opts: { schoolId: Id; subjectId?: Id | null; classId?: Id | null; q?: string; archived?: boolean; limit?: number }) {
  const filter: Record<string, unknown> = { school: opts.schoolId, archived: !!opts.archived };
  if (!opts.archived) filter.mergedInto = null;
  if (opts.subjectId) filter.subject = opts.subjectId;
  // Topics limited to some classes only show for those classes
  if (opts.classId) filter.$or = [{ classes: { $size: 0 } }, { classes: oid(opts.classId) }];
  const q = cleanTopicName(opts.q);
  if (q) filter.$and = [{ $or: [{ name: new RegExp(escapeRx(q), "i") }, { aliasKeys: new RegExp(escapeRx(q.toLowerCase())) }] }];
  const topics = await Topic.find(filter)
    .sort({ name: 1 })
    .limit(Math.min(Math.max(opts.limit || 50, 1), 500))
    .lean<TopicLean[]>();
  return topics.map(viewOf);
}

/** How many assessments and CBT questions use each topic (for the leaders' list). */
export async function topicUsage(schoolId: Id, topics: TopicView[]) {
  if (!topics.length) return new Map<string, { assessments: number; questions: number }>();
  const ids = topics.map((t) => oid(t._id));
  const [assess, bank] = await Promise.all([
    Assessment.aggregate<{ _id: Types.ObjectId; n: number }>([
      { $match: { school: oid(schoolId), topics: { $in: ids } } },
      { $unwind: "$topics" },
      { $match: { topics: { $in: ids } } },
      { $group: { _id: "$topics", n: { $sum: 1 } } },
    ]),
    QuestionBankItem.aggregate<{ _id: { subject: Types.ObjectId; key: string }; n: number }>([
      { $match: { school: oid(schoolId), subject: { $in: [...new Set(topics.map((t) => t.subject))].map(oid) } } },
      { $unwind: "$topics" },
      { $group: { _id: { subject: "$subject", key: { $toLower: { $trim: { input: "$topics" } } } }, n: { $sum: 1 } } },
    ]),
  ]);
  const a = new Map(assess.map((r) => [String(r._id), r.n]));
  const q = new Map(bank.map((r) => [`${r._id.subject}|${r._id.key}`, r.n]));
  const keys = new Map((await Topic.find({ _id: { $in: ids } }).select("key aliasKeys").lean<TopicLean[]>()).map((t) => [String(t._id), [t.key, ...(t.aliasKeys || [])]]));
  return new Map(
    topics.map((t) => [
      t._id,
      { assessments: a.get(t._id) || 0, questions: (keys.get(t._id) || []).reduce((n, k) => n + (q.get(`${t.subject}|${k}`) || 0), 0) },
    ])
  );
}

/**
 * Replaces topic names on CBT questions (exam copies and question bank) of a school's subject:
 * any name whose key is in `fromKeys` becomes `toName`, without leaving the same topic twice.
 */
async function renameQuestionTopics(schoolId: Id, subjectId: Id, fromKeys: string[], toName: string, session?: mongoose.ClientSession) {
  if (!fromKeys.length) return { bank: 0, exam: 0 };
  const match = { topics: { $in: fromKeys.map((k) => new RegExp(`^\\s*${escapeRx(k).replace(/ /g, "\\s+")}\\s*$`, "i")) } };
  const pipeline = [
    {
      $set: {
        topics: {
          $reduce: {
            input: {
              $map: {
                input: "$topics",
                as: "t",
                in: { $cond: [{ $in: [{ $toLower: { $trim: { input: "$$t" } } }, fromKeys] }, toName, "$$t"] },
              },
            },
            initialValue: [],
            in: {
              $cond: [
                { $in: [{ $toLower: "$$this" }, { $map: { input: "$$value", as: "v", in: { $toLower: "$$v" } } }] },
                "$$value",
                { $concatArrays: ["$$value", ["$$this"]] },
              ],
            },
          },
        },
      },
    },
  ];
  const examIds = await Exam.find({ school: schoolId, subject: subjectId }).distinct("_id").session(session || null);
  const [bank, exam] = await Promise.all([
    QuestionBankItem.collection.updateMany({ school: oid(schoolId), subject: oid(subjectId), ...match }, pipeline, { session }),
    examIds.length ? ExamQuestion.collection.updateMany({ exam: { $in: examIds }, ...match }, pipeline, { session }) : Promise.resolve({ modifiedCount: 0 }),
  ]);
  return { bank: bank.modifiedCount, exam: exam.modifiedCount };
}

async function topicOfSchool(schoolId: Id, topicId: unknown) {
  if (!isId(topicId)) throw new TopicError("Choose a topic");
  const topic = await Topic.findOne({ _id: topicId, school: schoolId }).lean<TopicLean>();
  if (!topic) throw new TopicError("That topic isn't at this school", 404);
  if (topic.mergedInto) throw new TopicError("That topic was merged into another one", 409);
  return topic;
}

/** Renames a topic, and the same name on CBT questions. A name another topic already uses is refused (merge them instead). */
export async function renameTopic(schoolId: Id, topicId: unknown, rawName: unknown, userId: Id) {
  const topic = await topicOfSchool(schoolId, topicId);
  const name = cleanTopicName(rawName);
  if (!name) throw new TopicError("Type the new name");
  const key = topicKey(name);
  if (name === topic.name) return { topic: viewOf(topic), questionsUpdated: 0 };
  const clash = await Topic.findOne({ school: schoolId, subject: topic.subject, _id: { $ne: topic._id }, $or: [{ key }, { aliasKeys: key }] })
    .select("name")
    .lean<{ name: string }>();
  if (clash) throw new TopicError(`"${clash.name}" already exists in this subject. Merge the two topics instead.`, 409);

  const updated = await Topic.findOneAndUpdate(
    { _id: topic._id },
    { $set: { name, key, updatedBy: oid(userId) }, $pull: { aliasKeys: key } },
    { new: true }
  ).lean<TopicLean>();
  const changed = await renameQuestionTopics(schoolId, topic.subject, [topic.key, ...(topic.aliasKeys || [])], name);
  return { topic: viewOf(updated!), questionsUpdated: changed.bank + changed.exam };
}

/** Archives (hides from the picker) or restores a topic. Linked records keep it. */
export async function setTopicArchived(schoolId: Id, topicId: unknown, archived: boolean, userId: Id) {
  const topic = await topicOfSchool(schoolId, topicId);
  const updated = await Topic.findOneAndUpdate({ _id: topic._id }, { $set: { archived, updatedBy: oid(userId) } }, { new: true }).lean<TopicLean>();
  return viewOf(updated!);
}

/** Limits a topic to some classes of the school (empty = every class). */
export async function setTopicClasses(schoolId: Id, topicId: unknown, classIds: string[], userId: Id) {
  const topic = await topicOfSchool(schoolId, topicId);
  const updated = await Topic.findOneAndUpdate({ _id: topic._id }, { $set: { classes: classIds.map(oid), updatedBy: oid(userId) } }, { new: true }).lean<TopicLean>();
  return viewOf(updated!);
}

/**
 * Merges `sourceId` into `targetId` (same school and subject), all or nothing:
 *  - assessments linked to the source are linked to the target instead (never twice);
 *  - CBT questions using the source's name use the target's name;
 *  - the target remembers the source's names, so typing them finds the target;
 *  - the source is archived and marked as merged. Nothing is deleted.
 */
export async function mergeTopics(schoolId: Id, sourceId: unknown, targetId: unknown, userId: Id) {
  const source = await topicOfSchool(schoolId, sourceId);
  const target = await topicOfSchool(schoolId, targetId);
  if (String(source._id) === String(target._id)) throw new TopicError("Choose two different topics");
  if (String(source.subject) !== String(target.subject)) throw new TopicError("Only topics of the same subject can be merged");

  const sourceKeys = [source.key, ...(source.aliasKeys || [])];
  const sourceClasses = (source.classes || []).map(String);
  const targetClasses = (target.classes || []).map(String);
  // A topic for every class stays one; otherwise it covers both topics' classes
  const classes = !sourceClasses.length || !targetClasses.length ? [] : [...new Set([...targetClasses, ...sourceClasses])];
  const result = { assessments: 0, questions: 0 };

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const assess = await Assessment.collection.updateMany(
        { school: oid(schoolId), topics: source._id },
        [{ $set: { topics: { $setUnion: [{ $setDifference: ["$topics", [source._id]] }, [target._id]] }, updatedAt: "$$NOW" } }],
        { session }
      );
      const q = await renameQuestionTopics(schoolId, target.subject, sourceKeys, target.name, session);
      // Free the source's name (the unique key) before the target takes it as an alias
      await Topic.collection.updateOne(
        { _id: source._id },
        { $set: { key: `merged:${source._id}`, aliasKeys: [], archived: true, mergedInto: target._id, updatedBy: oid(userId), updatedAt: new Date() } },
        { session }
      );
      await Topic.collection.updateOne(
        { _id: target._id },
        { $addToSet: { aliasKeys: { $each: sourceKeys.filter((k) => k !== target.key) } }, $set: { classes: classes.map(oid), updatedBy: oid(userId), updatedAt: new Date() } },
        { session }
      );
      // Anything earlier merged into the source now points at the target
      await Topic.collection.updateMany({ school: oid(schoolId), mergedInto: source._id }, { $set: { mergedInto: target._id } }, { session });
      result.assessments = assess.modifiedCount;
      result.questions = q.bank + q.exam;
    });
  } finally {
    await session.endSession();
  }
  const merged = await Topic.findById(target._id).lean<TopicLean>();
  return { topic: viewOf(merged!), ...result };
}

/**
 * Checks the topics chosen for an assessment: each must be a topic of this school and subject.
 * Archived (or merged) topics can't be newly chosen, but ones already on the record (`keep`) stay.
 * Returns the ids to store (merged topics replaced by the topic they were merged into), or an error.
 */
export async function topicsForAssessment(schoolId: Id, subjectId: Id, raw: unknown, keep: unknown[] = []): Promise<{ ids: Types.ObjectId[] } | { error: string }> {
  const list = Array.isArray(raw) ? raw : [];
  const wanted = [...new Set(list.filter(isId).map(String))];
  if (wanted.length !== list.length && list.some((v) => !isId(v))) return { error: "One of the topics isn't valid. Choose it again." };
  if (wanted.length > 8) return { error: "Choose at most 8 topics" };
  if (!wanted.length) return { ids: [] };
  const kept = new Set(keep.map(String));
  const found = await Topic.find({ _id: { $in: wanted }, school: schoolId }).lean<TopicLean[]>();
  const ids: Types.ObjectId[] = [];
  for (const id of wanted) {
    const t = found.find((x) => String(x._id) === id);
    if (!t || String(t.subject) !== String(subjectId)) return { error: "A chosen topic isn't in this subject. Choose the topics again." };
    if (t.mergedInto) {
      const live = await liveTopic(t);
      if (live && !ids.some((x) => String(x) === String(live._id))) ids.push(live._id);
      continue;
    }
    if (t.archived && !kept.has(id)) return { error: `"${t.name}" was archived by your school leader. Choose another topic.` };
    if (!ids.some((x) => String(x) === id)) ids.push(t._id);
  }
  return { ids };
}
