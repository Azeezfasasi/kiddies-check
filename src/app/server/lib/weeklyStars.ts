import { Types } from "mongoose";
import WeeklyStars from "@/app/server/models/WeeklyStars";
import WeeklyNetworkStars from "@/app/server/models/WeeklyNetworkStars";
import School from "@/app/server/models/School";
import Student from "@/app/server/models/Student";
import User from "@/app/server/models/User";
import SchoolMember from "@/app/server/models/SchoolMember";
import SchoolMessage from "@/app/server/models/SchoolMessage";
import SchoolMessageRecipient from "@/app/server/models/SchoolMessageRecipient";
import { loadCalendar, resolvePeriod, toKey } from "@/app/server/lib/spotlight/period";
import { weekHighlights } from "@/app/server/lib/spotlight/highlights";
import { sendBulkEmail } from "@/app/server/utils/emailService";
import emailTemplates from "@/app/server/templates/emailTemplates";
import { hasAllSchoolAccess, isPlatformRole } from "@/utils/roles";
import { schoolFeatureLevels } from "@/app/server/lib/schoolFeatures";
import { notifyEach } from "@/app/server/lib/push/fanout";
import { staffOf } from "@/app/server/lib/staffAttendance";
import { PUSH_ALERTS } from "@/utils/push";
import { schoolOfWeekText, starsOutText, teacherOfWeekText } from "@/utils/pushAlerts";

/** The roles that hear about the stars (teachers and leaders). */
const STARS_ROLES = new Set<string>(PUSH_ALERTS.find((a) => a.key === "stars")?.roles ?? []);

/**
 * Stars of the week on the Kiddies Check dashboard: each school's teacher and student of
 * LAST week (Monday to Friday), so there is always someone to celebrate when people get to
 * school. Picked automatically with the Spotlight rules (spotlight/highlights.ts), saved once
 * per week, and announced to the winners by inbox message and email on Monday.
 */

type Kind = "teacher" | "student";
type Viewer = { _id: unknown; role?: string; schoolId?: unknown; managedSchools?: unknown[] };
const str = (v: unknown) => String(v);
const esc = (v: string) => v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL || process.env.FRONTEND_URL || "http://localhost:3000").replace(/\/$/, "");

/** Last week's working days (Monday to Friday, less holidays). */
export async function lastWeek(now = new Date()) {
  const d = new Date(now);
  d.setDate(d.getDate() - 7);
  return resolvePeriod("week", toKey(d), await loadCalendar());
}

/** The saved stars for a school's last week, worked out the first time anyone asks. */
export async function starsFor(schoolId: string) {
  const week = await lastWeek();
  const existing = await WeeklyStars.findOne({ school: schoolId, weekStart: week.start });
  if (existing) return existing;
  const h = await weekHighlights("school", [new Types.ObjectId(schoolId)], null, week);
  const picks = (award: typeof h.teacher) =>
    [award.winner, ...award.runnersUp].filter(Boolean).map((p) => ({
      id: p!.id,
      name: p!.name,
      subtitle: p!.subtitle ?? "",
      classId: p!.href?.level === "arm" ? p!.href.id : null,
      score: p!.score,
      reasons: p!.reasons,
    }));
  try {
    return await WeeklyStars.create({
      school: schoolId,
      weekStart: week.start,
      weekEnd: week.end,
      weekLabel: week.label,
      teachers: picks(h.teacher),
      students: picks(h.student),
    });
  } catch (error) {
    // Two requests worked it out at the same time: use the one that was saved
    if ((error as { code?: number }).code === 11000) return WeeklyStars.findOne({ school: schoolId, weekStart: week.start });
    throw error;
  }
}

type StarsDoc = NonNullable<Awaited<ReturnType<typeof starsFor>>>;

/** The pick people see: the first one a school leader hasn't hidden. */
export const shownPick = (doc: StarsDoc, kind: Kind) => {
  const list = kind === "teacher" ? doc.teachers : doc.students;
  const hidden = new Set(doc.hidden?.[kind] ?? []);
  return list.find((p) => !hidden.has(p.id)) ?? null;
};

/** Admins and KiddiesCheck staff who oversee every school also see the school of the week. */
export const seesAllSchools = (user: Viewer) => user.role === "admin" || (isPlatformRole(user.role) && hasAllSchoolAccess(user.role));

