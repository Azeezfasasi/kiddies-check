import crypto from "crypto";
import mongoose from "mongoose";
import QuestionBankItem from "@/app/server/models/QuestionBankItem";
import QuestionBankMeta from "@/app/server/models/QuestionBankMeta";
import ExamQuestion from "@/app/server/models/ExamQuestion";
import ExamAttempt from "@/app/server/models/ExamAttempt";
import Exam from "@/app/server/models/Exam";
import SchoolMember from "@/app/server/models/SchoolMember";
import { registerTopicNames } from "@/app/server/lib/topics";

/**
 * School question banks for CBT.
 *  - Every saved exam question is added to its school's bank (once: identical questions share an entry).
 *  - Exams keep their own copies; a bank entry is linked to them through ExamQuestion.bankItem.
 *  - Everyone at the school can see and reuse the bank; the author and school leaders can edit or archive.
 */

export const DIFFICULTIES = ["easy", "medium", "hard"] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];
export const isDifficulty = (v: unknown): v is Difficulty => typeof v === "string" && (DIFFICULTIES as readonly string[]).includes(v);

export class QuestionBankError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

const squash = (s: unknown) => String(s ?? "").trim().replace(/\s+/g, " ");

/** Up to 8 short topics, trimmed, without duplicates (ignoring case). */
export function cleanTopics(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(",") : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of list) {
    const topic = squash(t).slice(0, 40);
    if (!topic || seen.has(topic.toLowerCase())) continue;
    seen.add(topic.toLowerCase());
    out.push(topic);
    if (out.length >= 8) break;
  }
  return out;
}

type QuestionLike = {
  text?: unknown;
  type?: unknown;
  options?: { text?: unknown; isCorrect?: unknown }[];
  imagePublicId?: unknown;
};

/**
 * Same wording, options, answer and diagram → same fingerprint (case and spacing ignored).
 * Theory questions are matched on wording and diagram; the marking guide can be improved
 * without making a new bank entry.
 */
export function fingerprintOf(q: QuestionLike) {
  const norm = (s: unknown) => squash(s).toLowerCase();
  const body = [
    norm(q.text),
    q.type === "true-false" ? "tf" : q.type === "theory" ? "th" : "sc",
    ...(q.options || []).map((o) => `${o.isCorrect ? "*" : ""}${norm(o.text)}`),
    q.imagePublicId ? String(q.imagePublicId) : "",
  ].join("␟");
  return crypto.createHash("sha1").update(body).digest("hex");
}

export function validateQuestion(q: QuestionLike & { marks?: unknown }) {
  if (!squash(q.text)) return "The question needs text";
  const marks = Number(q.marks ?? 1);
  if (!Number.isFinite(marks) || marks < 1 || marks > 100) return "Marks must be between 1 and 100";
  if (q.type === "theory") return null;
  if (!Array.isArray(q.options) || q.options.length < 2) return "The question needs at least two options";
  if (q.options.length > 8) return "A question can have up to 8 options";
  if (q.options.filter((o) => o.isCorrect).length !== 1) return "Mark exactly one option as the correct answer";
  if (q.options.some((o) => !squash(o.text))) return "Every option needs text";
  return null;
}

type BankUser = { _id: unknown; role?: string; schoolId?: unknown; managedSchools?: unknown[] };

/** The author and the school's leaders (and platform admins) can edit or archive a bank question. */
export async function canEditBankItem(user: BankUser, item: { createdBy?: unknown; school: unknown }) {
  if (user.role === "admin") return true;
  if (item.createdBy && String(item.createdBy) === String(user._id)) return true;
  if (user.role !== "school-leader") return false;
  const school = String(item.school);
  if (user.schoolId && String(user.schoolId) === school) return true;
  if ((user.managedSchools || []).some((s) => String(s) === school)) return true;
  return !!(await SchoolMember.exists({ user: user._id, school, status: "active", role: "school-leader" }));
}

