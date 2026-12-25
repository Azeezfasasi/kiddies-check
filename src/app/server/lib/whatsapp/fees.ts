import StudentBill from "@/app/server/models/StudentBill";
import Student from "@/app/server/models/Student";
import User from "@/app/server/models/User";
import WhatsAppMessage from "@/app/server/models/WhatsAppMessage";
import WhatsAppSettings from "@/app/server/models/WhatsAppSettings";
import { DEFAULT_FEE_OFFSETS, consentState, wantsAlert } from "@/utils/whatsapp";
import { addDays, billOwing, feeDueDatesFor, inQuietHours, lagosDate, lagosTime } from "@/utils/whatsappDelivery";
import { cleanParam, joinNames, naira, shortDate, termLabel } from "@/utils/whatsappTemplates";
import { getState, registerFallback, registerPrecheck, type Precheck } from "./queue";
import { whatsappConfig } from "./config";
import { monthlyUsage } from "./usage";
import {
  SENT,
  combineSiblings,
  emailFallback,
  finalise,
  firstNames,
  parentFor,
  queueOrReopen,
  schoolName,
  schoolWants,
  tpl,
  type Id,
  type MessageDoc,
} from "./alerts";

/**
 * Fee reminders on the days the school chose around the due date (e.g. 7 days before, on the day,
 * 7 days after). Planned once a day per school from 7am Lagos time; each bill is checked again
 * just before sending, so a bill paid or waived in the meantime gets no reminder. At most one fee
 * reminder per child per week. Brothers' and sisters' bills for the same term and due date go as
 * one message with the total balance.
 */

type BillLean = {
  _id: Id;
  student: Id;
  school?: Id;
  dueDate?: Date | null;
  term?: string;
  academicSession?: string;
  balance?: number;
  status?: string;
  waived?: boolean;
};
const BILL_FIELDS = "student school dueDate term academicSession balance status waived";

/** A fee reminder went to any of these children in the last 7 days (counting today as day 1). */
async function remindedThisWeek(students: unknown[], today: string, exclude?: unknown) {
  return !!(await WhatsAppMessage.exists({
    kind: "fees",
    students: { $in: students },
    status: { $in: SENT },
    sentAt: { $gte: lagosTime(addDays(today, -6), 0) },
    ...(exclude ? { _id: { $ne: exclude } } : {}),
  }));
}

/** group = "fees:<session>|<term>:<due date>:<day planned>" */
const groupParts = (group?: string | null) => {
  const [, , due, day] = (group || "").split(":");
  return { due: due || "", day: day || lagosDate() };
};

/** The wording: the total still owed on these children's bills for the same term. */
async function feeParams(msg: MessageDoc, bill: BillLean, students: unknown[], due: string) {
  const bills = await StudentBill.find({ student: { $in: students }, academicSession: bill.academicSession, term: bill.term })
    .select("balance status waived")
    .lean<BillLean[]>();
  const total = bills.filter(billOwing).reduce((sum, b) => sum + (Number(b.balance) || 0), 0);
  return [
    cleanParam(await schoolName(msg.school)),
    cleanParam(termLabel(bill.term, bill.academicSession)),
    cleanParam(joinNames(await firstNames(students)), 80),
    naira(total),
    due === "none" ? "not set" : shortDate(due),
  ];
}

const loadBill = (msg: MessageDoc) => StudentBill.findById(msg.related?.id).select(BILL_FIELDS).lean<BillLean | null>();

const feesPrecheck: Precheck = async (msg) => {
  const bill = await loadBill(msg);
  if (!billOwing(bill)) return { cancel: "The bill was paid, waived or carried forward" };
  const { due, day } = groupParts(msg.group);
  const dueNow = bill!.dueDate ? lagosDate(bill!.dueDate) : "none";
  if (dueNow !== due) return { cancel: "The bill's due date changed" };
  if (await remindedThisWeek(msg.students, day, msg._id)) return { skip: "A fee reminder already went for this child this week" };

  const students = await combineSiblings(msg, async (sib) => {
    const b = await loadBill(sib);
    return billOwing(b) && !(await remindedThisWeek(sib.students, day, sib._id));
  });
  await finalise(msg, students, await feeParams(msg, bill!, students, due));
  return null;
};