/** Last week's school of the week across every active school (saved once per week). */
export async function schoolOfTheWeek() {
  const week = await lastWeek();
  let doc = await WeeklyNetworkStars.findOne({ weekStart: week.start }).lean();
  if (!doc) {
    const all = (await School.find({ isActive: { $ne: false } }).select("_id").lean()).map((s) => s._id as Types.ObjectId);
    const ids: Types.ObjectId[] = [];
    for (const id of all) if ((await schoolFeatureLevels(str(id))).stars !== "off") ids.push(id);
    const h = await weekHighlights("network", ids, null, week);
    const picks = h.school ? [h.school.winner, ...h.school.runnersUp].filter(Boolean).map((p) => ({ id: p!.id, name: p!.name, subtitle: p!.subtitle ?? "", score: p!.score, reasons: p!.reasons })) : [];
    try {
      doc = (await WeeklyNetworkStars.create({ weekStart: week.start, weekEnd: week.end, weekLabel: week.label, schools: picks })).toObject();
    } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error;
      doc = await WeeklyNetworkStars.findOne({ weekStart: week.start }).lean();
    }
  }
  // A school switched off since the picks were saved drops out; the next one moves up
  const kept = [];
  for (const p of doc?.schools ?? []) if ((await schoolFeatureLevels(p.id)).stars !== "off") kept.push(p);
  const [winner, ...runnersUp] = kept;
  return {
    week: { label: doc?.weekLabel ?? week.label, start: week.start, end: week.end },
    winner: winner ? { id: winner.id, name: winner.name, subtitle: winner.subtitle, score: Math.round(winner.score), reasons: winner.reasons } : null,
    runnersUp: runnersUp.map((p) => ({ id: p.id, name: p.name, score: Math.round(p.score) })),
  };
}

// ---------------------------------------------------------------------------- access

/** Staff of the school (any role), or a platform admin. */
async function isStaffOf(user: Viewer, schoolId: string) {
  if (user.role === "admin" || isPlatformRole(user.role)) return true;
  if (user.role === "parent") return false;
  if (user.schoolId && str(user.schoolId) === schoolId) return true;
  if ((user.managedSchools || []).some((s) => str(s) === schoolId)) return true;
  return !!(await SchoolMember.exists({ user: user._id, school: schoolId, status: "active", role: { $ne: "parent" } }));
}

/** Schools a parent has a child in. */
export async function parentSchools(user: Viewer) {
  return (await Student.find({ parent: user._id, isActive: true }).distinct("school")).map(str);
}

/** "staff" sees the figures; "parent" sees names and classes only; null: no access. */
export async function audienceOf(user: Viewer, schoolId: string): Promise<"staff" | "parent" | null> {
  if (await isStaffOf(user, schoolId)) return "staff";
  if ((await parentSchools(user)).includes(schoolId)) return "parent";
  return null;
}

/** School leaders, learning specialists and platform admins can hide a pick. */
export async function canHide(user: Viewer, schoolId: string) {
  if (user.role === "admin") return true;
  if (!["school-leader", "learning-specialist"].includes(user.role ?? "")) {
    return !!(await SchoolMember.exists({ user: user._id, school: schoolId, status: "active", role: { $in: ["school-leader", "learning-specialist"] } }));
  }
  return isStaffOf(user, schoolId);
}

/** What one viewer sees for one school. */
export async function viewFor(user: Viewer, schoolId: string, audience: "staff" | "parent") {
  const doc = await starsFor(schoolId);
  const school = await School.findById(schoolId).select("name").lean<{ name: string } | null>();
  const myChildren = audience === "parent" ? new Set((await Student.find({ parent: user._id, school: schoolId }).distinct("_id")).map(str)) : new Set<string>();
  const me = str(user._id);
  const card = (kind: Kind) => {
    if (!doc) return null;
    const p = shownPick(doc, kind);
    if (!p) return null;
    const cheers = doc.celebrations.filter((c) => c.kind === kind);
    return {
      id: p.id,
      name: p.name,
      // Parents see names and classes only; staff also see the figures behind the pick
      subtitle: kind === "student" ? (p.subtitle || "").split(",")[0] : p.subtitle,
      reasons: audience === "staff" ? p.reasons : [],
      isYou: kind === "teacher" && p.id === me,
      isYourChild: kind === "student" && myChildren.has(p.id),
      celebrations: cheers.length,
      celebratedByMe: cheers.some((c) => str(c.user) === me),
    };
  };
  const level = (await schoolFeatureLevels(schoolId)).stars;
  const hiding = audience === "staff" && level === "on" && (await canHide(user, schoolId));
  return {
    schoolId,
    schoolName: school?.name ?? "Your school",
    week: { label: doc?.weekLabel ?? "", start: doc?.weekStart ?? "", end: doc?.weekEnd ?? "" },
    teacher: card("teacher"),
    student: card("student"),
    canHide: hiding,
    // "read-only": the card shows but celebrating and hiding are paused
    readOnly: level === "read-only" && !(user.role === "admin" || isPlatformRole(user.role)),
    hidden: hiding && doc ? { teacher: doc.hidden.teacher.length, student: doc.hidden.student.length } : null,
  };
}

