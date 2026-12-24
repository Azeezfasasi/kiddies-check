/**
 * Which classes and subjects a user may look at through the teaching assistant. Pure, so the
 * tests run it directly; teachingAccess.ts loads the records from the database.
 *
 * - Teachers: only subjects they teach (Subject.teacher), in the classes each covers: the classes
 *   on the subject, plus their own classes (as class teacher) that list the subject. Being a class
 *   teacher doesn't open other teachers' subjects.
 * - School leaders and learning specialists: every class and subject in their own schools.
 * - Admins and platform roles that cover every school: every class and subject.
 */

export type AccessUser = {
  id: string;
  /** "teacher" for teachers, "school" for whole-school roles, "none" for everyone else. */
  reach: "teacher" | "school" | "none";
  /** Schools the user belongs to; ignored when allSchools. */
  schoolIds: string[];
  allSchools: boolean;
};
export type ClassRecord = { id: string; name: string; school: string; classTeacher?: string | null; subjects?: string[] };
export type SubjectRecord = { id: string; name: string; school: string; teacher?: string | null; classes?: string[] };

export type TeachingOption = { classId: string; className: string; schoolId: string; subjects: { id: string; name: string }[] };

export function allowedOptions(user: AccessUser, classes: ClassRecord[], subjects: SubjectRecord[]): TeachingOption[] {
  if (user.reach === "none") return [];
  const inScope = (school: string) => user.allSchools || user.schoolIds.includes(school);
  const classById = new Map(classes.filter((c) => inScope(c.school)).map((c) => [c.id, c]));
  const subjectsInScope = subjects.filter((s) => inScope(s.school));
  const pairs = new Map<string, Map<string, string>>(); // classId -> subjectId -> name

  const add = (classId: string, subject: SubjectRecord) => {
    const cls = classById.get(classId);
    if (!cls || cls.school !== subject.school) return; // never across schools
    (pairs.get(classId) ?? pairs.set(classId, new Map()).get(classId)!).set(subject.id, subject.name);
  };

  for (const subject of subjectsInScope) {
    const teaches = user.reach === "school" || (subject.teacher != null && subject.teacher === user.id);
    if (!teaches) continue;
    for (const classId of subject.classes || []) add(classId, subject);
    for (const cls of classById.values()) {
      const listsSubject = (cls.subjects || []).includes(subject.id);
      if (!listsSubject) continue;
      if (user.reach === "school" || (cls.classTeacher != null && cls.classTeacher === user.id)) add(cls.id, subject);
    }
  }

  return [...pairs.entries()]
    .map(([classId, subjectMap]) => {
      const cls = classById.get(classId)!;
      return {
        classId,
        className: cls.name,
        schoolId: cls.school,
        subjects: [...subjectMap.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)),
      };
    })
    .sort((a, b) => a.className.localeCompare(b.className, undefined, { numeric: true }));
}

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

export type Resolved<T> = { found: T } | { ambiguous: string[] } | { notFound: true };

/**
 * Finds the one option a reference means: an id, or a name compared without case, spaces or
 * punctuation ("basic 5a" = "Basic 5 A"). Only ever searches the allowed options, so an id or
 * name for anything else is simply not found.
 */
export function resolveRef<T>(items: T[], ref: unknown, idOf: (t: T) => string, nameOf: (t: T) => string): Resolved<T> {
  if (typeof ref !== "string" || !ref.trim()) return items.length === 1 ? { found: items[0] } : items.length ? { ambiguous: items.map(nameOf) } : { notFound: true };
  const byId = items.find((t) => idOf(t) === ref.trim());
  if (byId) return { found: byId };
  const want = squash(ref);
  const exact = items.filter((t) => squash(nameOf(t)) === want);
  if (exact.length === 1) return { found: exact[0] };
  const partial = exact.length ? exact : items.filter((t) => squash(nameOf(t)).includes(want) || (want.length >= 3 && want.includes(squash(nameOf(t)))));
  if (partial.length === 1) return { found: partial[0] };
  if (partial.length > 1) return { ambiguous: partial.map(nameOf) };
  return { notFound: true };
}

/** Whether the user's own words name this class ("jss 1" names "JSS 1"). */
export function classNamedIn(userText: string, className: string): boolean {
  const want = squash(className);
  return !!want && squash(userText).includes(want);
}

/** Whether the user's own words name this subject: its name, or a word starting with its first four letters ("maths"). */
export function subjectNamedIn(userText: string, subjectName: string): boolean {
  const want = squash(subjectName);
  if (!want) return false;
  if (squash(userText).includes(want)) return true;
  return want.length >= 4 && userText.toLowerCase().split(/[^a-z0-9]+/).some((w) => w.length >= 4 && want.startsWith(w.slice(0, 4)));
}
