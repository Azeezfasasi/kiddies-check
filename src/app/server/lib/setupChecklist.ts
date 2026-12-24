import mongoose, { Types } from "mongoose";
import AcademicCalendar from "@/app/server/models/AcademicCalendar";
import Assessment from "@/app/server/models/Assessment";
import Attendance from "@/app/server/models/Attendance";
import Class from "@/app/server/models/Class";
import FeeStructure from "@/app/server/models/FeeStructure";
import ReportCardSettings from "@/app/server/models/ReportCardSettings";
import SchoolMember from "@/app/server/models/SchoolMember";
import SchoolSetupState from "@/app/server/models/SchoolSetupState";
import StaffAttendanceSettings from "@/app/server/models/StaffAttendanceSettings";
import Student from "@/app/server/models/Student";
import Subject from "@/app/server/models/Subject";
import User from "@/app/server/models/User";
import { featureLevelsForSchools, loadSchoolFeatures } from "@/app/server/lib/schoolFeatures";
import type { FeatureLevels } from "@/utils/schoolFeatures";
import type { SettingsMark, SetupFacts } from "@/utils/setupChecklist";

/**
 * Live counts behind the school setup checklist, using the same definitions as the existing pages:
 *  - classes, subjects, students: isActive true (what the Classes, Subjects and Students lists show);
 *  - a student is "in a class" only when that class is an active class of the same school
 *    (students left pointing at a deleted class need a class, like students with none);
 *  - a teacher or parent only counts while their account can be used at the school: not suspended
 *    or deleted, not inactive/removed there, and not disabled (an invited account that hasn't been
 *    accepted yet is inactive by design, so it still counts);
 *  - invitations: memberships with status invited (accepted = active), leaving out disabled people.
 * Counts and grouped aggregations only. The same code serves one school or every school at once,
 * so the platform list costs a fixed number of queries, never a set per school. Any query that
 * fails leaves its counts undefined, so only the items that need them show "Couldn't check".
 */

type Id = string;
const oid = (v: Id) => new Types.ObjectId(v);
const str = (v: unknown) => (v == null ? "" : String(v));
const TERM_LABEL: Record<string, string> = { first: "First term", second: "Second term", third: "Third term" };
const DISABLED_ACCOUNT = ["suspended", "deleted"];

type ClassLean = { _id: Types.ObjectId; school: Types.ObjectId; name: string; section?: string; classTeacher?: Types.ObjectId | null; subjects?: Types.ObjectId[] };
type SubjectLean = { _id: Types.ObjectId; school: Types.ObjectId; name: string; teacher?: Types.ObjectId | null; classes?: Types.ObjectId[] };
type MemberLean = { _id: Types.ObjectId; school: Types.ObjectId; user: Types.ObjectId; role: string; status: string };
type UserLean = { _id: Types.ObjectId; firstName?: string; lastName?: string; email?: string; isActive?: boolean; accountStatus?: string };
export type CurrentTerm = { session: string; term: string; label: string; start: Date; end: Date };

const settle = async <T>(p: Promise<T>): Promise<T | undefined> => {
  try {
    return await p;
  } catch (e) {
    console.error("[School setup check failed]", (e as Error)?.message);
    return undefined;
  }
};
const personName = (u?: UserLean | null) => (u ? [u.firstName, u.lastName].filter(Boolean).join(" ") || u.email || "" : "");
export const className = (c: { name: string; section?: string }) => [c.name, c.section].filter(Boolean).join(" ");

export async function currentTerm(): Promise<CurrentTerm | null> {
  const t = await AcademicCalendar.findOne({ isCurrent: true }).select("session term startDate endDate").lean<{ session: string; term: string; startDate: Date; endDate: Date } | null>();
  if (!t) return null;
  return { session: t.session, term: t.term, label: `${TERM_LABEL[t.term] || t.term} ${t.session}`, start: t.startDate, end: t.endDate };
}

