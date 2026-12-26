import mongoose from "mongoose";
import AcademicCalendar from "@/app/server/models/AcademicCalendar";
import Attendance from "@/app/server/models/Attendance";
import Class from "@/app/server/models/Class";
import Exam from "@/app/server/models/Exam";
import ExamAttempt from "@/app/server/models/ExamAttempt";
import ReportCard from "@/app/server/models/ReportCard";
import School from "@/app/server/models/School";
import SchoolMember from "@/app/server/models/SchoolMember";
import StaffAttendance from "@/app/server/models/StaffAttendance";
import Student from "@/app/server/models/Student";
import StudentBill from "@/app/server/models/StudentBill";
import Subject from "@/app/server/models/Subject";
import User from "@/app/server/models/User";
import { allowedAt, schoolFeatureLevels } from "@/app/server/lib/schoolFeatures";
import { BURSAR_SECTIONS, EXPORT_SECTIONS, PAGE_SIZE, type ExportSection, type Row } from "@/utils/dataExport";
import { featureMessage, type SchoolFeatureKey } from "@/utils/schoolFeatures";
import { addDays, lagosDate, lagosTime } from "@/utils/whatsappDelivery";

/**
 * School data export (Excel backup). The page asks for one section at a time, in batches, and
 * builds the file in the browser, so a big school never runs into Vercel's time or size limits.
 *
 * Who: platform admins and the school's own leaders get everything; the school's bursars get
 * students and payments only. Nobody else. Each section also follows School Features.
 */

type Id = mongoose.Types.ObjectId | string;
type ExportUser = { _id?: unknown; role?: string; schoolId?: { toString(): string } | null; managedSchools?: { toString(): string }[] | null } | null | undefined;

/** The School Features switch each section belongs to (students only follow the export switch). */
const SECTION_FEATURE: Partial<Record<ExportSection, SchoolFeatureKey>> = {
  "report-cards": "report-cards",
  cbt: "cbt",
  attendance: "student-attendance",
  "staff-attendance": "staff-attendance",
  payments: "billing",
  bills: "billing",
};

export type ExportAccess =
  | { ok: true; who: "admin" | "leader" | "bursar"; sections: ExportSection[]; blocked: Partial<Record<ExportSection, string>> }
  | { ok: false; status: number; message: string };

async function isMemberAs(user: NonNullable<ExportUser>, schoolId: string, role: string) {
  if (user.schoolId && user.schoolId.toString() === schoolId) return true;
  if (role === "school-leader" && user.managedSchools?.some((id) => id.toString() === schoolId)) return true;
  return !!(await SchoolMember.exists({ user: user._id, school: schoolId, role, status: "active" }));
}

export async function exportAccess(user: ExportUser, schoolId: unknown): Promise<ExportAccess> {
  if (!user) return { ok: false, status: 401, message: "Sign in first" };
  if (typeof schoolId !== "string" || !mongoose.isValidObjectId(schoolId)) return { ok: false, status: 400, message: "Choose a school first" };
  let who: "admin" | "leader" | "bursar";
  if (user.role === "admin") who = "admin";
  else if (user.role === "school-leader" && (await isMemberAs(user, schoolId, "school-leader"))) who = "leader";
  else if (user.role === "bursar" && (await isMemberAs(user, schoolId, "bursar"))) who = "bursar";
  else return { ok: false, status: 403, message: "Only school leaders and bursars can download their school's data" };

  const levels = await schoolFeatureLevels(schoolId);
  if (!allowedAt(user, "data-export", levels["data-export"], "read")) return { ok: false, status: 403, message: featureMessage("data-export", levels["data-export"]) };
  const mine = who === "bursar" ? BURSAR_SECTIONS : EXPORT_SECTIONS;
  const sections: ExportSection[] = [];
  const blocked: Partial<Record<ExportSection, string>> = {};
  for (const s of mine) {
    const key = SECTION_FEATURE[s];
    if (key && !allowedAt(user, key, levels[key], "read")) blocked[s] = featureMessage(key, levels[key]);
    else sections.push(s);
  }
  return { ok: true, who, sections, blocked };
}

