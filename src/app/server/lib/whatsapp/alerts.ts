import mongoose from "mongoose";
import AcademicCalendar from "@/app/server/models/AcademicCalendar";
import Attendance from "@/app/server/models/Attendance";
import Exam from "@/app/server/models/Exam";
import ExamAttempt from "@/app/server/models/ExamAttempt";
import ReportCard from "@/app/server/models/ReportCard";
import School from "@/app/server/models/School";
import Student from "@/app/server/models/Student";
import User from "@/app/server/models/User";
import WhatsAppMessage from "@/app/server/models/WhatsAppMessage";
import WhatsAppSettings from "@/app/server/models/WhatsAppSettings";
import { schoolFeatureLevels } from "@/app/server/lib/schoolFeatures";
import { sendEmailViaBrevo } from "@/app/server/utils/brevoEmailService";
import { consentState, wantsAlert, type WhatsAppAlertKey } from "@/utils/whatsapp";
import { isHolidayOn, isWeekend, lagosDate, lagosTime } from "@/utils/whatsappDelivery";
import { TEMPLATES, cleanParam, joinNames, renderTemplate, shortDate, termLabel, type TemplateKey } from "@/utils/whatsappTemplates";
import { enqueue, processQueue, registerFallback, registerPrecheck, type Precheck } from "./queue";

/**
 * The alerts themselves: absence (attendance), report cards and CBT results.
 *
 * Alerts go to the child's linked parent account only, and only when the school has the alert on
 * and the parent agreed to WhatsApp for that number. Each alert is queued once (its dedupe key)
 * and checked again just before sending. Brothers and sisters due at the same time for the same
 * number go as one message.
 */

export type Id = mongoose.Types.ObjectId | string;
export type MessageDoc = InstanceType<typeof WhatsAppMessage>;

export const SENT = ["sent", "delivered", "read", "unknown"];
export const tpl = (key: TemplateKey) => ({ name: TEMPLATES[key].name, language: TEMPLATES[key].language });
export const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL || process.env.FRONTEND_URL || "http://localhost:3000").replace(/\/$/, "");

/** The school has this alert switched on (and the feature isn't off in School Features). */
export async function schoolWants(schoolId: Id, kind: WhatsAppAlertKey) {
  const [settings, levels] = await Promise.all([
    WhatsAppSettings.findOne({ school: schoolId }).select("enabled alerts").lean<{ enabled?: boolean; alerts?: Record<string, { on?: boolean }> } | null>(),
    schoolFeatureLevels(String(schoolId)),
  ]);
  return levels["whatsapp-alerts"] !== "off" && !!settings?.enabled && !!settings.alerts?.[kind]?.on;
}

/** The child's linked parent, if they agreed to WhatsApp and want this alert. */
export async function parentFor(studentId: Id, kind: WhatsAppAlertKey) {
  const student = await Student.findById(studentId).select("parent school isActive firstName").lean<{ parent?: Id; school?: Id; isActive?: boolean; firstName?: string } | null>();
  if (!student?.parent || student.isActive === false) return null;
  const parent = await User.findById(student.parent).select("whatsapp isActive accountStatus").lean<{ _id: Id; whatsapp?: Parameters<typeof consentState>[0]; isActive?: boolean; accountStatus?: string } | null>();
  if (!parent || parent.isActive === false || parent.accountStatus === "deleted") return null;
  if (!consentState(parent.whatsapp).active || !wantsAlert(parent.whatsapp, kind)) return null;
  return { parentId: parent._id, phone: parent.whatsapp!.phone as string, student };
}

export const schoolName = async (schoolId: unknown) => (await School.findById(schoolId).select("name").lean<{ name?: string } | null>())?.name || "your child's school";
export const firstNames = async (ids: unknown[]) => {
  const list = await Student.find({ _id: { $in: ids } }).select("firstName").lean<{ _id: unknown; firstName?: string }[]>();
  const byId = new Map(list.map((s) => [String(s._id), s.firstName || ""]));
  return ids.map((id) => byId.get(String(id)) || "").filter(Boolean);
};