/** Can this person be relied on at the school (as class teacher, subject teacher or parent)? */
export function usableAt(user: UserLean | undefined, memberStatus: string | undefined) {
  if (!user) return false;
  if (DISABLED_ACCOUNT.includes(user.accountStatus || "")) return false;
  if (memberStatus === "inactive" || memberStatus === "removed") return false;
  return user.isActive !== false || memberStatus === "invited";
}

/** Shared lookups for a set of schools: classes, subjects, members and the people they point at. */
async function loadPeople(schoolIds: Id[], userIds: Types.ObjectId[]) {
  const ids = schoolIds.map(oid);
  const [members, users] = await Promise.all([
    SchoolMember.find({ school: { $in: ids } }).select("school user role status").lean<MemberLean[]>(),
    userIds.length ? User.find({ _id: { $in: userIds } }).select("firstName lastName email isActive accountStatus").lean<UserLean[]>() : Promise.resolve([] as UserLean[]),
  ]);
  const memberOf = new Map(members.map((m) => [`${m.school}:${m.user}`, m.status]));
  const userById = new Map(users.map((u) => [String(u._id), u]));
  return { members, memberOf, userById };
}

/** The setup counts for each school, in a fixed number of queries whatever the number of schools. */
export async function gatherFacts(schoolIds: Id[], term?: CurrentTerm | null): Promise<Map<Id, SetupFacts>> {
  const ids = schoolIds.map(oid);
  const t = term === undefined ? await settle(currentTerm()) : term;

  const [classes, subjects, byClass, byParent, fees, rcs, sas, states] = await Promise.all([
    settle(Class.find({ school: { $in: ids }, isActive: true }).select("school name section classTeacher subjects").lean<ClassLean[]>()),
    settle(Subject.find({ school: { $in: ids }, isActive: true }).select("school name teacher classes").lean<SubjectLean[]>()),
    settle(Student.aggregate<{ _id: { school: Types.ObjectId; class: Types.ObjectId | null }; n: number }>([{ $match: { school: { $in: ids }, isActive: true } }, { $group: { _id: { school: "$school", class: { $ifNull: ["$class", null] } }, n: { $sum: 1 } } }])),
    settle(Student.aggregate<{ _id: { school: Types.ObjectId; parent: Types.ObjectId | null }; n: number }>([{ $match: { school: { $in: ids }, isActive: true } }, { $group: { _id: { school: "$school", parent: { $ifNull: ["$parent", null] } }, n: { $sum: 1 } } }])),
    t ? settle(FeeStructure.find({ school: { $in: ids }, academicSession: t.session, term: t.term }).select("school class").lean<{ school: Types.ObjectId; class: Types.ObjectId }[]>()) : Promise.resolve([]),
    settle(ReportCardSettings.find({ school: { $in: ids } }).select("school updatedBy updatedAt").lean<{ school: Types.ObjectId; updatedBy?: Types.ObjectId; updatedAt?: Date }[]>()),
    settle(StaffAttendanceSettings.find({ school: { $in: ids } }).select("school updatedBy updatedAt").lean<{ school: Types.ObjectId; updatedBy?: Types.ObjectId; updatedAt?: Date }[]>()),
    settle(SchoolSetupState.find({ school: { $in: ids } }).select("school reviews").lean<{ school: Types.ObjectId; reviews?: Record<string, { by: Types.ObjectId; at: Date } | undefined> }[]>()),
  ]);

  const firstUse = t
    ? await Promise.all([
        settle(schoolsWithRecordInTerm(Attendance as unknown as DatedModel, ids, t)),
        settle(schoolsWithRecordInTerm(Assessment as unknown as DatedModel, ids, t)),
      ])
    : [new Set<string>(), new Set<string>()];
  const [attended, assessed] = firstUse;

  // Everyone the counts depend on, loaded once
  const userIds = new Map<string, Types.ObjectId>();
  const addUser = (v?: Types.ObjectId | null) => v && userIds.set(String(v), v);
  classes?.forEach((c) => addUser(c.classTeacher));
  subjects?.forEach((s) => addUser(s.teacher));
  byParent?.forEach((g) => addUser(g._id.parent));
  rcs?.forEach((r) => addUser(r.updatedBy));
  sas?.forEach((r) => addUser(r.updatedBy));
  states?.forEach((s) => Object.values(s.reviews || {}).forEach((r) => addUser(r?.by)));
  const people = await settle(loadPeople(schoolIds, [...userIds.values()]));
  // Members' own accounts, for the invitation counts
  const memberUsers = people
    ? await settle(
        User.find({ _id: { $in: people.members.filter((m) => (m.role === "teacher" || m.role === "parent") && !people.userById.has(String(m.user))).map((m) => m.user) } })
          .select("isActive accountStatus")
          .lean<UserLean[]>()
      )
    : undefined;
  if (people && memberUsers) memberUsers.forEach((u) => people.userById.set(String(u._id), u));

  const out = new Map<Id, SetupFacts>();
  for (const school of schoolIds) {
    const f: SetupFacts = { term: t === undefined ? undefined : t ? { session: t.session, term: t.term, label: t.label } : null };
    const usable = (u?: Types.ObjectId | null) => !!u && !!people && usableAt(people.userById.get(String(u)), people.memberOf.get(`${school}:${u}`));
    const myClasses = classes?.filter((c) => str(c.school) === school);
    const mySubjects = subjects?.filter((s) => str(s.school) === school);

    if (myClasses) {
      f.classes = myClasses.length;
      if (people) f.classesWithTeacher = myClasses.filter((c) => usable(c.classTeacher)).length;
      if (mySubjects) {
        const { classesWithSubjects, taught } = subjectLinks(myClasses, mySubjects);
        f.classesWithSubjects = classesWithSubjects.size;
        f.subjectsTaught = taught.length;
        if (people) f.subjectsWithTeacher = taught.filter((s) => usable(s.teacher)).length;
      }
      if (t === null) f.classesWithFees = 0; // no current term: the item is Not applicable
      else if (fees && t) {
        const withFees = new Set(fees.filter((x) => str(x.school) === school).map((x) => str(x.class)));
        f.classesWithFees = myClasses.filter((c) => withFees.has(str(c._id))).length;
      }
    }
    if (byClass) {
      const groups = byClass.filter((g) => str(g._id.school) === school);
      f.students = groups.reduce((n, g) => n + g.n, 0);
      if (myClasses) {
        const active = new Set(myClasses.map((c) => str(c._id)));
        f.studentsInClass = groups.filter((g) => g._id.class && active.has(str(g._id.class))).reduce((n, g) => n + g.n, 0);
      }
    }
    if (byParent && people) f.studentsWithParent = byParent.filter((g) => str(g._id.school) === school && usable(g._id.parent)).reduce((n, g) => n + g.n, 0);
    if (people && memberUsers) {
      const invites = (role: string) => {
        const list = people.members.filter((m) => str(m.school) === school && m.role === role && (m.status === "invited" || m.status === "active") && !disabledMember(m, people.userById.get(String(m.user))));
        return { all: list.length, accepted: list.filter((m) => m.status === "active").length };
      };
      const tch = invites("teacher");
      const par = invites("parent");
      f.teachers = tch.all;
      f.teachersAccepted = tch.accepted;
      f.parents = par.all;
      f.parentsAccepted = par.accepted;
    }
    const state = states?.find((s) => str(s.school) === school);
    const mark = (saved: { updatedBy?: Types.ObjectId; updatedAt?: Date } | undefined, key: string): SettingsMark | null => {
      if (saved) return { how: "saved", at: (saved.updatedAt || new Date(0)).toISOString(), by: personName(people?.userById.get(str(saved.updatedBy))) };
      const r = state?.reviews?.[key];
      return r ? { how: "reviewed", at: new Date(r.at).toISOString(), by: personName(people?.userById.get(str(r.by))) } : null;
    };
    if (rcs && states) f.reportCardSettings = mark(rcs.find((r) => str(r.school) === school), "report-card-settings");
    if (sas && states) f.staffSignInSettings = mark(sas.find((r) => str(r.school) === school), "staff-sign-in");
    if (t === null) {
      f.attendanceThisTerm = false;
      f.assessmentThisTerm = false;
    } else if (t) {
      if (attended) f.attendanceThisTerm = attended.has(school);
      if (assessed) f.assessmentThisTerm = assessed.has(school);
    }
    out.set(school, f);
  }
  return out;
}

