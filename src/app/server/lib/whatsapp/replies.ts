import mongoose from "mongoose";
import Attendance from "@/app/server/models/Attendance";
import Exam from "@/app/server/models/Exam";
import ExamAttempt from "@/app/server/models/ExamAttempt";
import ReportCard from "@/app/server/models/ReportCard";
import School from "@/app/server/models/School";
import Student from "@/app/server/models/Student";
import StudentBill from "@/app/server/models/StudentBill";
import User from "@/app/server/models/User";
import WhatsAppReply from "@/app/server/models/WhatsAppReply";
import WhatsAppSettings from "@/app/server/models/WhatsAppSettings";
import WhatsAppState from "@/app/server/models/WhatsAppState";
import { schoolFeatureLevels } from "@/app/server/lib/schoolFeatures";
import { sendEmailViaBrevo } from "@/app/server/utils/brevoEmailService";
import { setConsent } from "@/app/server/lib/whatsappConsent";
import { consentState } from "@/utils/whatsapp";
import { billOwing, fromMetaNumber, lagosDate, lagosMonthStart, lagosTime, monthKey, onTestList, type InboundMessage } from "@/utils/whatsappDelivery";
import { naira, shortDate, termLabel } from "@/utils/whatsappTemplates";
import {
  DAILY_REPLY_LIMIT,
  FREE_REPLIES_PER_MONTH,
  FREE_REPLIES_STOP_AT,
  FREE_REPLIES_WARN_AT,
  REPLY_WINDOW_MS,
  attendanceText,
  contactText,
  feesText,
  menuText,
  notEnabledText,
  optedOutText,
  replyIntent,
  resultsText,
  unmatchedText,
  type ReplyIntent,
} from "@/utils/whatsappReplies";
import { whatsappConfig } from "./config";
import { getProvider, getState } from "./queue";

/**
 * Free replies: a parent messages Kiddies Check on WhatsApp and gets an answer straight away, as a
 * normal text message inside Meta's 24-hour window (no template, so no charge within Meta's free
 * monthly allowance).
 *
 * Who gets child details: the sender's number must match exactly one active parent account, and
 * that parent must have agreed to WhatsApp for that same number (so they confirmed it is theirs).
 * Otherwise no child details are shared. Only the parent's own children, only at schools that turned
 * WhatsApp on, and never scores or grades.
 */

type Id = mongoose.Types.ObjectId | string;
type ParentLean = { _id: Id; firstName?: string; whatsapp?: Parameters<typeof consentState>[0] & { phone?: string | null; consent?: { phone?: string | null; status?: string | null } | null }; isActive?: boolean; accountStatus?: string };

const COUNTED = ["sent", "delivered", "read", "unknown"];
const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL || process.env.FRONTEND_URL || "https://kiddiescheck.org").replace(/\/$/, "");
const childrenLink = () => `${appUrl()}/dashboard/my-children`;

/** Free replies sent this month across the whole platform (they share Meta's allowance). */
export async function freeRepliesThisMonth(now = new Date()) {
  return WhatsAppReply.countDocuments({ status: { $in: COUNTED }, sentAt: { $gte: lagosMonthStart(now) } });
}

/**
 * Tells platform admins by email once a month when free replies pass 800, and once
 * when they stop at 950. Claimed on the state document, so it goes once.
 */