/** Queues an alert, or wakes it up again if it was called off before it went. */
export async function queueOrReopen(input: Parameters<typeof enqueue>[0]) {
  const { created, message } = await enqueue(input);
  if (created) return { message, state: "queued" as const };
  if (message.status === "queued") {
    await WhatsAppMessage.updateOne({ _id: message._id }, { $set: { nextAttemptAt: input.sendAt || new Date(), phone: input.phone, parent: input.parent } });
    return { message, state: "queued" as const };
  }
  // Called off (e.g. corrected, unpublished) and not folded into a brother's or sister's message: it can go again
  if ((message.status === "cancelled" || message.status === "skipped") && !message.combinedInto) {
    await WhatsAppMessage.updateOne(
      { _id: message._id, status: message.status },
      { $set: { status: "queued", attempts: 0, nextAttemptAt: input.sendAt || new Date(), phone: input.phone, parent: input.parent, expiresAt: input.expiresAt }, $unset: { skipReason: "", lastError: "", lockedAt: "" } }
    );
    return { message, state: "reopened" as const };
  }
  return { message, state: "already-sent" as const };
}

/**
 * Folds brothers' and sisters' alerts that are due now (same kind, number and group) into this
 * message. Each must still be valid (`stillValid`); it is then marked as sent together with this one.
 */
export async function combineSiblings(msg: MessageDoc, stillValid: (sib: MessageDoc) => Promise<boolean>) {
  const students = msg.students.map(String);
  if (!msg.group) return students;
  const siblings = await WhatsAppMessage.find({
    _id: { $ne: msg._id },
    status: "queued",
    kind: msg.kind,
    phone: msg.phone,
    group: msg.group,
    nextAttemptAt: { $lte: new Date(Date.now() + 60_000) },
  });
  for (const sib of siblings) {
    if (!(await stillValid(sib))) continue;
    const r = await WhatsAppMessage.updateOne({ _id: sib._id, status: "queued" }, { $set: { status: "cancelled", skipReason: "Sent in one message with a brother's or sister's alert", combinedInto: msg._id } });
    if (r.modifiedCount) for (const s of sib.students) if (!students.includes(String(s))) students.push(String(s));
  }
  return students;
}

/** Saves the final children and wording on the message just before it goes. */
export async function finalise(msg: MessageDoc, students: string[], params: string[]) {
  msg.students = students.map((s) => new mongoose.Types.ObjectId(s)) as typeof msg.students;
  msg.bodyParams = params;
  await WhatsAppMessage.updateOne({ _id: msg._id }, { $set: { students: msg.students, bodyParams: params } });
}

// ---------------------------------------------------------------------------------------------
// Absence
// ---------------------------------------------------------------------------------------------

/** A school day: not a weekend, and not a holiday on the academic calendar. */
export async function isSchoolDay(ymd: string) {
  if (isWeekend(ymd)) return false;
  const from = new Date(Date.parse(`${ymd}T00:00:00Z`) - 3 * 3_600_000);
  const to = new Date(Date.parse(`${ymd}T00:00:00Z`) + 27 * 3_600_000);
  const calendars = await AcademicCalendar.find({ "holidays.date": { $gte: from, $lte: to } }).select("holidays.date").lean<{ holidays?: { date?: Date }[] }[]>();
  return !isHolidayOn(ymd, calendars.flatMap((c) => (c.holidays || []).map((h) => h.date)));
}

/** The absence alert queued for a child on a day (it keeps the child's attendance record). */
const absenceKey = (studentId: Id, ymd: string) => `absence:${String(studentId)}:${ymd}`;

/**
 * Called after attendance is saved. "absent" today queues an alert for 15 minutes' time (so a
 * mistake can be corrected first); any other mark lets the alert cancel itself. Returns whether a
 * correction can be offered (an absence alert already went today and the child isn't absent now).
 */