/** An accepted member whose account was later disabled, or any member whose account is suspended or deleted. */
function disabledMember(m: MemberLean, u: UserLean | undefined) {
  if (!u) return true;
  if (DISABLED_ACCOUNT.includes(u.accountStatus || "")) return true;
  return m.status === "active" && u.isActive === false;
}

/** A subject belongs to a class when either record lists the other (both are edited in the app). */
function subjectLinks(classes: ClassLean[], subjects: SubjectLean[]) {
  const active = new Set(classes.map((c) => str(c._id)));
  const subjectIds = new Set(subjects.map((s) => str(s._id)));
  const classesWithSubjects = new Set<string>();
  const taughtIds = new Set<string>();
  for (const c of classes) {
    for (const s of c.subjects || []) {
      if (!subjectIds.has(str(s))) continue;
      classesWithSubjects.add(str(c._id));
      taughtIds.add(str(s));
    }
  }
  for (const s of subjects) {
    for (const c of s.classes || []) {
      if (!active.has(str(c))) continue;
      classesWithSubjects.add(str(c));
      taughtIds.add(str(s._id));
    }
  }
  return { classesWithSubjects, taught: subjects.filter((s) => taughtIds.has(str(s._id))), taughtIds };
}

type DatedModel = {
  exists: (filter: Record<string, unknown>) => PromiseLike<unknown>;
  aggregate: <R>(pipeline: mongoose.PipelineStage[]) => PromiseLike<R[]>;
};