export async function noticeFreeReplies(used: number, now = new Date()) {
  const stopped = used >= FREE_REPLIES_STOP_AT;
  if (!stopped && used < FREE_REPLIES_WARN_AT) return false;
  const month = monthKey(now);
  const field = stopped ? "repliesStoppedFor" : "repliesWarnedFor";
  await getState(); // makes sure the document exists
  const claimed = await WhatsAppState.updateOne({ key: "global", [field]: { $ne: month } }, { $set: { [field]: month } });
  if (!claimed.modifiedCount) return false;
  try {
    const admins = await User.find({ role: "admin", isActive: { $ne: false } }).select("email").lean<{ email?: string }[]>();
    const to = [...new Set(admins.map((a) => a.email || "").filter(Boolean))];
    if (!to.length) return true;
    const text = stopped
      ? `Kiddies Check has sent ${used} free WhatsApp replies this month and has stopped replying, to stay inside Meta's ${FREE_REPLIES_PER_MONTH} free replies. Replies start again next month. Parents still get everything by email and in their inbox.`
      : `Kiddies Check has sent ${used} free WhatsApp replies this month. Replies stop at ${FREE_REPLIES_STOP_AT}, to stay inside Meta's ${FREE_REPLIES_PER_MONTH} free replies.`;
    await sendEmailViaBrevo({
      to,
      subject: stopped ? "WhatsApp: free replies stopped for this month" : `WhatsApp: ${FREE_REPLIES_WARN_AT} free replies used this month`,
      htmlContent: `<p>${text}</p><p>Open Dashboard &gt; WhatsApp Admin in Kiddies Check to see this month's replies.</p>`,
      textContent: text,
    });
  } catch (error) {
    console.error("[WhatsApp free replies notice failed]", (error as Error)?.message);
  }
  return true;
}

/** This month's free replies for the admin page: how many, what parents asked, and why some got none. */
export async function freeRepliesSummary(now = new Date()) {
  const since = lagosMonthStart(now);
  const [used, byIntent, skipped] = await Promise.all([
    freeRepliesThisMonth(now),
    WhatsAppReply.aggregate<{ _id: string; n: number }>([{ $match: { status: { $in: COUNTED }, sentAt: { $gte: since } } }, { $group: { _id: "$intent", n: { $sum: 1 } } }]),
    WhatsAppReply.aggregate<{ _id: string; n: number }>([
      { $match: { status: "skipped", createdAt: { $gte: since } } },
      { $group: { _id: "$skipReason", n: { $sum: 1 } } },
      { $sort: { n: -1 } },
      { $limit: 6 },
    ]),
  ]);
  return {
    month: monthKey(now),
    used,
    freePerMonth: FREE_REPLIES_PER_MONTH,
    warnAt: FREE_REPLIES_WARN_AT,
    stopAt: FREE_REPLIES_STOP_AT,
    warn: used >= FREE_REPLIES_WARN_AT,
    stopped: used >= FREE_REPLIES_STOP_AT,
    byIntent: Object.fromEntries(byIntent.map((r) => [r._id || "other", r.n])),
    skipped: skipped.map((r) => ({ reason: r._id || "Not answered", n: r.n })),
  };
}

/** Replies already sent to this number today (Lagos day). */
const repliesToday = (phone: string, now: Date) => WhatsAppReply.countDocuments({ phone, status: { $in: COUNTED }, sentAt: { $gte: lagosTime(lagosDate(now), 0) } });

/** Parent accounts on this number (active ones only). */
async function accountsFor(phone: string) {
  return User.find({ role: "parent", "whatsapp.phone": phone, isActive: { $ne: false }, accountStatus: { $ne: "deleted" } })
    .select("firstName whatsapp isActive accountStatus")
    .limit(3)
    .lean<ParentLean[]>();
}

/** The parent's children, at schools that turned WhatsApp on (and haven't had it switched off in School Features). */
async function childrenOf(parentId: Id) {
  const kids = await Student.find({ parent: parentId, isActive: { $ne: false } })
    .select("firstName school")
    .lean<{ _id: Id; firstName?: string; school?: Id }[]>();
  const schoolIds = [...new Set(kids.map((k) => String(k.school)).filter(Boolean))];
  const [schools, settings] = await Promise.all([
    School.find({ _id: { $in: schoolIds } }).select("name phone email").lean<{ _id: Id; name?: string; phone?: string; email?: string }[]>(),
    WhatsAppSettings.find({ school: { $in: schoolIds }, enabled: true }).select("school").lean<{ school: Id }[]>(),
  ]);
  const enabled = new Set(settings.map((s) => String(s.school)));
  for (const id of schoolIds) if (enabled.has(id) && (await schoolFeatureLevels(id))["whatsapp-alerts"] === "off") enabled.delete(id);
  const schoolOf = new Map(schools.map((s) => [String(s._id), s]));
  return {
    all: kids,
    allSchoolNames: schools.map((s) => s.name || "").filter(Boolean),
    kids: kids.filter((k) => enabled.has(String(k.school))),
    schools: schools.filter((s) => enabled.has(String(s._id))),
    schoolOf,
  };
}

