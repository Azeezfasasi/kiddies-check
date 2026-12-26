import PushPlan from "@/app/server/models/PushPlan";
import Student from "@/app/server/models/Student";
import StudentBill from "@/app/server/models/StudentBill";
import User from "@/app/server/models/User";
import UserNotification from "@/app/server/models/UserNotification";
import WhatsAppSettings from "@/app/server/models/WhatsAppSettings";
import { notifyEach } from "@/app/server/lib/push/fanout";
import { DEFAULT_FEE_OFFSETS } from "@/utils/whatsapp";
import { addDays, billOwing, feeDueDatesFor, inQuietHours, lagosDate, lagosTime } from "@/utils/whatsappDelivery";
import { childLink, feeAlertText } from "@/utils/pushAlerts";

/**
 * School fee reminders under the parent's bell and on their phone. They don't need WhatsApp.
 *
 *   automatic   on the school's reminder days around the due date (the WhatsApp Alerts setting,
 *               by default 7 days before, on the day and 7 days after), from 7am, at most one
 *               fee reminder per parent per school per week
 *   from Billing when staff send bulk reminders (the email goes as before)
 *
 * Never the amount. One notification per parent per school per day: brothers' and sisters' bills
 * go together. A bill paid, waived or carried forward gets nothing.
 */

type Id = unknown;
type BillLean = { _id: Id; student: Id; school?: Id; dueDate?: Date | null; status?: string; balance?: number; waived?: boolean };
const BILL_FIELDS = "student school dueDate status balance waived";

/** Tells each parent about their children's bills. weekly: skip parents reminded in the last 7 days. */
async function notifyBills(bills: BillLean[], o: { today: string; weekly: boolean; started?: number; timeBudgetMs?: number }) {
  const owing = bills.filter(billOwing);
  const students = await Student.find({ _id: { $in: owing.map((b) => b.student) } })
    .select("parent school isActive firstName")
    .lean<{ _id: Id; parent?: Id; school?: Id; isActive?: boolean; firstName?: string }[]>();
  const studentById = new Map(students.map((s) => [String(s._id), s]));
  const parents = await User.find({ _id: { $in: students.map((s) => s.parent).filter(Boolean) }, isActive: { $ne: false }, accountStatus: { $nin: ["deleted", "suspended"] } })
    .select("_id")
    .lean<{ _id: Id }[]>();
  const activeParents = new Set(parents.map((p) => String(p._id)));

  // school -> parent -> { children, due dates }
  const bySchool = new Map<string, Map<string, { kids: Map<string, string>; dues: string[] }>>();
  let skipped = 0;
  for (const bill of owing) {
    const s = studentById.get(String(bill.student));
    // A linked, active parent, and the child is still at the school that billed them
    if (!s?.parent || s.isActive === false || String(s.school) !== String(bill.school) || !activeParents.has(String(s.parent))) {
      skipped++;
      continue;
    }
    const school = String(bill.school);
    if (!bySchool.has(school)) bySchool.set(school, new Map());
    const families = bySchool.get(school)!;
    const parent = String(s.parent);
    if (!families.has(parent)) families.set(parent, { kids: new Map(), dues: [] });
    const f = families.get(parent)!;
    f.kids.set(String(s._id), s.firstName || "");
    f.dues.push(bill.dueDate ? lagosDate(bill.dueDate) : "");
  }

  // Waiting overnight is fine, but a reminder is no use after tomorrow evening
  const expiresAt = lagosTime(addDays(o.today, 1), 20);
  const weekStart = lagosTime(addDays(o.today, -6), 0);
  const summary = { schools: 0, parents: 0, skipped, recent: 0, outcome: {} as Record<string, number>, finished: true };
  for (const [school, families] of bySchool) {
    if (o.timeBudgetMs && o.started && Date.now() - o.started > o.timeBudgetMs) {
      summary.finished = false;
      break;
    }
    let ids = [...families.keys()];
    if (o.weekly) {
      const recent = await UserNotification.distinct("user", { user: { $in: ids }, school, kind: "fees", createdAt: { $gte: weekStart } });
      const told = new Set(recent.map(String));
      summary.recent += ids.filter((id) => told.has(id)).length;
      ids = ids.filter((id) => !told.has(id));
    }
    const r = await notifyEach(
      ids,
      (parentId) => {
        const f = families.get(parentId)!;
        const { title, body } = feeAlertText([...f.kids.values()], f.dues, o.today);
        return { kind: "fees", key: `fees:${school}:${o.today}`, title, body, url: childLink([...f.kids.keys()], "fees"), school, expiresAt };
      },
      "Push fee reminder"
    );
    summary.schools++;
    summary.parents += ids.length;
    for (const [k, v] of Object.entries(r.outcome)) summary.outcome[k] = (summary.outcome[k] || 0) + v;
  }
  return summary;
}

/**
 * Today's automatic fee reminders, for every school, once a day from 7am. Safe to call on every
 * queue run: it does nothing once today's are done.
 */
export async function planFeePushes({ now = new Date(), timeBudgetMs = 8_000 }: { now?: Date; timeBudgetMs?: number } = {}) {
  if (inQuietHours(now)) return { skipped: "quiet hours" };
  const today = lagosDate(now);
  const planKey = `fees:${today}`;
  if (await PushPlan.exists({ key: planKey })) return { skipped: "done today" };
  const started = Date.now();

  // Each school's reminder days (WhatsApp Alerts settings), or the default -7 / 0 / +7
  const custom = await WhatsAppSettings.find({ "feeOffsets.0": { $exists: true } }).select("school feeOffsets").lean<{ school: Id; feeOffsets: number[] }[]>();
  const offsetsOf = new Map(custom.map((c) => [String(c.school), c.feeOffsets]));
  const all = [...new Set([...DEFAULT_FEE_OFFSETS, ...custom.flatMap((c) => c.feeOffsets)])];
  const targets = feeDueDatesFor(today, all);
  const ranges = [...targets.keys()].map((ymd) => ({ dueDate: { $gte: lagosTime(ymd, 0), $lt: lagosTime(addDays(ymd, 1), 0) } }));
  const bills = await StudentBill.find({ status: { $in: ["unpaid", "partial"] }, balance: { $gt: 0 }, waived: { $ne: true }, $or: ranges })
    .select(BILL_FIELDS)
    .limit(10_000)
    .lean<BillLean[]>();
  // Only on this school's own reminder days
  const due = bills.filter((b) => {
    if (!b.dueDate) return false;
    const offset = targets.get(lagosDate(b.dueDate));
    return offset !== undefined && (offsetsOf.get(String(b.school)) || DEFAULT_FEE_OFFSETS).includes(offset);
  });
  const result = await notifyBills(due, { today, weekly: true, started, timeBudgetMs });
  // Out of time: the next run carries on (everyone already told is skipped by their key)
  if (result.finished) await PushPlan.create({ key: planKey, result: { bills: due.length, ...result } }).catch(() => {});
  return { bills: due.length, ...result };
}

/** Bulk reminders sent from Billing: the parents of these bills (this school's only) are told too. */
export async function notifyFeeBillsFromBilling(schoolId: Id, billIds: Id[], now = new Date()) {
  const bills = await StudentBill.find({ _id: { $in: billIds }, school: schoolId }).select(BILL_FIELDS).lean<BillLean[]>();
  return notifyBills(bills, { today: lagosDate(now), weekly: false });
}
