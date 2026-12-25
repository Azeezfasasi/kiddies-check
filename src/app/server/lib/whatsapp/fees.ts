import StudentBill from "@/app/server/models/StudentBill";
import WhatsAppMessage from "@/app/server/models/WhatsAppMessage";
import WhatsAppSettings from "@/app/server/models/WhatsAppSettings";
import { DEFAULT_FEE_OFFSETS } from "@/utils/whatsapp";
import { addDays, billOwing, feeDueDatesFor, inQuietHours, lagosDate, lagosTime } from "@/utils/whatsappDelivery";
import { cleanParam, joinNames, naira, shortDate, termLabel } from "@/utils/whatsappTemplates";
import { registerFallback, registerPrecheck, type Precheck } from "./queue";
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
    shortDate(due),
  ];
}

const loadBill = (msg: MessageDoc) => StudentBill.findById(msg.related?.id).select(BILL_FIELDS).lean<BillLean | null>();

const feesPrecheck: Precheck = async (msg) => {
  const bill = await loadBill(msg);
  if (!billOwing(bill)) return { cancel: "The bill was paid, waived or carried forward" };
  const { due, day } = groupParts(msg.group);
  if (!bill!.dueDate || lagosDate(bill!.dueDate) !== due) return { cancel: "The bill's due date changed" };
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

registerPrecheck("fees", feesPrecheck);
registerFallback("fees", async (msg) => {
  const bill = await loadBill(msg);
  if (!billOwing(bill)) return; // paid in the meantime: no reminder at all
  const { due } = groupParts(msg.group);
  await emailFallback(msg, "fees", "A school fees reminder from Kiddies Check", (m) => feeParams(m, bill!, m.students, due));
});