/** Queues today's reminders for one school. */
async function planSchool(schoolId: Id, offsets: number[], today: string, now: Date) {
  const targets = feeDueDatesFor(today, offsets);
  const ranges = [...targets.keys()].map((ymd) => ({ dueDate: { $gte: lagosTime(ymd, 0), $lt: lagosTime(addDays(ymd, 1), 0) } }));
  const bills = await StudentBill.find({
    school: schoolId,
    status: { $in: ["unpaid", "partial"] },
    balance: { $gt: 0 },
    waived: { $ne: true },
    $or: ranges,
  })
    .select(BILL_FIELDS)
    .lean<BillLean[]>();

  let queued = 0;
  let skipped = 0;
  for (const bill of bills) {
    if (!billOwing(bill) || !bill.dueDate) continue;
    const p = await parentFor(bill.student, "fees");
    // Linked parent who agreed, and the child is still at this school
    if (!p || String(p.student.school) !== String(schoolId)) {
      skipped++;
      continue;
    }
    if (await remindedThisWeek([bill.student], today)) {
      skipped++;
      continue;
    }
    const due = lagosDate(bill.dueDate);
    const { state } = await queueOrReopen({
      kind: "fees",
      dedupeKey: `fees:${String(bill._id)}:${today}`,
      phone: p.phone,
      template: tpl("fees"),
      school: schoolId,
      parent: p.parentId,
      students: [bill.student],
      sendAt: now,
      expiresAt: lagosTime(today, 20),
      related: { kind: "bill", id: String(bill._id) },
      group: `fees:${bill.academicSession}|${bill.term}:${due}:${today}`,
    });
    if (state !== "already-sent") queued++;
  }
  return { bills: bills.length, queued, skipped };
}

/**
 * Plans today's fee reminders for every school that hasn't been planned yet today. Safe to call
 * often (every queue run): each school is planned once a day, and each reminder has its own key.
 * Saving the WhatsApp settings clears the day's mark, so a change takes effect the same day.
 */
export async function planFeeReminders({ now = new Date(), timeBudgetMs = 10_000 }: { now?: Date; timeBudgetMs?: number } = {}) {
  const summary = { schools: 0, queued: 0, skipped: 0 };
  if (inQuietHours(now)) return summary;
  const today = lagosDate(now);
  const started = Date.now();
  const due = await WhatsAppSettings.find({ enabled: true, "alerts.fees.on": true, feesPlannedOn: { $ne: today } })
    .select("school feeOffsets")
    .limit(200)
    .lean<{ _id: Id; school: Id; feeOffsets?: number[] }[]>();
  for (const st of due) {
    if (Date.now() - started > timeBudgetMs) break;
    if (!(await schoolWants(st.school, "fees"))) continue; // e.g. switched off in School Features
    const r = await planSchool(st.school, st.feeOffsets?.length ? st.feeOffsets : DEFAULT_FEE_OFFSETS, today, now);
    await WhatsAppSettings.updateOne({ _id: st._id }, { $set: { feesPlannedOn: today } });
    summary.schools++;
    summary.queued += r.queued;
    summary.skipped += r.skipped;
  }
  return summary;
}

// ---------------------------------------------------------------------------------------------
// Bulk reminders sent by staff from Billing (with a preview of who gets one and the cost first)
// ---------------------------------------------------------------------------------------------

export const SKIP_REASONS = {
  notOwing: "Not owing",
  noParent: "No linked parent account",
  noConsent: "Parent hasn't agreed to WhatsApp alerts",
  turnedOff: "Parent turned fee reminders off",
  thisWeek: "Already had a fee reminder this week",
  queuedToday: "Already has a WhatsApp reminder today",
} as const;

type Planned = { bill: BillLean; parentId: Id; phone: string; group: string; key: string };

/**
 * Who would get a WhatsApp fee reminder for these bills, who wouldn't and why, how many messages
 * that is (brothers and sisters share one) and the estimated cost against this month's limit.
 */