// ---------------------------------------------------------------------------- announcements

/** Sends an inbox message and email to some users at a school, from KiddiesCheck. */
async function announce(schoolId: string, role: "teacher" | "parent", people: { userId: unknown | null; email: string | null; name: string }[], subject: string, bodyHtml: string) {
  const sender = await User.findOne({ role: "admin" }).select("_id").lean<{ _id: unknown } | null>();
  if (!sender) return 0;
  const withAccount = people.filter((p) => p.userId);
  const message = await SchoolMessage.create({
    school: schoolId,
    sender: sender._id,
    senderRole: "admin",
    subject,
    bodyHtml,
    audience: { roles: [], classIds: [] },
    status: "sent",
    sentAt: new Date(),
    recipientCount: withAccount.length,
  });
  if (withAccount.length) {
    await SchoolMessageRecipient.insertMany(
      withAccount.map((p) => ({ message: message._id, school: schoolId, user: p.userId, role })),
      { ordered: false }
    ).catch(() => {});
  }
  const emails = people.filter((p) => p.email).map((p) => ({ email: p.email!, name: p.name }));
  if (!emails.length) return withAccount.length;
  const school = await School.findById(schoolId).select("name").lean<{ name: string } | null>();
  const html = emailTemplates.schoolMessage({
    schoolName: school?.name || "Your school",
    senderName: "KiddiesCheck",
    subject,
    bodyHtml,
    event: null,
    attachments: [],
    inboxUrl: `${appUrl()}/dashboard`,
  });
  const result = await sendBulkEmail(emails, `${school?.name ? `${school.name}: ` : ""}${subject}`, html).catch((e) => {
    console.error("[Weekly stars email error]", e);
    return { sent: 0 };
  });
  message.set("emailedCount", result.sent);
  await message.save();
  return Math.max(withAccount.length, result.sent);
}

/**
 * Tells last week's stars (the teacher, and the student's parents) once. Runs from the daily
 * cron; only on Monday and Tuesday (catch-up), so a deploy mid-week doesn't announce a week late.
 */