type Family = Awaited<ReturnType<typeof childrenOf>>;
const nameOf = (k: { firstName?: string }) => k.firstName || "Your child";

async function attendanceAnswer(f: Family, now: Date) {
  const ymd = lagosDate(now);
  // Attendance dates are saved as midnight (UTC on the server, or Lagos): both fall in this window
  const from = new Date(Date.parse(`${ymd}T00:00:00Z`) - 3 * 3_600_000);
  const to = new Date(Date.parse(`${ymd}T00:00:00Z`) + 12 * 3_600_000);
  const marks = await Attendance.find({ student: { $in: f.kids.map((k) => k._id) }, date: { $gte: from, $lt: to } })
    .select("student status")
    .lean<{ student: Id; status?: string }[]>();
  const statusOf = new Map(marks.map((m) => [String(m.student), m.status || null]));
  const { isSchoolDay } = await import("./alerts");
  const schoolDay = await isSchoolDay(ymd);
  return attendanceText(
    shortDate(ymd),
    f.kids.map((k) => ({ child: nameOf(k), school: f.schoolOf.get(String(k.school))?.name || "", status: statusOf.get(String(k._id)) || null })),
    schoolDay
  );
}

async function feesAnswer(f: Family) {
  const bills = await StudentBill.find({ student: { $in: f.kids.map((k) => k._id) }, status: { $in: ["unpaid", "partial"] }, balance: { $gt: 0 } })
    .select("student term academicSession balance status waived dueDate")
    .sort({ dueDate: 1 })
    .lean<{ student: Id; term?: string; academicSession?: string; balance?: number; status?: string; waived?: boolean; dueDate?: Date | null }[]>();
  const kidName = new Map(f.kids.map((k) => [String(k._id), nameOf(k)]));
  const rows = bills.filter(billOwing).map((b) => ({
    child: kidName.get(String(b.student)) || "Your child",
    term: termLabel(b.term, b.academicSession),
    balance: naira(b.balance),
    due: b.dueDate ? shortDate(lagosDate(b.dueDate)) : null,
  }));
  return feesText(rows, f.kids.map(nameOf), childrenLink());
}

async function resultsAnswer(f: Family, now: Date) {
  const ids = f.kids.map((k) => k._id);
  const kidName = new Map(f.kids.map((k) => [String(k._id), nameOf(k)]));
  const since = new Date(now.getTime() - 60 * 86_400_000);
  const [cards, attempts] = await Promise.all([
    ReportCard.find({ student: { $in: ids }, status: "published" }).sort({ updatedAt: -1 }).select("student term academicYear").limit(20).lean<{ student: Id; term?: string; academicYear?: string }[]>(),
    ExamAttempt.find({ student: { $in: ids }, status: "graded", updatedAt: { $gte: since } }).sort({ updatedAt: -1 }).select("student exam").limit(30).lean<{ student: Id; exam: Id }[]>(),
  ]);
  const rows: { child: string; what: string }[] = [];
  // The latest report card per child
  const seen = new Set<string>();
  for (const c of cards) {
    if (seen.has(String(c.student))) continue;
    seen.add(String(c.student));
    rows.push({ child: kidName.get(String(c.student)) || "Your child", what: `${termLabel(c.term, c.academicYear)} report card` });
  }
  // CBT results released in the last 60 days (the exam is closed), never the score
  const exams = await Exam.find({ _id: { $in: attempts.map((a) => a.exam) }, status: "closed" }).select("title").lean<{ _id: Id; title?: string }[]>();
  const examTitle = new Map(exams.map((e) => [String(e._id), e.title || "CBT exam"]));
  let cbt = 0;
  for (const a of attempts) {
    const title = examTitle.get(String(a.exam));
    if (!title || cbt >= 5) continue;
    rows.push({ child: kidName.get(String(a.student)) || "Your child", what: `CBT results: ${title.slice(0, 50)}` });
    cbt++;
  }
  return resultsText(rows, childrenLink());
}