export async function checkFeeReminders(schoolId: Id, billIds: unknown[], now = new Date()) {
  const today = lagosDate(now);
  const cfg = whatsappConfig();
  const [state, wants, usage] = await Promise.all([getState(), schoolWants(schoolId, "fees"), monthlyUsage(schoolId, now)]);
  const freeMode = cfg.costMode === "free";
  const blocked = freeMode
    ? "Kiddies Check is on WhatsApp's free plan, so reminders go by email only."
    : state.emergencyStop
    ? "WhatsApp sending is paused for the whole platform right now."
    : !wants
      ? "Fee reminders on WhatsApp are switched off for your school. A school leader can turn them on in WhatsApp Alerts."
      : null;

  const bills = await StudentBill.find({ _id: { $in: billIds }, school: schoolId }).select(BILL_FIELDS).lean<BillLean[]>();
  const students = await Student.find({ _id: { $in: bills.map((b) => b.student) } }).select("parent school isActive").lean<{ _id: Id; parent?: Id; school?: Id; isActive?: boolean }[]>();
  const studentById = new Map(students.map((s) => [String(s._id), s]));
  const parents = await User.find({ _id: { $in: students.map((s) => s.parent).filter(Boolean) } })
    .select("whatsapp isActive accountStatus")
    .lean<{ _id: Id; whatsapp?: Parameters<typeof consentState>[0]; isActive?: boolean; accountStatus?: string }[]>();
  const parentById = new Map(parents.map((p) => [String(p._id), p]));

  const skipped: Record<string, number> = {};
  const skip = (reason: string) => void (skipped[reason] = (skipped[reason] || 0) + 1);
  const planned: Planned[] = [];
  for (const bill of bills) {
    if (!billOwing(bill)) {
      skip(SKIP_REASONS.notOwing);
      continue;
    }
    const student = studentById.get(String(bill.student));
    const parent = student?.parent && student.isActive !== false && String(student.school) === String(schoolId) ? parentById.get(String(student.parent)) : undefined;
    if (!parent || parent.isActive === false || parent.accountStatus === "deleted") {
      skip(SKIP_REASONS.noParent);
      continue;
    }
    if (!consentState(parent.whatsapp).active) {
      skip(SKIP_REASONS.noConsent);
      continue;
    }
    if (!wantsAlert(parent.whatsapp, "fees")) {
      skip(SKIP_REASONS.turnedOff);
      continue;
    }
    if (await remindedThisWeek([bill.student], today)) {
      skip(SKIP_REASONS.thisWeek);
      continue;
    }
    const key = `fees:${String(bill._id)}:${today}`;
    if (await WhatsAppMessage.exists({ dedupeKey: key, status: { $nin: ["cancelled", "skipped"] } })) {
      skip(SKIP_REASONS.queuedToday);
      continue;
    }
    const due = bill.dueDate ? lagosDate(bill.dueDate) : "none";
    planned.push({ bill, parentId: parent._id, phone: parent.whatsapp!.phone as string, group: `fees:${bill.academicSession}|${bill.term}:${due}:${today}`, key });
  }

  // Brothers and sisters for the same number, term and due date share one message
  const messages = new Set(planned.map((p) => `${p.phone}|${p.group}`)).size;
  const overLimit = Math.max(0, messages - usage.left);
  return {
    blocked,
    freeMode,
    bills: bills.length,
    children: planned.length,
    messages,
    recipients: new Set(planned.map((p) => p.phone)).size,
    skipped,
    overLimit,
    estimatedCost: Math.round((messages - overLimit) * cfg.costPerMessage * 100) / 100,
    costPerMessage: cfg.costPerMessage,
    usage,
    quietHours: inQuietHours(now),
    planned,
  };
}

/** Queues the reminders the check allows. Returns the same summary (without the plan). */
export async function queueFeeReminders(schoolId: Id, billIds: unknown[], actorId: Id, now = new Date()) {
  const check = await checkFeeReminders(schoolId, billIds, now);
  const { planned, ...summary } = check;
  if (check.blocked) return { ...summary, queued: 0 };
  const today = lagosDate(now);
  // After 8pm a reminder waits for the morning, so it may go until 8pm tomorrow
  const expiresAt = now >= lagosTime(today, 20) ? lagosTime(addDays(today, 1), 20) : lagosTime(today, 20);
  let queued = 0;
  for (const p of planned) {
    const { state } = await queueOrReopen({
      kind: "fees",
      dedupeKey: p.key,
      phone: p.phone,
      template: tpl("fees"),
      school: schoolId,
      parent: p.parentId,
      students: [p.bill.student],
      sendAt: now,
      expiresAt,
      related: { kind: "bill", id: String(p.bill._id) },
      group: p.group,
      createdBy: actorId,
    });
    if (state !== "already-sent") queued++;
  }
  return { ...summary, queued };
}

registerPrecheck("fees", feesPrecheck);
registerFallback("fees", async (msg) => {
  const bill = await loadBill(msg);
  if (!billOwing(bill)) return; // paid in the meantime: no reminder at all
  const { due } = groupParts(msg.group);
  await emailFallback(msg, "fees", "A school fees reminder from Kiddies Check", (m) => feeParams(m, bill!, m.students, due));
});