export async function onAttendanceMarked(a: { schoolId: Id; studentId: Id; attendanceId: Id; status: string; ymd: string }) {
  const today = lagosDate();
  if (a.status !== "absent") {
    if (a.ymd !== today) return { correctionAvailable: false };
    const sent = await WhatsAppMessage.exists({ kind: "absence", "related.kind": "attendance", group: `absence:${a.ymd}`, students: a.studentId, status: { $in: SENT } });
    const corrected = await WhatsAppMessage.exists({ dedupeKey: `absence-correction:${String(a.studentId)}:${a.ymd}` });
    return { correctionAvailable: !!sent && !corrected };
  }
  // Today only, on school days, when the school and the parent want it
  if (a.ymd !== today || !(await isSchoolDay(a.ymd)) || !(await schoolWants(a.schoolId, "absence"))) return { correctionAvailable: false };
  const p = await parentFor(a.studentId, "absence");
  if (!p) return { correctionAvailable: false };

  const sendAt = new Date(Date.now() + 15 * 60_000);
  const group = `absence:${a.ymd}`;
  await queueOrReopen({
    kind: "absence",
    dedupeKey: absenceKey(a.studentId, a.ymd),
    phone: p.phone,
    template: tpl("absence"),
    school: a.schoolId,
    parent: p.parentId,
    students: [a.studentId],
    sendAt,
    expiresAt: lagosTime(a.ymd, 20), // not after 8pm: a stale absence alert is dropped, not sent tomorrow
    related: { kind: "attendance", id: String(a.attendanceId) },
    group,
  });
  // Brothers and sisters marked absent earlier wait for this one, so they go as one message
  await WhatsAppMessage.updateMany({ status: "queued", kind: "absence", phone: p.phone, group }, { $max: { nextAttemptAt: sendAt } });
  return { correctionAvailable: false };
}

const stillAbsent = async (m: MessageDoc) => (await Attendance.findById(m.related?.id).select("status").lean<{ status?: string } | null>())?.status === "absent";

const absencePrecheck: Precheck = async (msg) => {
  const ymd = (msg.group || "").split(":")[1] || lagosDate();
  if (msg.related?.kind === "absence-correction") {
    if (await stillAbsent(msg)) return { cancel: "The child was marked absent again" };
    await finalise(msg, msg.students.map(String), [cleanParam(await schoolName(msg.school)), joinNames(await firstNames(msg.students)), shortDate(ymd)]);
    return null;
  }
  if (!(await stillAbsent(msg))) return { cancel: "The attendance mark was corrected before sending" };
  const students = await combineSiblings(msg, stillAbsent);
  await finalise(msg, students, [cleanParam(await schoolName(msg.school)), shortDate(ymd), cleanParam(joinNames(await firstNames(students)), 80)]);
  return null;
};

/**
 * Staff send a correction after an absence alert went out and the child turns out to be present.
 * Once per child per day, today only.
 */
export async function sendAbsenceCorrection(a: { schoolId: Id; studentId: Id; ymd: string; actorId: Id }) {
  if (a.ymd !== lagosDate()) return { ok: false as const, message: "Corrections can only be sent on the same day." };
  const own = await WhatsAppMessage.findOne({ dedupeKey: absenceKey(a.studentId, a.ymd), school: a.schoolId }).lean<{ _id: unknown; related?: { id?: string }; combinedInto?: unknown; status: string } | null>();
  if (!own) return { ok: false as const, message: "No WhatsApp absence alert was sent for this child today." };
  // The message that actually went: the child's own, or the brother's or sister's it was folded into
  const sent = await WhatsAppMessage.findOne({ _id: own.combinedInto || own._id, status: { $in: SENT } }).lean<{ phone: string; parent?: unknown } | null>();
  if (!sent) return { ok: false as const, message: "The absence alert for this child wasn't sent, so there's nothing to correct." };
  const status = (await Attendance.findById(own.related?.id).select("status").lean<{ status?: string } | null>())?.status;
  if (status === "absent") return { ok: false as const, message: "The child is still marked absent. Change the mark first." };

  const { created, message } = await enqueue({
    kind: "absence",
    dedupeKey: `absence-correction:${String(a.studentId)}:${a.ymd}`,
    phone: sent.phone,
    template: tpl("absenceCorrection"),
    school: a.schoolId,
    parent: sent.parent,
    students: [a.studentId],
    expiresAt: lagosTime(a.ymd, 20),
    related: { kind: "absence-correction", id: String(own.related?.id) },
    group: `absence-correction:${a.ymd}`,
    createdBy: a.actorId,
  });
  if (!created) return { ok: false as const, message: "A correction was already sent for this child today." };
  await processQueue({ onlyId: String(message._id), limit: 1 });
  const after = await WhatsAppMessage.findById(message._id).select("status skipReason lastError").lean<{ status: string; skipReason?: string; lastError?: { message?: string } } | null>();
  return { ok: true as const, status: after?.status || "queued", reason: after?.skipReason || after?.lastError?.message || "" };
}