const contactAnswer = (f: Family) => contactText(f.schools.map((s) => ({ school: s.name || "Your school", phone: s.phone, email: s.email })));

/** Decides what to say to this message. Returns the intent recorded and the text (or why not to reply). */
async function compose(m: InboundMessage, phone: string, now: Date): Promise<{ intent: string; parent?: Id; text?: string; skip?: string }> {
  const asked: ReplyIntent = replyIntent(m.text);
  const accounts = await accountsFor(phone);
  // Not exactly one parent account on this number: no child details
  if (accounts.length !== 1) return { intent: accounts.length ? "ambiguous" : "unmatched", text: unmatchedText(appUrl()) };
  const parent = accounts[0];
  const wa = parent.whatsapp;
  const state = consentState(wa);

  if (!state.active) {
    // START turns WhatsApp back on, but only for the number the parent had agreed to before
    if (asked === "start" && wa?.consent?.status === "withdrawn" && wa.consent.phone === phone) {
      const doc = await User.findById(parent._id);
      if (doc) await setConsent(doc, { status: "granted", source: "start-reply", wording: "Replied START on WhatsApp" }, doc);
      const after = await User.findById(parent._id).select("firstName whatsapp").lean<ParentLean | null>();
      if (!consentState(after?.whatsapp).active) return { intent: "start", parent: parent._id, text: unmatchedText(appUrl()) };
      const f = await childrenOf(parent._id);
      return { intent: "start", parent: parent._id, text: `WhatsApp messages are back on. ${menuText(parent.firstName || "", f.schools.map((s) => s.name || ""))}` };
    }
    if (wa?.consent?.status === "withdrawn" && wa.consent.phone === phone) return { intent: "opted-out", parent: parent._id, text: optedOutText() };
    return { intent: "unmatched", text: unmatchedText(appUrl()) };
  }

  const f = await childrenOf(parent._id);
  if (!f.kids.length) return { intent: "not-enabled", parent: parent._id, text: notEnabledText(f.allSchoolNames) };
  const schoolNames = f.schools.map((s) => s.name || "");
  switch (asked) {
    case "attendance":
      return { intent: asked, parent: parent._id, text: await attendanceAnswer(f, now) };
    case "fees":
      return { intent: asked, parent: parent._id, text: await feesAnswer(f) };
    case "results":
      return { intent: asked, parent: parent._id, text: await resultsAnswer(f, now) };
    case "contact":
      return { intent: asked, parent: parent._id, text: contactAnswer(f) };
    default:
      return { intent: asked === "start" ? "menu" : asked, parent: parent._id, text: menuText(parent.firstName || "", schoolNames) };
  }
}

/**
 * Answers one incoming message (not STOP: that is handled before this). Safe to call twice for
 * the same message: the reply record is unique per incoming message id, so only the first call replies.
 */