/** The school's name and the current term and session dates, for the period picker. */
export async function exportInfo(schoolId: string) {
  const [school, current] = await Promise.all([
    School.findById(schoolId).select("name").lean<{ name?: string } | null>(),
    AcademicCalendar.findOne({ isCurrent: true }).select("session term startDate endDate").lean<{ session: string; term: string; startDate: Date; endDate: Date } | null>(),
  ]);
  let session: { name: string; from: string; to: string } | null = null;
  if (current?.session) {
    const terms = await AcademicCalendar.find({ session: current.session }).select("startDate endDate").lean<{ startDate: Date; endDate: Date }[]>();
    const starts = terms.map((t) => t.startDate.getTime());
    const ends = terms.map((t) => t.endDate.getTime());
    session = { name: current.session, from: lagosDate(new Date(Math.min(...starts))), to: lagosDate(new Date(Math.max(...ends))) };
  }
  return {
    schoolName: school?.name || "",
    term: current ? { name: `${cap(current.term)} term ${current.session}`, from: lagosDate(current.startDate), to: lagosDate(current.endDate) } : null,
    session,
    today: lagosDate(),
  };
}

// ---------- small helpers ----------

const cap = (s?: string | null) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : "");
const words = (s?: string | null) => cap(String(s || "").replace(/-/g, " "));
const fullName = (p?: { firstName?: string; lastName?: string } | null) => (p ? `${p.firstName || ""} ${p.lastName || ""}`.trim() : "");
const ymd = (d?: Date | string | null) => (d ? lagosDate(new Date(d)) : null);
const hm = (d?: Date | null) => (d ? new Date(d).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Africa/Lagos" }) : null);
const num = (v: unknown) => {
  if (v === "" || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const money = (v: unknown) => Math.round((Number(v) || 0) * 100) / 100;
/** Dated records: from Lagos midnight at the start to Lagos midnight after the end. */
const dateWindow = (from: string | null, to: string | null) => {
  const w: Record<string, Date> = {};
  if (from) w.$gte = lagosTime(from, 0);
  if (to) w.$lt = lagosTime(addDays(to, 1), 0);
  return Object.keys(w).length ? w : null;
};

async function classNames(schoolId: string) {
  const list = await Class.find({ school: schoolId }).select("name").lean<{ _id: Id; name?: string }[]>();
  return new Map(list.map((c) => [String(c._id), c.name || ""]));
}

type StudentInfo = { admissionNo: string; student: string; class: string };
async function studentsById(ids: Id[], classes: Map<string, string>) {
  const list = await Student.find({ _id: { $in: [...new Set(ids.map(String))] } })
    .select("firstName lastName enrollmentNo class")
    .lean<{ _id: Id; firstName?: string; lastName?: string; enrollmentNo?: string; class?: Id }[]>();
  return new Map<string, StudentInfo>(list.map((s) => [String(s._id), { admissionNo: s.enrollmentNo || "", student: fullName(s), class: classes.get(String(s.class)) || "" }]));
}
const unknownStudent: StudentInfo = { admissionNo: "", student: "(student record removed)", class: "" };

async function userNames(ids: unknown[]) {
  const clean = [...new Set(ids.filter(Boolean).map(String))].filter((id) => mongoose.isValidObjectId(id));
  if (!clean.length) return new Map<string, string>();
  const list = await User.find({ _id: { $in: clean } }).select("firstName lastName").lean<{ _id: Id; firstName?: string; lastName?: string }[]>();
  return new Map(list.map((u) => [String(u._id), fullName(u)]));
}

/** One page: documents after the cursor, oldest first. */
const afterCursor = (cursor: string | null) => (cursor && mongoose.isValidObjectId(cursor) ? { _id: { $gt: new mongoose.Types.ObjectId(cursor) } } : {});
const nextCursor = (docs: { _id: Id }[], size: number) => (docs.length === size ? String(docs[docs.length - 1]._id) : null);

// ---------- sections ----------

type PageArgs = { schoolId: string; from: string | null; to: string | null; cursor: string | null };
export type ExportPage = { rows: Row[]; extra?: Row[]; next: string | null };

async function studentsPage({ schoolId, cursor }: PageArgs): Promise<ExportPage> {
  const size = PAGE_SIZE.students;
  const list = await Student.find({ school: schoolId, ...afterCursor(cursor) })
    .sort({ _id: 1 })
    .limit(size)
    .select("firstName lastName enrollmentNo gender dateOfBirth class guardian address isActive transferredOut parent createdAt")
    .populate("parent", "firstName lastName email phone")
    .lean<
      {
        _id: Id;
        firstName?: string;
        lastName?: string;
        enrollmentNo?: string;
        gender?: string;
        dateOfBirth?: Date;
        class?: Id;
        guardian?: { name?: string; phone?: string; email?: string; relationship?: string };
        address?: { street?: string; city?: string; state?: string; zipCode?: string };
        isActive?: boolean;
        transferredOut?: { school?: Id; at?: Date } | null;
        parent?: { firstName?: string; lastName?: string; email?: string; phone?: string } | null;
        createdAt?: Date;
      }[]
    >();
  const [classes, toSchools] = await Promise.all([
    classNames(schoolId),
    School.find({ _id: { $in: list.map((s) => s.transferredOut?.school).filter(Boolean) } }).select("name").lean<{ _id: Id; name?: string }[]>(),
  ]);
  const schoolName = new Map(toSchools.map((s) => [String(s._id), s.name || "another school"]));
  const rows = list.map((s) => {
    const left = !!s.transferredOut || s.isActive === false;
    const leftDetails = s.transferredOut
      ? `Transferred to ${schoolName.get(String(s.transferredOut.school)) || "another school"}${s.transferredOut.at ? ` on ${ymd(s.transferredOut.at)}` : ""}`
      : s.isActive === false
        ? "Removed from the school's list"
        : "";
    return {
      admissionNo: s.enrollmentNo || "",
      firstName: s.firstName || "",
      lastName: s.lastName || "",
      gender: cap(s.gender),
      dateOfBirth: ymd(s.dateOfBirth),
      class: classes.get(String(s.class)) || "",
      status: left ? "Left" : "Active",
      leftDetails,
      parentName: fullName(s.parent),
      parentEmail: s.parent?.email || "",
      parentPhone: s.parent?.phone || "",
      guardianName: s.guardian?.name || "",
      guardianRelationship: s.guardian?.relationship || "",
      guardianPhone: s.guardian?.phone || "",
      guardianEmail: s.guardian?.email || "",
      address: [s.address?.street, s.address?.city, s.address?.state, s.address?.zipCode].filter(Boolean).join(", "),
      addedOn: ymd(s.createdAt),
    };
  });
  return { rows, next: nextCursor(list, size) };
}

type CardData = { teacher?: string; subjects?: { subject?: string; continuousAssess?: unknown; testScore?: unknown; total?: unknown }[]; generalComments?: string[]; conduct?: { comments?: string; remarks?: string } };

/** Report cards: one row per card, and (as `extra`) one row per subject score. Never grades: the app doesn't store them. */
async function reportCardsPage({ schoolId, cursor }: PageArgs): Promise<ExportPage> {
  const size = PAGE_SIZE["report-cards"];
  const list = await ReportCard.find({ school: schoolId, ...afterCursor(cursor) })
    .sort({ _id: 1 })
    .limit(size)
    .select("student class cardType term academicYear status nurseryData primaryData secondaryData notes updatedAt")
    .lean<{ _id: Id; student: Id; class?: Id; cardType: string; term?: string; academicYear?: string; status?: string; nurseryData?: CardData; primaryData?: CardData; secondaryData?: CardData; notes?: string; updatedAt?: Date }[]>();
  const classes = await classNames(schoolId);
  const students = await studentsById(list.map((c) => c.student), classes);
  const rows: Row[] = [];
  const extra: Row[] = [];
  for (const card of list) {
    const data = (card.cardType === "nursery" ? card.nurseryData : card.cardType === "secondary" ? card.secondaryData : card.primaryData) || {};
    const st = students.get(String(card.student)) || unknownStudent;
    const cls = classes.get(String(card.class)) || st.class;
    const status = card.status === "published" ? "Published" : "Draft";
    const subjects = (Array.isArray(data.subjects) ? data.subjects : []).filter((s) => s?.subject);
    const totals = subjects.map((s) => num(s.total)).filter((n): n is number => n !== null);
    const comments = [...(Array.isArray(data.generalComments) ? data.generalComments : []), data.conduct?.comments, data.conduct?.remarks, card.notes]
      .map((x) => String(x || "").trim())
      .filter(Boolean)
      .join(" | ");
    rows.push({
      admissionNo: st.admissionNo,
      student: st.student,
      class: cls,
      session: card.academicYear || "",
      term: card.term || "",
      cardType: cap(card.cardType),
      status,
      teacher: data.teacher || "",
      subjects: subjects.length,
      average: totals.length ? Math.round((totals.reduce((a, b) => a + b, 0) / totals.length) * 10) / 10 : null,
      comments: comments.slice(0, 2000),
      updatedOn: ymd(card.updatedAt),
    });
    for (const s of subjects) {
      extra.push({ admissionNo: st.admissionNo, student: st.student, class: cls, session: card.academicYear || "", term: card.term || "", subject: s.subject || "", ca: num(s.continuousAssess), exam: num(s.testScore), total: num(s.total), status });
    }
  }
  return { rows, extra, next: nextCursor(list, size) };
}

/** CBT: marked attempts on exams the school has closed (results released), with the score. */
async function cbtPage({ schoolId, cursor }: PageArgs): Promise<ExportPage> {
  const size = PAGE_SIZE.cbt;
  const list = await ExamAttempt.find({ school: schoolId, status: "graded", ...afterCursor(cursor) })
    .sort({ _id: 1 })
    .limit(size)
    .select("exam student score maxScore submittedAt markedAt")
    .lean<{ _id: Id; exam: Id; student: Id; score?: number; maxScore?: number; submittedAt?: Date; markedAt?: Date }[]>();
  const exams = await Exam.find({ _id: { $in: [...new Set(list.map((a) => String(a.exam)))] }, status: "closed" })
    .select("title subject class")
    .lean<{ _id: Id; title?: string; subject?: Id; class?: Id }[]>();
  const examOf = new Map(exams.map((e) => [String(e._id), e]));
  const [classes, subjects] = await Promise.all([
    classNames(schoolId),
    Subject.find({ _id: { $in: exams.map((e) => e.subject).filter(Boolean) } }).select("name").lean<{ _id: Id; name?: string }[]>(),
  ]);
  const subjectName = new Map(subjects.map((s) => [String(s._id), s.name || ""]));
  const students = await studentsById(list.map((a) => a.student), classes);
  const rows: Row[] = [];
  for (const a of list) {
    const e = examOf.get(String(a.exam));
    if (!e) continue; // not closed yet: results not released
    const st = students.get(String(a.student)) || unknownStudent;
    const score = num(a.score);
    const max = num(a.maxScore);
    rows.push({
      admissionNo: st.admissionNo,
      student: st.student,
      class: classes.get(String(e.class)) || st.class,
      exam: e.title || "CBT exam",
      subject: subjectName.get(String(e.subject)) || "",
      score,
      maxScore: max,
      percent: score !== null && max ? Math.round((score / max) * 1000) / 10 : null,
      submittedOn: ymd(a.submittedAt || a.markedAt),
    });
  }
  return { rows, next: nextCursor(list, size) };
}

/** Student attendance in the date range. The class is the student's current class. */
async function attendancePage({ schoolId, from, to, cursor }: PageArgs): Promise<ExportPage> {
  const size = PAGE_SIZE.attendance;
  const win = dateWindow(from, to);
  const list = await Attendance.find({ school: schoolId, ...(win ? { date: win } : {}), ...afterCursor(cursor) })
    .sort({ _id: 1 })
    .limit(size)
    .select("student date status markedVia note")
    .lean<{ _id: Id; student: Id; date: Date; status?: string; markedVia?: string; note?: string }[]>();
  const classes = await classNames(schoolId);
  const students = await studentsById(list.map((a) => a.student), classes);
  const rows = list.map((a) => {
    const st = students.get(String(a.student)) || unknownStudent;
    return { date: ymd(a.date), studentId: String(a.student), admissionNo: st.admissionNo, student: st.student, class: st.class, status: cap(a.status), markedVia: a.markedVia === "qr-scan" ? "QR scan" : "By hand", note: a.note || "" };
  });
  return { rows, next: nextCursor(list, size) };
}

async function staffAttendancePage({ schoolId, from, to, cursor }: PageArgs): Promise<ExportPage> {
  const size = PAGE_SIZE["staff-attendance"];
  const day: Record<string, string> = {};
  if (from) day.$gte = from;
  if (to) day.$lte = to;
  const list = await StaffAttendance.find({ school: schoolId, ...(from || to ? { day } : {}), ...afterCursor(cursor) })
    .sort({ _id: 1 })
    .limit(size)
    .select("user day status signInAt signOutAt minutesLate awayReason note source")
    .lean<{ _id: Id; user: Id; day: string; status?: string; signInAt?: Date; signOutAt?: Date; minutesLate?: number; awayReason?: string; note?: string; source?: string }[]>();
  const ids = [...new Set(list.map((r) => String(r.user)))];
  const [names, members] = await Promise.all([
    userNames(ids),
    SchoolMember.find({ school: schoolId, user: { $in: ids } }).select("user role status").lean<{ user: Id; role?: string; status?: string }[]>(),
  ]);
  const roleOf = new Map<string, string>();
  for (const m of members) if (!roleOf.has(String(m.user)) || m.status === "active") roleOf.set(String(m.user), words(m.role));
  const rows = list.map((r) => ({
    date: r.day,
    name: names.get(String(r.user)) || "(account removed)",
    role: roleOf.get(String(r.user)) || "",
    status: cap(r.status),
    signIn: hm(r.signInAt),
    signOut: hm(r.signOutAt),
    minutesLate: r.minutesLate || 0,
    awayReason: cap(r.awayReason),
    recordedBy: r.source === "leader" ? "School leader" : "Self",
    note: r.note || "",
  }));
  return { rows, next: nextCursor(list, size) };
}

type BillLean = {
  _id: Id;
  student: Id;
  class?: Id;
  academicSession?: string;
  term?: string;
  feesAmount?: number;
  arrearsAmount?: number;
  discount?: { amount?: number };
  netAmount?: number;
  amountPaid?: number;
  balance?: number;
  status?: string;
  waived?: boolean;
  dueDate?: Date;
  payments?: { amount: number; method?: string; reference?: string; receiptNo?: string; paidAt?: Date; note?: string; recordedBy?: Id; voided?: boolean; voidReason?: string }[];
};

/** Payments made in the date range, cancelled ones included (marked), from each bill. */
async function paymentsPage({ schoolId, from, to, cursor }: PageArgs): Promise<ExportPage> {
  const size = PAGE_SIZE.payments;
  const win = dateWindow(from, to);
  const list = await StudentBill.find({ school: schoolId, ...(win ? { payments: { $elemMatch: { paidAt: win } } } : { "payments.0": { $exists: true } }), ...afterCursor(cursor) })
    .sort({ _id: 1 })
    .limit(size)
    .select("student class academicSession term payments")
    .lean<BillLean[]>();
  const classes = await classNames(schoolId);
  const students = await studentsById(list.map((b) => b.student), classes);
  const inWindow = (d?: Date) => !win || (!!d && (!win.$gte || d >= win.$gte) && (!win.$lt || d < win.$lt));
  const pays = list.flatMap((b) => (b.payments || []).filter((p) => inWindow(p.paidAt)).map((p) => ({ b, p })));
  const names = await userNames(pays.map(({ p }) => p.recordedBy));
  const rows = pays.map(({ b, p }) => {
    const st = students.get(String(b.student)) || unknownStudent;
    return {
      paidOn: ymd(p.paidAt),
      receiptNo: p.receiptNo || "",
      admissionNo: st.admissionNo,
      student: st.student,
      class: classes.get(String(b.class)) || st.class,
      session: b.academicSession || "",
      term: cap(b.term),
      amount: money(p.amount),
      method: p.method === "pos" ? "POS" : words(p.method),
      reference: p.reference || "",
      recordedBy: names.get(String(p.recordedBy)) || "",
      cancelled: p.voided ? "Yes" : "No",
      cancelReason: p.voided ? p.voidReason || "" : "",
      note: p.note || "",
    };
  });
  return { rows, next: nextCursor(list, size) };
}

/** Every bill (all terms): fees, brought forward, discount, total, paid and balance. */
async function billsPage({ schoolId, cursor }: PageArgs): Promise<ExportPage> {
  const size = PAGE_SIZE.bills;
  const list = await StudentBill.find({ school: schoolId, ...afterCursor(cursor) })
    .sort({ _id: 1 })
    .limit(size)
    .select("student class academicSession term feesAmount arrearsAmount discount netAmount amountPaid balance status waived dueDate")
    .lean<BillLean[]>();
  const classes = await classNames(schoolId);
  const students = await studentsById(list.map((b) => b.student), classes);
  const rows = list.map((b) => {
    const st = students.get(String(b.student)) || unknownStudent;
    return {
      admissionNo: st.admissionNo,
      student: st.student,
      class: classes.get(String(b.class)) || st.class,
      session: b.academicSession || "",
      term: cap(b.term),
      fees: money(b.feesAmount),
      arrears: money(b.arrearsAmount),
      discount: money(b.discount?.amount),
      total: money(b.netAmount),
      paid: money(b.amountPaid),
      balance: money(b.balance),
      status: b.waived ? "Waived" : words(b.status),
      dueOn: ymd(b.dueDate),
    };
  });
  return { rows, next: nextCursor(list, size) };
}

const PAGES: Record<ExportSection, (a: PageArgs) => Promise<ExportPage>> = {
  students: studentsPage,
  "report-cards": reportCardsPage,
  cbt: cbtPage,
  attendance: attendancePage,
  "staff-attendance": staffAttendancePage,
  payments: paymentsPage,
  bills: billsPage,
};

export const exportPage = (section: ExportSection, args: PageArgs) => PAGES[section](args);
