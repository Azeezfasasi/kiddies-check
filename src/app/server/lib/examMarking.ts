import Class from "@/app/server/models/Class";
import Subject from "@/app/server/models/Subject";
import { canAccessSchool } from "@/app/server/lib/schoolAccess";
import { can } from "@/utils/roles";

type Marker = { _id: unknown; role?: string; schoolId?: unknown; managedSchools?: unknown[] };
type ExamRef = { school: unknown; class: unknown; subject?: unknown; createdBy?: unknown };
const id = (v: unknown) => String((v as { _id?: unknown })?._id ?? v ?? "");

/**
 * Who can mark theory answers: the teacher who set the exam, the school's leaders and learning
 * specialists, and every teacher of the exam's class (its class teacher, and the teacher of any
 * subject taught in that class). Platform admins and KiddiesCheck staff with CBT access too.
 */
export async function canMarkExam(user: Marker | null, exam: ExamRef) {
  if (!user) return false;
  if (user.role === "admin" || can(user.role, "cbt", "edit")) return true;
  if (!(await canAccessSchool(user as never, id(exam.school)))) return false;
  if (exam.createdBy && id(exam.createdBy) === String(user._id)) return true;
  if (user.role === "school-leader" || user.role === "learning-specialist") return true;
  if (user.role !== "teacher") return false;
  const classId = id(exam.class);
  if (await Class.exists({ _id: classId, classTeacher: user._id })) return true;
  const cls = await Class.findById(classId).select("subjects").lean<{ subjects?: unknown[] } | null>();
  return !!(await Subject.exists({
    school: id(exam.school),
    teacher: user._id,
    $or: [{ classes: classId }, { _id: { $in: cls?.subjects ?? [] } }],
  }));
}

/** Marks can be whole or half marks, from 0 to the question's marks. */
export function readMark(value: unknown, max: number): number | null | "invalid" {
  if (value === null || value === "" || value === undefined) return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > max) return "invalid";
  return Math.round(n * 2) / 2;
}