export async function announceStars(schoolId: string, now = new Date()) {
  const day = now.getDay();
  if (day !== 1 && day !== 2) return { skipped: "not Monday or Tuesday" };
  if ((await schoolFeatureLevels(schoolId)).stars !== "on") return { skipped: "stars of the week paused for this school" };
  const doc = await starsFor(schoolId);
  if (!doc || doc.notifiedAt) return { skipped: "already announced" };
  // Claim it first so two runs can never both send
  const claimed = await WeeklyStars.findOneAndUpdate({ _id: doc._id, notifiedAt: null }, { $set: { notifiedAt: new Date() } }, { new: true });
  if (!claimed) return { skipped: "already announced" };
  const school = await School.findById(schoolId).select("name").lean<{ name: string } | null>();
  const schoolName = school?.name || "your school";
  const week = claimed.weekLabel.replace(/\s*\(Week \d+\)/, "");
  const teacher = shownPick(claimed, "teacher");
  const student = shownPick(claimed, "student");
  let told = 0;

  if (teacher) {
    const u = await User.findById(teacher.id).select("firstName lastName email").lean<{ firstName?: string; lastName?: string; email?: string } | null>();
    if (u) {
      const reasons = teacher.reasons.map((r) => `<li>${esc(r.label)}: <strong>${esc(r.value)}</strong></li>`).join("");
      told += await announce(
        schoolId,
        "teacher",
        [{ userId: teacher.id, email: u.email ?? null, name: teacher.name }],
        "🏆 You're Teacher of the week!",
        `<p>Dear ${esc(u.firstName || teacher.name)},</p><p>Congratulations! You are <strong>Teacher of the week</strong> at ${esc(schoolName)} for ${esc(week)}.</p>${
          reasons ? `<p>Here's what stood out:</p><ul>${reasons}</ul>` : ""
        }<p>Your colleagues and parents can see your award on the KiddiesCheck dashboard this week. Thank you for everything you do!</p><p>The KiddiesCheck team</p>`
      );
    }
    claimed.set("notified.teacher", teacher.id);
  }

  if (student) {
    const s = await Student.findById(student.id)
      .select("firstName lastName parent guardian")
      .populate<{ parent: { _id: unknown; firstName?: string; email?: string } | null }>("parent", "firstName email")
      .lean();
    if (s) {
      const people: { userId: unknown | null; email: string | null; name: string }[] = [];
      if (s.parent) people.push({ userId: s.parent._id, email: s.parent.email ?? null, name: s.parent.firstName || "Parent" });
      const g = (s as { guardian?: { name?: string; email?: string } }).guardian;
      if (g?.email && g.email !== s.parent?.email) people.push({ userId: null, email: g.email, name: g.name || "Parent" });
      if (people.length) {
        const className = (student.subtitle || "").split(",")[0];
        told += await announce(
          schoolId,
          "parent",
          people,
          `🌟 ${s.firstName} is Student of the week!`,
          `<p>Dear Parent,</p><p>We're delighted to share that <strong>${esc(student.name)}</strong>${className ? ` (${esc(className)})` : ""} is <strong>Student of the week</strong> at ${esc(schoolName)} for ${esc(week)}, for excellent work and attendance.</p><p>Their award is on the KiddiesCheck dashboard all this week. Well done, ${esc(s.firstName ?? "")}!</p><p>The KiddiesCheck team</p>`
        );
      }
    }
    claimed.set("notified.student", student.id);
  }
  await claimed.save();
  const push = await pushStars(schoolId, schoolName, claimed.weekStart, teacher?.id ?? null).catch((error) => ({ error: (error as Error)?.message }));
  return { told, teacher: teacher?.name ?? null, student: student?.name ?? null, push };
}

/**
 * Under the bell / on the phone: the winning teacher hears they won; every other teacher and
 * leader at the school that the stars are out (no names on the lock screen).
 */
export async function pushStars(schoolId: string, schoolName: string, weekStart: string, winnerId: string | null) {
  const staff = (await staffOf(schoolId)).filter((s) => STARS_ROLES.has(s.role)).map((s) => s.id);
  const winner = winnerId
    ? await notifyEach([winnerId], () => ({ kind: "stars", key: `stars-winner:${schoolId}:${weekStart}`, ...teacherOfWeekText(schoolName), url: "/dashboard", school: schoolId }), "Push teacher of the week")
    : null;
  const others = await notifyEach(
    staff.filter((id) => id !== winnerId),
    () => ({ kind: "stars", key: `stars-out:${schoolId}:${weekStart}`, ...starsOutText(schoolName), url: "/dashboard", school: schoolId }),
    "Push stars of the week"
  );
  return { winner: winner?.told ?? 0, others: others.told };
}

/** Every active school: work out last week's stars and announce them (Monday/Tuesday). */
export async function announceAllStars(now = new Date()) {
  const schools = await School.find({ isActive: { $ne: false } }).select("_id").lean();
  const results: Record<string, unknown> = {};
  for (const s of schools) {
    try {
      results[str(s._id)] = await announceStars(str(s._id), now);
    } catch (error) {
      console.error("[Weekly stars announce error]", s._id, error);
      results[str(s._id)] = { error: (error as Error).message };
    }
  }
  results.schoolOfTheWeek = await pushSchoolOfTheWeek(now).catch((error) => ({ error: (error as Error)?.message }));
  return results;
}

/** Admins: "School of the week is out", once a week (Monday, or Tuesday to catch up). */
async function pushSchoolOfTheWeek(now: Date) {
  const day = now.getDay();
  if (day !== 1 && day !== 2) return { skipped: "not Monday or Tuesday" };
  const sow = await schoolOfTheWeek();
  if (!sow.winner) return { skipped: "no school of the week" };
  const admins = await User.find({ role: "admin", isActive: { $ne: false } }).select("_id").lean<{ _id: unknown }[]>();
  const r = await notifyEach(
    admins.map((a) => a._id),
    () => ({ kind: "school-of-week", key: `school-of-week:${sow.week.start}`, ...schoolOfWeekText(), url: "/dashboard" }),
    "Push school of the week"
  );
  return { told: r.told, outcome: r.outcome };
}