type ExamLike = { _id: unknown; school: unknown; subject?: unknown; class?: unknown; term?: string; academicYear?: string; createdBy?: unknown };
type SavedQuestion = {
  _id: unknown;
  text: string;
  type: string;
  options: { text: string; isCorrect: boolean }[];
  marks: number;
  markingGuide?: string;
  imageUrl?: string | null;
  imagePublicId?: string | null;
  difficulty?: string | null;
  topics?: string[];
  bankItem?: unknown;
  createdAt?: Date;
};

/**
 * Adds an exam's saved questions to the school's bank and links each question to its entry.
 * `updateBank` lists bank entries the editor asked to overwrite with their edited exam copy
 * (only applied when the user may edit that entry; otherwise the edit becomes a new entry).
 */
export async function syncExamToBank(exam: ExamLike, questions: SavedQuestion[], user: BankUser | null, updateBank: Set<string> = new Set()) {
  let added = 0;
  for (const q of questions) {
    const fingerprint = fingerprintOf(q);
    const topics = cleanTopics(q.topics);
    const difficulty = isDifficulty(q.difficulty) ? q.difficulty : null;
    const now = new Date();
    let itemId: unknown = null;

    // Overwrite the linked bank entry with this edited copy, when asked and allowed
    if (q.bankItem && updateBank.has(String(q.bankItem)) && user) {
      const linked = await QuestionBankItem.findOne({ _id: q.bankItem, school: exam.school });
      const clash = linked && (await QuestionBankItem.exists({ school: exam.school, fingerprint, _id: { $ne: linked._id } }));
      if (linked && !clash && (await canEditBankItem(user, linked))) {
        linked.set({
          text: q.text,
          type: q.type,
          options: q.type === "theory" ? [] : q.options.map((o) => ({ text: o.text, isCorrect: !!o.isCorrect })),
          markingGuide: q.type === "theory" ? q.markingGuide || "" : "",
          marks: q.marks,
          imageUrl: q.imageUrl ?? null,
          imagePublicId: q.imagePublicId ?? null,
          difficulty: difficulty ?? linked.difficulty ?? null,
          topics: topics.length ? topics : linked.topics,
          fingerprint,
          updatedBy: user._id,
        });
        await linked.save();
        await QuestionBankItem.updateOne({ _id: linked._id }, { $addToSet: { usedIn: exam._id } }, { timestamps: false });
        itemId = linked._id;
      }
    }

    if (!itemId) {
      const createdAt = q.createdAt ? new Date(q.createdAt) : now;
      const res = await QuestionBankItem.findOneAndUpdate(
        { school: exam.school, fingerprint },
        {
          $setOnInsert: {
            school: exam.school,
            fingerprint,
            subject: exam.subject ?? null,
            class: exam.class ?? null,
            term: exam.term || "",
            academicYear: exam.academicYear || "",
            text: q.text,
            type: q.type === "true-false" ? "true-false" : q.type === "theory" ? "theory" : "single-choice",
            options: q.type === "theory" ? [] : q.options.map((o) => ({ text: o.text, isCorrect: !!o.isCorrect })),
            markingGuide: q.type === "theory" ? q.markingGuide || "" : "",
            marks: q.marks || 1,
            imageUrl: q.imageUrl ?? null,
            imagePublicId: q.imagePublicId ?? null,
            createdBy: exam.createdBy ?? user?._id ?? null,
            sourceExam: exam._id,
            archived: false,
            createdAt,
            updatedAt: createdAt,
          },
          $addToSet: { usedIn: exam._id, ...(topics.length ? { topics: { $each: topics } } : {}) },
        },
        { upsert: true, new: true, includeResultMetadata: true, timestamps: false }
      );
      const doc = res.value as { _id: unknown; difficulty?: string | null } | null;
      if (res.lastErrorObject?.updatedExisting === false) added += 1;
      itemId = doc?._id;
      // Fill in a difficulty the bank entry doesn't have yet
      if (doc && difficulty && !doc.difficulty) await QuestionBankItem.updateOne({ _id: doc._id }, { $set: { difficulty } }, { timestamps: false });
    }

    if (itemId && String(q.bankItem || "") !== String(itemId)) {
      await ExamQuestion.updateOne({ _id: q._id }, { $set: { bankItem: itemId } }, { timestamps: false });
    }
  }
  // The questions' topics join the school's shared topic list for this subject
  await registerTopicNames(exam.school as never, exam.subject as never, questions.flatMap((q) => q.topics || []), (user?._id as never) ?? null).catch((e) =>
    console.error("[Topic list sync error]", e)
  );
  return { added };
}