async function schoolsWithRecordInTerm(model: DatedModel, ids: Types.ObjectId[], t: CurrentTerm) {
  const range = { $gte: new Date(t.start), $lte: new Date(t.end) };
  if (ids.length === 1) {
    const hit = await model.exists({ school: ids[0], date: range });
    return new Set(hit ? [String(ids[0])] : []);
  }
  const rows = await model.aggregate<{ _id: Types.ObjectId }>([{ $match: { school: { $in: ids }, date: range } }, { $group: { _id: "$school" } }]);
  return new Set(rows.map((r) => String(r._id)));
}

// ---------------------------------------------------------------------------------------------
// One school's checklist. The counts are cached for up to 5 minutes (cleared after a quick fix);
// feature levels are read on every request (they have their own 15-second cache), so switching
// a feature On, View only or Off shows straight away.

const TTL_MS = 5 * 60_000;
type CachedFacts = { at: number; facts: SetupFacts };
type Cached = CachedFacts & { levels: FeatureLevels };
const cache = new Map<Id, CachedFacts>();

export function clearSetupCache(schoolId?: Id) {
  if (schoolId) cache.delete(String(schoolId));
  else cache.clear();
  platformCache = null;
}

export async function schoolSetup(schoolId: Id, opts: { refresh?: boolean } = {}): Promise<Cached> {
  const hit = cache.get(schoolId);
  const fresh = !opts.refresh && hit && Date.now() - hit.at < TTL_MS;
  const [facts, features] = await Promise.all([fresh ? hit : gatherFacts([schoolId]).then((m) => ({ at: Date.now(), facts: m.get(schoolId) || {} })), loadSchoolFeatures(schoolId)]);
  if (!fresh) cache.set(schoolId, facts);
  return { ...facts, levels: features.levels };
}

let platformCache: { at: number; facts: Map<Id, SetupFacts> } | null = null;

/** Every school's counts at once (for the platform list), cached for up to 5 minutes. */
export async function allSchoolsSetup(schoolIds: Id[], opts: { refresh?: boolean } = {}) {
  const fresh = !opts.refresh && platformCache && Date.now() - platformCache.at < TTL_MS && schoolIds.every((id) => platformCache!.facts.has(id));
  const [counts, levels] = await Promise.all([fresh ? platformCache! : gatherFacts(schoolIds).then((facts) => ({ at: Date.now(), facts })), featureLevelsForSchools(schoolIds)]);
  if (!fresh) platformCache = counts;
  return { ...counts, levels };
}

