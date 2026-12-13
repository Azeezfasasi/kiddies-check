import mongoose from "mongoose";
import Subject from "@/app/server/models/Subject";
import Class from "@/app/server/models/Class";
import User from "@/app/server/models/User";
import { questionImageFields } from "@/app/server/lib/examImages";
import { bankStats, canEditBankItem, cleanTopics, fingerprintOf, isDifficulty, QuestionBankError, validateQuestion } from "@/app/server/lib/questionBank";

const isId = (v: unknown): v is string => typeof v === "string" && mongoose.isValidObjectId(v);

export type ItemDoc = Record<string, unknown> & { _id: unknown; school: unknown; createdBy?: unknown; usedIn?: unknown[] };

/** The shape the dashboard uses, with names and stats filled in. */
export async function presentItems(items: ItemDoc[], user: Parameters<typeof canEditBankItem>[0]) {
  const ids = (key: string) => [...new Set(items.map((i) => i[key] && String(i[key])).filter(Boolean))] as string[];
  const [subjects, classes, people, stats] = await Promise.all([
    Subject.find({ _id: { $in: ids("subject") } }).select("name").lean<{ _id: unknown; name: string }[]>(),
    Class.find({ _id: { $in: ids("class") } }).select("name section").lean<{ _id: unknown; name: string; section?: string }[]>(),
    User.find({ _id: { $in: ids("createdBy") } }).select("firstName lastName").lean<{ _id: unknown; firstName?: string; lastName?: string }[]>(),
    bankStats(items.map((i) => i._id)),
  ]);
  const subjectName = new Map(subjects.map((s) => [String(s._id), s.name]));
  const className = new Map(classes.map((c) => [String(c._id), `${c.name}${c.section ? ` ${c.section}` : ""}`]));
  const personName = new Map(people.map((p) => [String(p._id), `${p.firstName || ""} ${p.lastName || ""}`.trim() || "A teacher"]));
  return Promise.all(
    items.map(async (i) => ({
      _id: String(i._id),
      text: i.text,
      imageUrl: i.imageUrl || null,
      imagePublicId: i.imagePublicId || null,
      type: i.type,
      options: i.options,
      markingGuide: i.type === "theory" ? i.markingGuide || "" : "",
      marks: i.marks,
      difficulty: i.difficulty || null,
      topics: i.topics || [],
      subject: i.subject ? { _id: String(i.subject), name: subjectName.get(String(i.subject)) || "Subject" } : null,
      class: i.class ? { _id: String(i.class), name: className.get(String(i.class)) || "Class" } : null,
      term: i.term || "",
      academicYear: i.academicYear || "",
      createdAt: i.createdAt,
      updatedAt: i.updatedAt,
      createdBy: i.createdBy ? { _id: String(i.createdBy), name: personName.get(String(i.createdBy)) || "A teacher" } : null,
      usedInCount: (i.usedIn || []).length,
      archived: !!i.archived,
      stats: stats[String(i._id)] || { answered: 0, correct: 0, rate: null },
      canEdit: await canEditBankItem(user, i),
    }))
  );
}

/** Validates and normalises a question from the bank editor. */
export async function readQuestion(body: Record<string, unknown>, schoolId: string) {
  const options = Array.isArray(body.options) ? (body.options as { text?: unknown; isCorrect?: unknown }[]) : [];
  const type = body.type === "true-false" ? "true-false" : body.type === "theory" ? "theory" : "single-choice";
  const question = {
    text: String(body.text ?? "").trim(),
    type,
    options: type === "theory" ? [] : options.map((o) => ({ text: String(o.text ?? "").trim(), isCorrect: !!o.isCorrect })),
    marks: Number(body.marks ?? 1),
  };
  const problem = validateQuestion(question);
  if (problem) throw new QuestionBankError(problem);
  if (!isId(body.subjectId) || !(await Subject.exists({ _id: body.subjectId, school: schoolId }))) throw new QuestionBankError("Choose a subject");
  if (body.classId && (!isId(body.classId) || !(await Class.exists({ _id: body.classId, school: schoolId })))) throw new QuestionBankError("That class isn't in this school");
  const { imageUrl, imagePublicId } = questionImageFields(body);
  return {
    ...question,
    markingGuide: type === "theory" ? String(body.markingGuide ?? "").trim().slice(0, 4000) : "",
    marks: Math.round(question.marks),
    imageUrl,
    imagePublicId,
    subject: body.subjectId,
    class: body.classId || null,
    term: String(body.term ?? "").trim().slice(0, 40),
    academicYear: String(body.academicYear ?? "").trim().slice(0, 20),
    difficulty: isDifficulty(body.difficulty) ? body.difficulty : null,
    topics: cleanTopics(body.topics),
    fingerprint: fingerprintOf({ ...question, imagePublicId }),
  };
}