export async function handleInbound(m: InboundMessage, now = new Date()) {
  const phone = m.from ? fromMetaNumber(m.from) : null;
  if (!phone || !m.id) return { status: "ignored" as const };

  // Claim this message first: a repeated webhook stops here
  let record;
  try {
    record = await WhatsAppReply.create({ inboundId: m.id, phone, intent: "pending", inboundText: String(m.text || "").slice(0, 100), receivedAt: m.at || now, status: "skipped", skipReason: "Not answered yet" });
  } catch (error) {
    if ((error as { code?: number })?.code === 11000) return { status: "duplicate" as const };
    throw error;
  }
  const skip = async (reason: string, intent = "none") => {
    await WhatsAppReply.updateOne({ _id: record._id }, { $set: { status: "skipped", skipReason: reason, intent } });
    return { status: "skipped" as const, reason };
  };

  const cfg = whatsappConfig();
  if ((await getState()).emergencyStop) return skip("Emergency stop is on");
  // Meta only allows a normal reply within 24 hours of the parent's message
  if (m.at && now.getTime() - m.at.getTime() > REPLY_WINDOW_MS) return skip("More than 24 hours since the parent's message");
  if (cfg.mode === "test" && !onTestList(phone, cfg.testNumbers)) return skip("Test mode: this number isn't on the approved test list");
  if ((await repliesToday(phone, now)) >= DAILY_REPLY_LIMIT) return skip(`Daily limit of ${DAILY_REPLY_LIMIT} replies reached for this number`);
  const usedThisMonth = await freeRepliesThisMonth(now);
  if (usedThisMonth >= FREE_REPLIES_STOP_AT) {
    await noticeFreeReplies(usedThisMonth, now);
    return skip(`Free replies for this month are used up (stopped at ${FREE_REPLIES_STOP_AT})`);
  }

  const c = await compose(m, phone, now);
  await WhatsAppReply.updateOne({ _id: record._id }, { $set: { intent: c.intent, ...(c.parent ? { parent: c.parent } : {}) } });
  if (!c.text) return skip(c.skip || "Nothing to say", c.intent);

  const r = await getProvider(cfg).sendText({ to: phone, body: c.text });
  const at = new Date();
  if (r.ok && "id" in r) {
    await WhatsAppReply.updateOne({ _id: record._id }, { $set: { status: "sent", waMessageId: r.id, sentAt: at }, $unset: { skipReason: "" } });
    if (usedThisMonth + 1 >= FREE_REPLIES_WARN_AT) await noticeFreeReplies(await freeRepliesThisMonth(now), now);
    return { status: "sent" as const, intent: c.intent };
  }
  const fail = r as { kind: string; code: number | null; message: string };
  // A timeout may have gone: count it (it may use the allowance) and never resend
  const status = fail.kind === "unknown" ? "unknown" : "failed";
  await WhatsAppReply.updateOne({ _id: record._id }, { $set: { status, lastError: { code: fail.code ?? undefined, kind: fail.kind, message: fail.message }, ...(status === "unknown" ? { sentAt: at } : {}) }, $unset: { skipReason: "" } });
  if (fail.kind === "auth" || fail.kind === "config") await WhatsAppState.updateOne({ key: "global" }, { $set: { authError: { message: fail.message, at } } }, { upsert: true });
  return { status, intent: c.intent };
}

/** Delivery and read ticks for a reply (they come through the same webhook as alerts). */
export async function applyReplyStatus(waMessageId: string, status: string, at: Date | null) {
  const set: Record<string, unknown> = {};
  const when = at || new Date();
  if (status === "delivered") Object.assign(set, { status: "delivered", deliveredAt: when });
  else if (status === "read") Object.assign(set, { status: "read", readAt: when });
  else if (status === "failed") Object.assign(set, { status: "failed" });
  else return !!(await WhatsAppReply.exists({ waMessageId }));
  // Never step back (a late "delivered" after "read")
  const order = ["sent", "delivered", "read"];
  const doc = await WhatsAppReply.findOne({ waMessageId }).select("status").lean<{ status: string } | null>();
  if (!doc) return false;
  if (status !== "failed" && order.indexOf(doc.status) >= order.indexOf(status)) return true;
  await WhatsAppReply.updateOne({ waMessageId }, { $set: set });
  return true;
}