// ---------------------------------------------------------------------------------------------
// Report cards
// ---------------------------------------------------------------------------------------------

/** Called when a report card is published. Republishing or editing never sends it again. */
export async function onReportCardPublished(card: { _id: Id; school: Id; student: Id; term?: string; academicYear?: string }) {
  if (!(await schoolWants(card.school, "results"))) return;
  const p = await parentFor(card.student, "results");
  if (!p) return;
  await queueOrReopen({
    kind: "results",
    dedupeKey: `results:${String(card._id)}`,
    phone: p.phone,
    template: tpl("results"),
    school: card.school,
    parent: p.parentId,
    students: [card.student],
    sendAt: new Date(Date.now() + 10 * 60_000), // a few minutes to undo a publish by mistake
    expiresAt: new Date(Date.now() + 3 * 86_400_000),
    related: { kind: "report-card", id: String(card._id) },
    group: `results:${String(card.school)}:${card.term || ""}|${card.academicYear || ""}`,
  });
}

const cardPublished = async (m: MessageDoc) => (await ReportCard.findById(m.related?.id).select("status").lean<{ status?: string } | null>())?.status === "published";

type CardLean = { status?: string; term?: string; academicYear?: string } | null;
const loadCard = (msg: MessageDoc) => ReportCard.findById(msg.related?.id).select("status term academicYear").lean<CardLean>();
const resultsParams = async (msg: MessageDoc, card: CardLean, students: unknown[]) => [
  cleanParam(await schoolName(msg.school)),
  cleanParam(termLabel(card?.term, card?.academicYear)),
  cleanParam(joinNames(await firstNames(students)), 80),
];

const resultsPrecheck: Precheck = async (msg) => {
  const card = await loadCard(msg);
  if (card?.status !== "published") return { cancel: "The report card was unpublished or deleted" };
  const students = await combineSiblings(msg, cardPublished);
  await finalise(msg, students, await resultsParams(msg, card, students));
  return null;
};

// ---------------------------------------------------------------------------------------------
// CBT results (sent when staff close the exam; theory marked later is sent when marking finishes)
// ---------------------------------------------------------------------------------------------

type ExamLike = { _id: Id; school: Id; status?: string; title?: string };

async function queueCbt(exam: ExamLike, attempt: { _id: Id; student: Id }) {
  const p = await parentFor(attempt.student, "cbt");
  if (!p) return;
  await queueOrReopen({
    kind: "cbt",
    dedupeKey: `cbt:${String(exam._id)}:${String(attempt.student)}`,
    phone: p.phone,
    template: tpl("cbt"),
    school: exam.school,
    parent: p.parentId,
    students: [attempt.student],
    sendAt: new Date(Date.now() + 10 * 60_000),
    expiresAt: new Date(Date.now() + 3 * 86_400_000),
    related: { kind: "exam-attempt", id: String(attempt._id) },
    group: `cbt:${String(exam._id)}`,
  });
}

