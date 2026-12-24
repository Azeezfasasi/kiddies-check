import Class from "@/app/server/models/Class";
import Subject from "@/app/server/models/Subject";
import type { AiScope } from "@/app/server/ai/scope";
import { allowedOptions, type AccessUser, type TeachingOption } from "@/app/server/ai/teaching/accessRules";

/** Roles limited to their own school(s) for class performance. */
const SCHOOL_REACH_ROLES = ["school-leader", "learning-specialist"];

/** How far this user reaches, from the signed-in session only (never from the conversation). */
export function accessUser(scope: AiScope): AccessUser {
  const base = { id: String(scope.user._id), schoolIds: scope.schoolIds, allSchools: scope.allSchools };
  if (scope.role === "parent" || !scope.canRead("academics")) return { ...base, reach: "none" };
  if (scope.role === "teacher") return { ...base, reach: "teacher", allSchools: false };
  if (scope.isAdmin || scope.allSchools || SCHOOL_REACH_ROLES.includes(scope.role)) return { ...base, reach: "school" };
  // Other roles that can view academics work within the schools they belong to
  return { ...base, reach: "school", allSchools: false };
}

/**
 * The classes (each with its subjects) this user may ask about, in the school selected in the
 * dashboard (or all of their schools). Loaded once per request.
 */
export function teachingOptions(scope: AiScope): Promise<TeachingOption[]> {
  scope.teachingOptions ??= (async () => {
    const user = accessUser(scope);
    if (user.reach === "none") return [];
    // A selected school narrows the list; roles that cover every school need one selected
    const schools = scope.activeSchool ? [scope.activeSchool._id] : user.allSchools ? [] : user.schoolIds;
    if (!schools.length) return [];
    const [classes, subjects] = await Promise.all([
      Class.find({ school: { $in: schools }, isActive: { $ne: false } })
        .select("name school classTeacher subjects")
        .lean<{ _id: unknown; name: string; school: unknown; classTeacher?: unknown; subjects?: unknown[] }[]>(),
      Subject.find({ school: { $in: schools }, isActive: { $ne: false } })
        .select("name school teacher classes")
        .lean<{ _id: unknown; name: string; school: unknown; teacher?: unknown; classes?: unknown[] }[]>(),
    ]);
    const str = (v: unknown) => (v == null ? null : String(v));
    return allowedOptions(
      user,
      classes.map((c) => ({ id: String(c._id), name: c.name, school: String(c.school), classTeacher: str(c.classTeacher), subjects: (c.subjects || []).map(String) })),
      subjects.map((s) => ({ id: String(s._id), name: s.name, school: String(s.school), teacher: str(s.teacher), classes: (s.classes || []).map(String) }))
    );
  })();
  return scope.teachingOptions;
}