// ---------------------------------------------------------------------------------------------
// What's missing, for the list under an item (paginated)

export const LIST_PAGE_SIZE = 20;
export type MissingRow = { id: string; name: string; detail: string; email?: string; sentAt?: string | null };
export type MissingList = { rows: MissingRow[]; total: number; page: number; pageSize: number };

const pageOf = <T>(all: T[], page: number) => all.slice((page - 1) * LIST_PAGE_SIZE, page * LIST_PAGE_SIZE);
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { numeric: true });
const studentName = (s: { firstName?: string; lastName?: string }) => [s.firstName, s.lastName].filter(Boolean).join(" ") || "Student";

export async function missingList(key: string, schoolId: Id, rawPage: number): Promise<MissingList | null> {
  const page = Math.max(1, Math.floor(rawPage) || 1);
  const school = oid(schoolId);
  const done = (rows: MissingRow[], total: number) => ({ rows, total, page, pageSize: LIST_PAGE_SIZE });

  if (key === "students-in-class") {
    const active = await Class.find({ school, isActive: true }).distinct("_id");
    const filter = { school, isActive: true, $or: [{ class: null }, { class: { $nin: active } }] };
    const [total, list] = await Promise.all([
      Student.countDocuments(filter),
      Student.find(filter).select("firstName lastName enrollmentNo class").sort({ firstName: 1, lastName: 1 }).skip((page - 1) * LIST_PAGE_SIZE).limit(LIST_PAGE_SIZE).lean<{ _id: Types.ObjectId; firstName?: string; lastName?: string; enrollmentNo?: string; class?: Types.ObjectId | null }[]>(),
    ]);
    const old = await Class.find({ _id: { $in: list.map((s) => s.class).filter(Boolean) } }).select("name section").lean<ClassLean[]>();
    const oldName = new Map(old.map((c) => [str(c._id), className(c)]));
    return done(
      list.map((s) => ({ id: str(s._id), name: studentName(s), detail: [s.enrollmentNo, !s.class ? "No class" : oldName.has(str(s.class)) ? `Was in ${oldName.get(str(s.class))} (deleted)` : "Class no longer exists"].filter(Boolean).join(" · ") })),
      total
    );
  }

  if (key === "student-parents") {
    const parents = await Student.find({ school, isActive: true, parent: { $ne: null } }).distinct("parent");
    const people = await loadPeople([schoolId], parents);
    const unusable = parents.filter((p) => !usableAt(people.userById.get(str(p)), people.memberOf.get(`${schoolId}:${p}`)));
    const filter = { school, isActive: true, $or: [{ parent: null }, { parent: { $in: unusable } }] };
    const [total, list] = await Promise.all([
      Student.countDocuments(filter),
      Student.find(filter).select("firstName lastName enrollmentNo parent class").populate("class", "name section").sort({ firstName: 1, lastName: 1 }).skip((page - 1) * LIST_PAGE_SIZE).limit(LIST_PAGE_SIZE).lean<{ _id: Types.ObjectId; firstName?: string; lastName?: string; enrollmentNo?: string; parent?: Types.ObjectId | null; class?: ClassLean | null }[]>(),
    ]);
    return done(
      list.map((s) => ({
        id: str(s._id),
        name: studentName(s),
        detail: [s.class ? className(s.class) : "", s.parent ? `Parent account disabled: ${personName(people.userById.get(str(s.parent))) || "unknown"}` : "No parent linked"].filter(Boolean).join(" · "),
      })),
      total
    );
  }

  if (key === "teacher-invites" || key === "parent-invites") {
    const rows = await pendingInvitations(schoolId, key === "teacher-invites" ? "teacher" : "parent");
    return done(pageOf(rows, page), rows.length);
  }

  const classes = await Class.find({ school, isActive: true }).select("school name section classTeacher subjects").lean<ClassLean[]>();
  classes.sort((a, b) => byName({ name: className(a) }, { name: className(b) }));

  if (key === "class-teachers") {
    const people = await loadPeople([schoolId], classes.map((c) => c.classTeacher).filter(Boolean) as Types.ObjectId[]);
    const rows = classes
      .filter((c) => !usableAt(c.classTeacher ? people.userById.get(str(c.classTeacher)) : undefined, c.classTeacher ? people.memberOf.get(`${schoolId}:${c.classTeacher}`) : undefined))
      .map((c) => {
        const u = c.classTeacher ? people.userById.get(str(c.classTeacher)) : undefined;
        return { id: str(c._id), name: className(c), detail: !c.classTeacher ? "No class teacher" : u ? `${personName(u)} can't sign in at this school` : "The class teacher's account was deleted" };
      });
    return done(pageOf(rows, page), rows.length);
  }

  const subjects = await Subject.find({ school, isActive: true }).select("school name teacher classes").lean<SubjectLean[]>();

  if (key === "class-subjects") {
    const { classesWithSubjects } = subjectLinks(classes, subjects);
    const rows = classes.filter((c) => !classesWithSubjects.has(str(c._id))).map((c) => ({ id: str(c._id), name: className(c), detail: "No subjects" }));
    return done(pageOf(rows, page), rows.length);
  }

  if (key === "subject-teachers") {
    const { taught } = subjectLinks(classes, subjects);
    const people = await loadPeople([schoolId], taught.map((s) => s.teacher).filter(Boolean) as Types.ObjectId[]);
    const classNameOf = new Map(classes.map((c) => [str(c._id), className(c)]));
    const rows = taught
      .filter((s) => !usableAt(s.teacher ? people.userById.get(str(s.teacher)) : undefined, s.teacher ? people.memberOf.get(`${schoolId}:${s.teacher}`) : undefined))
      .map((s) => {
        const inClasses = new Set<string>([...(s.classes || []).map(str), ...classes.filter((c) => (c.subjects || []).some((x) => str(x) === str(s._id))).map((c) => str(c._id))]);
        const names = [...inClasses].map((id) => classNameOf.get(id)).filter(Boolean) as string[];
        const u = s.teacher ? people.userById.get(str(s.teacher)) : undefined;
        const why = !s.teacher ? "No teacher" : u ? `${personName(u)} can't sign in at this school` : "The teacher's account was deleted";
        return { id: str(s._id), name: s.name, detail: [why, names.length ? `Taught in ${names.slice(0, 4).join(", ")}${names.length > 4 ? ` and ${names.length - 4} more` : ""}` : ""].filter(Boolean).join(" · ") };
      })
      .sort(byName);
    return done(pageOf(rows, page), rows.length);
  }

  if (key === "fees") {
    const t = await currentTerm();
    if (!t) return done([], 0);
    const withFees = new Set((await FeeStructure.find({ school, academicSession: t.session, term: t.term }).distinct("class")).map(str));
    const rows = classes.filter((c) => !withFees.has(str(c._id))).map((c) => ({ id: str(c._id), name: className(c), detail: `No fees for ${t.label}` }));
    return done(pageOf(rows, page), rows.length);
  }

  return null;
}

/** Invitations still waiting, leaving out disabled people. Sorted by name. */
export async function pendingInvitations(schoolId: Id, role: "teacher" | "parent") {
  const members = await SchoolMember.find({ school: oid(schoolId), role, status: "invited" })
    .select("user invitedAt lastInvitedAt")
    .populate<{ user: UserLean | null }>("user", "firstName lastName email isActive accountStatus")
    .lean<{ _id: Types.ObjectId; user: UserLean | null; invitedAt?: Date; lastInvitedAt?: Date }[]>();
  return members
    .filter((m) => m.user && !DISABLED_ACCOUNT.includes(m.user.accountStatus || ""))
    .map((m) => {
      const sent = m.lastInvitedAt || m.invitedAt || null;
      return {
        id: str(m._id),
        name: personName(m.user) || m.user?.email || "Invited person",
        email: m.user?.email || "",
        sentAt: sent ? new Date(sent).toISOString() : null,
        detail: sent ? `${m.lastInvitedAt ? "Last sent" : "Invited"} ${new Date(sent).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}` : "Invited",
      };
    })
    .sort(byName);
}
