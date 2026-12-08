import { Types } from "mongoose";
import Attendance from "@/app/server/models/Attendance";
import Assessment from "@/app/server/models/Assessment";
import Student from "@/app/server/models/Student";
import Class from "@/app/server/models/Class";
import School from "@/app/server/models/School";
import SchoolMember from "@/app/server/models/SchoolMember";
import User from "@/app/server/models/User";
import { fromKey, type ResolvedPeriod } from "./period";
import { loadStaff } from "./staff";
import { rulesFor } from "@/app/server/lib/starsRules";
import { describeRules, type StarsRules } from "@/utils/starsRules";

/**
 * "Of the week" highlights for Spotlight: the best school, teacher and student in the
 * user's view for one working week. Every pick comes with the figures behind it, and
 * the rules are returned too, so the dashboard can explain how winners were chosen.
 */

type Id = Types.ObjectId;
type Level = "network" | "school" | "arm";
const str = (v: unknown) => String(v);
const pct = (num: number, den: number) => (den > 0 ? Math.round((num / den) * 1000) / 10 : null);
const fullName = (u?: { firstName?: string; lastName?: string } | null) => (u ? `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim() : "");
const fmtPct = (v: number | null) => (v === null ? "–" : `${Math.round(v)}%`);

export interface Pick {
  id: string;
  name: string;
  subtitle: string | null;
  href: { level: "school" | "arm"; id: string } | null;
  score: number;
  reasons: { label: string; value: string }[];
}
export interface Award {
  winner: Pick | null;
  runnersUp: Pick[];
  rule: string;
  empty: string;
}

/** Weighted average of the values that have data; `available` counts the weighted ones with data. */
function weighted(parts: [number | null, number][]) {
  let sum = 0, weight = 0, available = 0;
  for (const [v, w] of parts) {
    if (w <= 0 || v === null) continue;
    sum += v * w;
    weight += w;
    available += 1;
  }
  return { score: weight ? Math.round((sum / weight) * 10) / 10 : 0, available };
}

function rank<T extends { score: number }>(xs: T[], tie: (a: T, b: T) => number) {
  return [...xs].sort((a, b) => b.score - a.score || tie(a, b));
}

/** Everything the three awards need, for the schools and (optionally) the one class in view. */
export async function weekHighlights(level: Level, schoolIds: Id[], classId: Id | null, period: ResolvedPeriod, rulesOverride?: StarsRules) {
  // The rules in force for this week (an admin's draft when previewing)
  const rules = rulesOverride ?? (await rulesFor(period.start));
  const text = describeRules(rules);
  const days = new Set(period.days);
  const first = period.days[0] ?? null;
  const last = period.days[period.days.length - 1] ?? null;
  const window = first && last ? { $gte: fromKey(first), $lte: (() => { const e = fromKey(last); e.setHours(23, 59, 59, 999); return e; })() } : null;
  const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const scopeMatch: Record<string, unknown> = classId ? { class: classId } : { school: { $in: schoolIds } };

  const [students, classes, attendance, assessments, staff] = await Promise.all([
    Student.find({ ...(classId ? { class: classId } : { school: { $in: schoolIds } }), isActive: true }).select("firstName lastName class school").lean(),
    Class.find({ ...(classId ? { _id: classId } : { school: { $in: schoolIds } }), isActive: true }).select("name section school classTeacher").lean(),
    window
      ? Attendance.aggregate<{ _id: { student: unknown; day: string }; status: string }>([
          { $match: { school: { $in: schoolIds }, date: window } },
          { $group: { _id: { student: "$student", day: { $dateToString: { format: "%Y-%m-%d", date: "$date", timezone: TZ } } }, status: { $last: "$status" } } },
        ])
      : [],
    window
      ? Assessment.find({ ...scopeMatch, date: window }).select("student teacher class school score maxScore assessmentType").lean<{ student: unknown; teacher?: unknown; class?: unknown; school: unknown; score: number; maxScore: number; assessmentType?: string }[]>()
      : [],
    loadStaff(schoolIds, first, last),
  ]);

  const studentById = new Map(students.map((s) => [str(s._id), s]));
  const classById = new Map(classes.map((c) => [str(c._id), c]));
  const className = (id: unknown) => {
    const c = classById.get(str(id));
    return c ? [c.name, c.section].filter(Boolean).join(" ") : null;
  };
  const schoolNames = new Map((await School.find({ _id: { $in: schoolIds } }).select("name").lean()).map((s) => [str(s._id), s.name as string]));

  // Pupil attendance by student
  const att = new Map<string, { marked: number; present: number }>();
  for (const a of attendance) {
    const k = str(a._id.student);
    if (!days.has(a._id.day)) continue;
    const e = att.get(k) ?? { marked: 0, present: 0 };
    e.marked += 1;
    if (a.status === "present" || a.status === "late") e.present += 1;
    att.set(k, e);
  }

  // ---------------- Student of the week
  const byStudent = new Map<string, { total: number; n: number }>();
  const types = new Set<string>(rules.student.types);
  for (const a of assessments) {
    if (!a.maxScore || !studentById.has(str(a.student))) continue;
    if (types.size && !types.has(a.assessmentType ?? "")) continue;
    const e = byStudent.get(str(a.student)) ?? { total: 0, n: 0 };
    e.total += (a.score / a.maxScore) * 100;
    e.n += 1;
    byStudent.set(str(a.student), e);
  }
  const studentCandidates = [...byStudent.entries()]
    .map(([id, e]) => {
      const s = studentById.get(id)!;
      const a = att.get(id);
      const attendanceRate = a ? pct(a.present, a.marked) : null;
      return { id, s, average: Math.round((e.total / e.n) * 10) / 10, n: e.n, attendanceRate, score: Math.round((e.total / e.n) * 10) / 10 };
    })
    .filter((c) => c.n >= rules.student.minAssessments && (c.attendanceRate === null || c.attendanceRate >= rules.student.minAttendance));
  const studentTie = (a: (typeof studentCandidates)[number], b: (typeof studentCandidates)[number]) => {
    for (const t of rules.student.ties) {
      const d = t === "assessments" ? b.n - a.n : (b.attendanceRate ?? 0) - (a.attendanceRate ?? 0);
      if (d) return d;
    }
    return 0;
  };
  const students3 = rank(studentCandidates, studentTie).slice(0, 3);
  const studentPick = (c: (typeof students3)[number]): Pick => ({
    id: c.id,
    name: fullName(c.s),
    subtitle: [className(c.s.class), level === "network" ? schoolNames.get(str(c.s.school)) : null].filter(Boolean).join(", ") || null,
    href: c.s.class ? { level: "arm", id: str(c.s.class) } : null,
    score: c.average,
    reasons: [
      { label: "Average score", value: fmtPct(c.average) },
      { label: "Assessments", value: String(c.n) },
      { label: "Attendance", value: c.attendanceRate === null ? "Not marked" : fmtPct(c.attendanceRate) },
    ],
  });

  // ---------------- Teacher of the week
  const [members, legacy] = await Promise.all([
    SchoolMember.find({ school: { $in: schoolIds }, role: "teacher", status: "active", user: { $ne: null } }).select("school user").lean(),
    User.find({ role: "teacher", isActive: true, schoolId: { $in: schoolIds } }).select("schoolId").lean(),
  ]);
  const teacherSchool = new Map<string, string>();
  members.forEach((m) => teacherSchool.set(str(m.user), str(m.school)));
  legacy.forEach((u) => !teacherSchool.has(str(u._id)) && teacherSchool.set(str(u._id), str(u.schoolId)));
  classes.forEach((c) => c.classTeacher && !teacherSchool.has(str(c.classTeacher)) && teacherSchool.set(str(c.classTeacher), str(c.school)));
  const assessedBy = new Map<string, number>();
  for (const a of assessments) if (a.teacher) assessedBy.set(str(a.teacher), (assessedBy.get(str(a.teacher)) ?? 0) + 1);
  // At arm level the candidates are the arm's own teachers
  let teacherIds = [...teacherSchool.keys()];
  if (classId) {
    const own = new Set([...classes.map((c) => c.classTeacher && str(c.classTeacher)).filter(Boolean) as string[], ...assessedBy.keys()]);
    teacherIds = [...own];
  }
  const mostAssessments = Math.max(0, ...teacherIds.map((t) => assessedBy.get(t) ?? 0));
  const pupilsByClass = new Map<string, number>();
  students.forEach((s) => s.class && pupilsByClass.set(str(s.class), (pupilsByClass.get(str(s.class)) ?? 0) + 1));
  const markedByClass = new Map<string, number>();
  for (const [sid, a] of att) {
    const c = studentById.get(sid)?.class;
    if (c) markedByClass.set(str(c), (markedByClass.get(str(c)) ?? 0) + a.marked);
  }
  const people = await User.find({ _id: { $in: teacherIds } }).select("firstName lastName").lean();
  const nameOf = new Map(people.map((p) => [str(p._id), fullName(p)]));
  const teacherCandidates = teacherIds
    .filter((id) => nameOf.get(id))
    .map((id) => {
      const sf = staff.figures(days, null, new Set([id]));
      const ownClass = classes.find((c) => c.classTeacher && str(c.classTeacher) === id);
      const pupils = ownClass ? pupilsByClass.get(str(ownClass._id)) ?? 0 : 0;
      const marking = ownClass && pupils && days.size ? Math.min(100, pct(markedByClass.get(str(ownClass._id)) ?? 0, pupils * days.size) ?? 0) : null;
      const count = assessedBy.get(id) ?? 0;
      const assessing = mostAssessments > 0 ? pct(count, mostAssessments) : null;
      const w = rules.teacher.weights;
      const { score, available } = weighted([
        [sf.staffPresent, w.signedIn],
        [sf.staffOnTime, w.onTime],
        [marking, w.marking],
        [assessing, w.assessing],
      ]);
      const active = count > 0 || sf.signedIn > 0 || (marking ?? 0) > 0;
      return { id, ownClass, sf, marking, count, available, active, score };
    })
    .filter(
      (c) =>
        c.active &&
        c.available >= rules.teacher.minMeasures &&
        c.sf.signedIn >= rules.teacher.minSignInDays &&
        c.count >= rules.teacher.minAssessments &&
        (rules.teacher.maxAwayDays === null || c.sf.away <= rules.teacher.maxAwayDays) &&
        (!rules.teacher.classTeachersOnly || !!c.ownClass)
    );
  const teachers3 = rank(teacherCandidates, (a, b) => b.count - a.count).slice(0, 3);
  const teacherPick = (c: (typeof teachers3)[number]): Pick => {
    const school = teacherSchool.get(c.id);
    return {
      id: c.id,
      name: nameOf.get(c.id) || "Teacher",
      subtitle: [c.ownClass ? `Class teacher, ${className(c.ownClass._id)}` : "Teacher", level === "network" && school ? schoolNames.get(school) : null].filter(Boolean).join(" · "),
      href: c.ownClass ? { level: "arm", id: str(c.ownClass._id) } : school ? { level: "school", id: school } : null,
      score: c.score,
      reasons: [
        { label: "Signed in", value: fmtPct(c.sf.staffPresent) },
        { label: "On time", value: fmtPct(c.sf.staffOnTime) },
        ...(c.marking !== null ? [{ label: "Register marked", value: fmtPct(c.marking) }] : []),
        { label: "Assessments", value: String(c.count) },
      ],
    };
  };

  // ---------------- School of the week (network only)
  let schoolAward: Award | null = null;
  if (level === "network") {
    const pupilsBySchool = new Map<string, number>();
    students.forEach((s) => pupilsBySchool.set(str(s.school), (pupilsBySchool.get(str(s.school)) ?? 0) + 1));
    const schoolAtt = new Map<string, { marked: number; present: number }>();
    for (const [sid, a] of att) {
      const sch = studentById.get(sid)?.school;
      if (!sch) continue;
      const e = schoolAtt.get(str(sch)) ?? { marked: 0, present: 0 };
      e.marked += a.marked;
      e.present += a.present;
      schoolAtt.set(str(sch), e);
    }
    const recordersBySchool = new Map<string, Set<string>>();
    for (const a of assessments) {
      if (!a.teacher) continue;
      const set = recordersBySchool.get(str(a.school)) ?? new Set<string>();
      set.add(str(a.teacher));
      recordersBySchool.set(str(a.school), set);
    }
    const teachersBySchool = new Map<string, Set<string>>();
    for (const [t, sch] of teacherSchool) {
      const set = teachersBySchool.get(sch) ?? new Set<string>();
      set.add(t);
      teachersBySchool.set(sch, set);
    }
    const schoolCandidates = schoolIds
      .map((oid) => {
        const id = str(oid);
        const pupils = pupilsBySchool.get(id) ?? 0;
        const a = schoolAtt.get(id) ?? { marked: 0, present: 0 };
        const marked = pupils && days.size ? Math.min(100, pct(a.marked, pupils * days.size) ?? 0) : null;
        const present = pct(a.present, a.marked);
        const recorders = recordersBySchool.get(id) ?? new Set<string>();
        const roster = new Set([...(teachersBySchool.get(id) ?? []), ...recorders]);
        const assessing = pct(recorders.size, roster.size);
        const sf = staff.figures(days, new Set([id]));
        const w = rules.school.weights;
        const { score, available } = weighted([
          [present, w.present],
          [marked, w.marked],
          [assessing, w.assessing],
          [sf.staffPresent, w.staffPresent],
          [sf.staffOnTime, w.staffOnTime],
        ]);
        return { id, pupils, present, marked, assessing, sf, available, score };
      })
      .filter((c) => c.available >= rules.school.minMeasures && (rules.school.minMarked === 0 || (c.marked ?? 0) >= rules.school.minMarked));
    const schools3 = rank(schoolCandidates, (a, b) => b.pupils - a.pupils).slice(0, 3);
    const schoolPick = (c: (typeof schools3)[number]): Pick => ({
      id: c.id,
      name: schoolNames.get(c.id) || "School",
      subtitle: `${c.pupils.toLocaleString("en-US")} pupils`,
      href: { level: "school", id: c.id },
      score: c.score,
      reasons: [
        { label: "Pupils present", value: fmtPct(c.present) },
        { label: "Attendance marked", value: fmtPct(c.marked) },
        { label: "Teachers assessing", value: fmtPct(c.assessing) },
        { label: "Staff signed in", value: fmtPct(c.sf.staffPresent) },
        { label: "Staff on time", value: fmtPct(c.sf.staffOnTime) },
      ],
    });
    schoolAward = {
      winner: schools3[0] ? schoolPick(schools3[0]) : null,
      runnersUp: schools3.slice(1).map(schoolPick),
      rule: text.school,
      empty: "No school has enough attendance and assessment data for this week yet.",
    };
  }

  return {
    school: schoolAward,
    teacher: {
      winner: teachers3[0] ? teacherPick(teachers3[0]) : null,
      runnersUp: teachers3.slice(1).map(teacherPick),
      rule: text.teacher,
      empty: "No teacher has enough sign-ins, register marking or assessments recorded this week yet.",
    } satisfies Award,
    student: {
      winner: students3[0] ? studentPick(students3[0]) : null,
      runnersUp: students3.slice(1).map(studentPick),
      rule: text.student,
      empty: "No pupil has two or more assessments recorded this week yet.",
    } satisfies Award,
  };
}

export type Highlights = Awaited<ReturnType<typeof weekHighlights>>;
