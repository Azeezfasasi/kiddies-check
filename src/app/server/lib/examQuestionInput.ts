import mongoose from "mongoose";
import { cleanTopics, isDifficulty } from "@/app/server/lib/questionBank";
import { questionImageFields } from "@/app/server/lib/examImages";
import { schoolFeatureLevels, bypassesSchoolFeatures, featureRefusal } from "@/app/server/lib/schoolFeatures";

export type ExamFormat = "objective" | "mixed";
export const readFormat = (v: unknown): ExamFormat => (v === "mixed" ? "mixed" : "objective");
const MAX_GUIDE = 4000;

type Incoming = {
  text?: string;
  type?: string;
  marks?: unknown;
  options?: { text?: string; isCorrect?: unknown }[];
  markingGuide?: unknown;
};

/** The exam form's questions: objective ones need options and one correct answer; theory ones don't. */
export function validateExamQuestions(questions: unknown, format: ExamFormat) {
  if (!Array.isArray(questions) || questions.length === 0) return "At least one question is required";
  for (const [i, q] of (questions as Incoming[]).entries()) {
    const n = `Question ${i + 1}`;
    if (!q.text || !q.text.trim()) return `${n} needs text`;
    const marks = Number(q.marks ?? 1);
    if (!Number.isFinite(marks) || marks < 1 || marks > 100) return `${n}: marks must be between 1 and 100`;
    if (q.type === "theory") {
      if (format !== "mixed") return `${n} is a theory question. Choose "Objective + Theory" as the exam type to use theory questions.`;
      continue;
    }
    if (!Array.isArray(q.options) || q.options.length < 2) return `${n} needs at least two options`;
    if (q.options.filter((o) => o.isCorrect).length !== 1) return `${n} needs exactly one correct option`;
    if (q.options.some((o) => !o.text || !o.text.trim())) return `${n}: every option needs text`;
  }
  return null;
}

export const questionType = (t: unknown) => (t === "true-false" ? "true-false" : t === "theory" ? "theory" : "single-choice");

/** An ExamQuestion document from a form question. */
export function examQuestionDoc(q: Incoming & Record<string, unknown>, examId: unknown, order: number) {
  const type = questionType(q.type);
  return {
    exam: examId,
    order,
    text: q.text,
    ...questionImageFields(q),
    type,
    options: type === "theory" ? [] : (q.options || []).map((o) => ({ text: o.text, isCorrect: Boolean(o.isCorrect) })),
    markingGuide: type === "theory" ? String(q.markingGuide ?? "").trim().slice(0, MAX_GUIDE) : "",
    marks: Math.round(Number(q.marks) || 1),
    difficulty: isDifficulty(q.difficulty) ? q.difficulty : null,
    topics: cleanTopics(q.topics),
    bankItem: mongoose.isValidObjectId(q.bankItemId) ? q.bankItemId : null,
  };
}

/**
 * Theory questions need the school's "Theory questions in CBT" switch on. KiddiesCheck staff are
 * never locked out. Returns a refusal response, or null when allowed.
 */
export async function theoryGate(user: { role?: string } | null, schoolId: unknown, questions: unknown) {
  const usesTheory = Array.isArray(questions) && (questions as Incoming[]).some((q) => q?.type === "theory");
  if (!usesTheory || bypassesSchoolFeatures(user)) return null;
  const level = (await schoolFeatureLevels(String(schoolId)))["cbt-theory"];
  return level === "on" ? null : featureRefusal("cbt-theory", level);
}
