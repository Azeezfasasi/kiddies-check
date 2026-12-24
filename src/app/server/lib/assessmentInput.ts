import mongoose from "mongoose";
import Class from "@/app/server/models/Class";
import Student from "@/app/server/models/Student";
import Subject from "@/app/server/models/Subject";

const isId = (v: unknown) => (typeof v === "string" || v instanceof mongoose.Types.ObjectId) && mongoose.isValidObjectId(v);

/**
 * Where a score is recorded: the class and subject must be at this school, and the student
 * must be at this school and in that class. Returns an error message to show, or ok.
 */
export async function checkRecordPlace(schoolId: string, ids: { studentId: unknown; classId: unknown; subjectId: unknown }): Promise<{ ok: true } | { error: string }> {
  if (!isId(ids.studentId) || !isId(ids.classId) || !isId(ids.subjectId)) return { error: "Choose the class, student and subject" };
  const [cls, subject, student] = await Promise.all([
    Class.exists({ _id: ids.classId, school: schoolId }),
    Subject.exists({ _id: ids.subjectId, school: schoolId }),
    Student.findOne({ _id: ids.studentId, school: schoolId }).select("class").lean<{ class?: unknown } | null>(),
  ]);
  if (!cls) return { error: "That class isn't at this school" };
  if (!subject) return { error: "That subject isn't at this school" };
  if (!student) return { error: "That student isn't at this school" };
  if (String(student.class) !== String(ids.classId)) return { error: "That student isn't in the chosen class" };
  return { ok: true };
}