/** Called when staff close an exam: every fully marked attempt gets its alert. */
export async function onExamClosed(exam: ExamLike) {
  if (!(await schoolWants(exam.school, "cbt"))) return 0;
  const attempts = await ExamAttempt.find({ exam: exam._id, status: "graded" }).select("student").lean<{ _id: Id; student: Id }[]>();
  for (const a of attempts) await queueCbt(exam, a);
  return attempts.length;
}

/** Called after marking: an attempt finished after the exam closed gets its alert then. */
export async function onAttemptGraded(exam: ExamLike, attempt: { _id: Id; student: Id; status?: string }) {
  if (exam.status !== "closed" || attempt.status !== "graded") return;
  if (!(await schoolWants(exam.school, "cbt"))) return;
  await queueCbt(exam, attempt);
}

const attemptReady = async (m: MessageDoc) => {
  const a = await ExamAttempt.findById(m.related?.id).select("status exam").lean<{ status?: string; exam?: Id } | null>();
  if (a?.status !== "graded") return false;
  return (await Exam.findById(a.exam).select("status").lean<{ status?: string } | null>())?.status === "closed";
};

async function loadAttempt(msg: MessageDoc) {
  const attempt = await ExamAttempt.findById(msg.related?.id).select("status exam").lean<{ status?: string; exam?: Id } | null>();
  const exam = attempt ? await Exam.findById(attempt.exam).select("status title").lean<{ status?: string; title?: string } | null>() : null;
  return { attempt, exam };
}
const cbtParams = async (msg: MessageDoc, title: string | undefined, students: unknown[]) => [
  cleanParam(await schoolName(msg.school)),
  cleanParam(title || "a CBT exam", 50),
  cleanParam(joinNames(await firstNames(students)), 80),
];

const cbtPrecheck: Precheck = async (msg) => {
  const { attempt, exam } = await loadAttempt(msg);
  if (!attempt || attempt.status !== "graded") return { cancel: "The result is no longer marked" };
  if (exam?.status !== "closed") return { cancel: "The exam was reopened" };
  const students = await combineSiblings(msg, attemptReady);
  await finalise(msg, students, await cbtParams(msg, exam.title, students));
  return null;
};

// ---------------------------------------------------------------------------------------------
// Email fallback: when WhatsApp can't deliver a results alert, the parent gets it by email
// (absence needs none: the attendance email already goes to parents on every mark)
// ---------------------------------------------------------------------------------------------

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export async function emailFallback(msg: MessageDoc, key: TemplateKey, subject: string, buildParams?: (msg: MessageDoc) => Promise<string[]>) {
  const parent = await User.findById(msg.parent).select("email firstName isActive").lean<{ email?: string; firstName?: string; isActive?: boolean } | null>();
  if (!parent?.email || parent.isActive === false) return;
  // The wording is built just before sending; if WhatsApp never got that far, build it now
  // (for this message's own children only: nothing else is folded in)
  let params = msg.bodyParams;
  if (!params?.length) {
    params = buildParams
      ? await buildParams(msg)
      : key === "results"
        ? await resultsParams(msg, await loadCard(msg), msg.students)
        : await cbtParams(msg, (await loadAttempt(msg)).exam?.title, msg.students);
  }
  const text = renderTemplate(key, params);
  const link = `${appUrl()}${TEMPLATES[key].button?.path || "/dashboard/my-children"}`;
  await sendEmailViaBrevo({
    to: parent.email,
    subject,
    htmlContent: `<p>Hello ${esc(parent.firstName || "")},</p><p>${esc(text)}</p><p><a href="${esc(link)}">Open Kiddies Check</a></p>`,
    textContent: `${text}\n\n${link}`,
  });
}

registerPrecheck("absence", absencePrecheck);
registerPrecheck("results", resultsPrecheck);
registerPrecheck("cbt", cbtPrecheck);
registerFallback("results", (msg) => emailFallback(msg, "results", "A new report card is ready on Kiddies Check"));
registerFallback("cbt", (msg) => emailFallback(msg, "cbt", "New results are ready on Kiddies Check"));