/** Bank entries the exam form asked to overwrite with their edited copies ({ bankItemId, updateBank: true }). */
export const bankUpdatesFrom = (questions: { bankItemId?: unknown; updateBank?: unknown }[] = []) =>
  new Set(questions.filter((q) => q.updateBank === true && mongoose.isValidObjectId(q.bankItemId)).map((q) => String(q.bankItemId)));

/** Loads every existing exam question of a school into its bank, once. */
export async function ensureBankBackfilled(schoolId: string) {
  if (await QuestionBankMeta.exists({ school: schoolId, backfilledAt: { $ne: null } })) return { loaded: 0, already: true };
  const exams = await Exam.find({ school: schoolId }).sort({ createdAt: 1 }).lean<ExamLike[]>();
  let loaded = 0;
  for (const exam of exams) {
    const questions = await ExamQuestion.find({ exam: exam._id }).sort({ order: 1 }).lean<SavedQuestion[]>();
    loaded += (await syncExamToBank(exam, questions, null)).added;
  }
  await QuestionBankMeta.findOneAndUpdate({ school: schoolId }, { $set: { backfilledAt: new Date(), loaded } }, { upsert: true });
  return { loaded, already: false };
}

/**
 * How students did on each bank question across every exam that used it:
 * { [bankItemId]: { answered, correct, rate } }.
 */
export async function bankStats(itemIds: unknown[]) {
  const out: Record<string, { answered: number; correct: number; rate: number | null }> = {};
  if (!itemIds.length) return out;
  // Theory answers have no right option, so they aren't part of the "answered correctly" rate
  const copies = await ExamQuestion.find({ bankItem: { $in: itemIds }, type: { $ne: "theory" } }).select("bankItem options").lean<{ _id: unknown; bankItem: unknown; options: { _id: unknown; isCorrect: boolean }[] }[]>();
  if (!copies.length) return out;
  const itemOf = new Map(copies.map((c) => [String(c._id), String(c.bankItem)]));
  const correctOf = new Map(copies.map((c) => [String(c._id), String(c.options.find((o) => o.isCorrect)?._id ?? "")]));
  const ids = copies.map((c) => new mongoose.Types.ObjectId(String(c._id)));
  const rows = await ExamAttempt.aggregate<{ _id: { q: unknown; o: unknown }; n: number }>([
    { $match: { status: { $in: ["submitted", "graded"] }, "answers.question": { $in: ids } } },
    { $unwind: "$answers" },
    { $match: { "answers.question": { $in: ids } } },
    { $group: { _id: { q: "$answers.question", o: "$answers.selectedOptionId" }, n: { $sum: 1 } } },
  ]);
  for (const r of rows) {
    const item = itemOf.get(String(r._id.q));
    if (!item) continue;
    const s = (out[item] ||= { answered: 0, correct: 0, rate: null });
    s.answered += r.n;
    if (r._id.o && String(r._id.o) === correctOf.get(String(r._id.q))) s.correct += r.n;
  }
  for (const s of Object.values(out)) s.rate = s.answered ? Math.round((s.correct / s.answered) * 100) : null;
  return out;
}
