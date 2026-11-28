import Student from "@/app/server/models/Student";
import Class from "@/app/server/models/Class";
import Subject from "@/app/server/models/Subject";
import SchoolMember from "@/app/server/models/SchoolMember";
import { isAcademicAdmin } from "@/utils/roles";

/**
 * Who may edit a feedback note or reply:
 * - its author (teachers, parents and staff can always edit what they wrote)
 * - admins and platform academic roles
 * - school leaders / learning specialists of that school, to correct mistakes
 * - teachers, on their own students: pupils in a class they are class teacher of,
 *   or in a class they teach a subject to
 */

interface EditingUser {
  _id: unknown;
  role?: string | null;
  schoolId?: { toString(): string } | null;
}

async function inSchool(user: EditingUser, schoolId: string) {
  return (
    (user.schoolId && user.schoolId.toString() === schoolId) ||
    !!(await SchoolMember.exists({ user: user._id, school: schoolId, status: "active" }))
  );
}

/** Does this teacher teach the student (class teacher, or a subject taught to the student's class)? */
export async function teachesStudent(user: EditingUser, studentId: unknown, schoolId: string) {
  if (user.role !== "teacher" || !studentId) return false;
  const student = await Student.findOne({ _id: studentId, school: schoolId }).select("class");
  if (!student?.class) return false;
  const [classTeacher, subjectTeacher] = await Promise.all([
    Class.exists({ _id: student.class, classTeacher: user._id }),
    Subject.exists({ school: schoolId, teacher: user._id, classes: student.class }),
  ]);
  return !!(classTeacher || subjectTeacher);
}

/**
 * Edit rights for everything in one student's feedback that don't depend on the author:
 * true when the user can edit any note or reply about this student.
 */
export async function canEditAnyFeedbackFor(user: EditingUser | null, studentId: unknown, schoolId: string) {
  if (!user) return false;
  if (isAcademicAdmin(user.role)) return true;
  if (["school-leader", "learning-specialist"].includes(user.role)) return inSchool(user, schoolId);
  if (user.role === "teacher") return teachesStudent(user, studentId, schoolId);
  return false;
}

export async function canEditFeedbackEntry(user: EditingUser | null, authorId: unknown, studentId: unknown, schoolId: string) {
  if (!user) return false;
  if (authorId && String((authorId as { _id?: unknown })._id ?? authorId) === String(user._id)) return true;
  return canEditAnyFeedbackFor(user, studentId, schoolId);
}

/**
 * Adds `canEdit` to each feedback note and reply so the panel only offers Edit where
 * saving will be allowed. Works out the per-student rights once per student.
 */
export async function withEditFlags(feedbackDocs, user: EditingUser | null, schoolId: string) {
  const byStudent = new Map<string, boolean>();
  const userId = user ? String(user._id) : "";
  const authorIdOf = (author) => (author ? String(author._id ?? author) : "");

  const results = [];
  for (const doc of feedbackDocs) {
    const item = typeof doc.toObject === "function" ? doc.toObject() : doc;
    const studentId = String(item.student?._id ?? item.student ?? "");
    if (!byStudent.has(studentId)) byStudent.set(studentId, await canEditAnyFeedbackFor(user, studentId, schoolId));
    const editAny = byStudent.get(studentId);

    results.push({
      ...item,
      canEdit: editAny || (userId !== "" && authorIdOf(item.author) === userId),
      replies: (item.replies || []).map((reply) => ({
        ...reply,
        canEdit: editAny || (userId !== "" && authorIdOf(reply.author) === userId),
      })),
    });
  }
  return results;
}
