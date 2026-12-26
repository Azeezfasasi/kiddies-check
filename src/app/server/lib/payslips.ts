import PayRun from "@/app/server/models/PayRun";
import PayRunItem from "@/app/server/models/PayRunItem";
import School from "@/app/server/models/School";
import StaffPay from "@/app/server/models/StaffPay";
import { notifyEach } from "@/app/server/lib/push/fanout";
import { payslipReadyText } from "@/utils/pushAlerts";
import { money, periodLabel, type Payslip, type PayslipDocument } from "@/utils/payroll";
import type { ItemDoc, RunDoc } from "@/app/server/lib/payrollRuns";

/**
 * Payslips: one person's line in an approved payroll, as a document. Staff see their own; school
 * leaders, bursars and KiddiesCheck admins see everyone's at their school. A payslip only exists
 * once the month is approved: while a payroll is reopened, its payslips show as "being updated".
 */

const last4 = (v?: string | null) => (v ? String(v).slice(-4) : "");

type SchoolDoc = { _id: unknown; name?: string; location?: string; phone?: string; email?: string };
type PayDoc = { user: unknown; taxId?: string; pensionPin?: string; pfa?: string };

/** Year to date, from the approved payrolls of the same calendar year up to this month. */
async function yearToDate(schoolId: unknown, userIds: unknown[], period: string) {
  const runs = await PayRun.find({ school: schoolId, status: "approved", period: { $gte: `${period.slice(0, 4)}-01`, $lte: period } }).select("_id").lean<{ _id: unknown }[]>();
  const items = await PayRunItem.find({ run: { $in: runs.map((r) => r._id) }, user: { $in: userIds }, included: true }).select("user payslip").lean<{ user: unknown; payslip?: Payslip | null }[]>();
  const by = new Map<string, PayslipDocument["ytd"]>();
  for (const i of items) {
    const k = String(i.user);
    const t = by.get(k) || { months: 0, gross: 0, paye: 0, pension: 0, net: 0 };
    t.months++;
    t.gross = money(t.gross + (i.payslip?.gross || 0));
    t.paye = money(t.paye + (i.payslip?.paye || 0));
    t.pension = money(t.pension + (i.payslip?.pension || 0));
    t.net = money(t.net + (i.payslip?.net || 0));
    by.set(k, t);
  }
  return by;
}

/** Payslip documents for some people in one payroll (included people only). */
export async function payslipDocuments(run: RunDoc, filter: { itemId?: unknown; userId?: unknown } = {}): Promise<PayslipDocument[]> {
  const q: Record<string, unknown> = { run: run._id, included: true };
  if (filter.itemId) q._id = filter.itemId;
  if (filter.userId) q.user = filter.userId;
  const items = await PayRunItem.find(q).sort({ name: 1 }).lean<(ItemDoc & { user: unknown })[]>();
  if (!items.length) return [];
  const users = items.map((i) => i.user);
  const [school, pays, ytd] = await Promise.all([
    School.findById(run.school).select("name location phone email").lean<SchoolDoc | null>(),
    StaffPay.find({ school: run.school, user: { $in: users } }).select("user taxId pensionPin pfa").lean<PayDoc[]>(),
    yearToDate(run.school, users, run.period),
  ]);
  const payOf = new Map(pays.map((p) => [String(p.user), p]));
  return items.map((i) => {
    const p = payOf.get(String(i.user));
    return {
      itemId: String(i._id),
      runId: String(run._id),
      period: run.period,
      periodLabel: periodLabel(run.period),
      payDate: run.payDate || "",
      status: run.status,
      school: { name: school?.name || "", location: school?.location || "", phone: school?.phone || "", email: school?.email || "" },
      person: { name: i.name || "", role: i.role || "", gradeName: i.gradeName || "" },
      payslip: i.payslip as Payslip,
      bank: { name: i.bank?.name || "", accountLast4: i.bank?.accountLast4 || "", accountName: i.bank?.accountName || "" },
      ids: { taxIdLast4: last4(p?.taxId), pensionPinLast4: last4(p?.pensionPin), pfa: p?.pfa || "" },
      ytd: ytd.get(String(i.user)) || { months: 0, gross: 0, paye: 0, pension: 0, net: 0 },
      note: i.note || "",
    };
  });
}

/** A person's payslips across their schools: approved months, plus months being corrected. */
export async function myPayslips(userId: unknown) {
  const items = await PayRunItem.find({ user: userId, included: true }).select("run school payslip").lean<{ _id: unknown; run: unknown; school: unknown; payslip?: Payslip | null }[]>();
  if (!items.length) return [];
  const runs = await PayRun.find({ _id: { $in: items.map((i) => i.run) } }).select("school period status payDate reopened approvedAt").lean<(RunDoc & { approvedAt?: Date | null })[]>();
  const runOf = new Map(runs.map((r) => [String(r._id), r]));
  const schools = await School.find({ _id: { $in: [...new Set(runs.map((r) => String(r.school)))] } }).select("name").lean<SchoolDoc[]>();
  const schoolName = new Map(schools.map((s) => [String(s._id), s.name || ""]));
  return items
    .map((i) => {
      const r = runOf.get(String(i.run));
      if (!r) return null;
      // A draft that was never approved isn't a payslip yet; a reopened one is being corrected
      if (r.status !== "approved" && !(r.reopened || []).length) return null;
      const ready = r.status === "approved";
      return {
        itemId: String(i._id),
        period: r.period,
        periodLabel: periodLabel(r.period),
        payDate: r.payDate || "",
        school: schoolName.get(String(r.school)) || "",
        ready,
        net: ready ? i.payslip?.net ?? 0 : null,
        gross: ready ? i.payslip?.gross ?? 0 : null,
      };
    })
    .filter(Boolean)
    .sort((a, b) => (a!.period < b!.period ? 1 : a!.period > b!.period ? -1 : a!.school.localeCompare(b!.school)));
}

/**
 * "Your December 2026 payslip is ready" under the bell and on phones, for everyone paid in an
 * approved payroll. No amounts on the lock screen. After a reopened payroll is approved again,
 * the message says the payslip was updated (one alert per approval, never repeated).
 */
export async function notifyPayslips(run: RunDoc) {
  const items = await PayRunItem.find({ run: run._id, included: true }).select("_id user").lean<{ _id: unknown; user: unknown }[]>();
  const itemOf = new Map(items.map((i) => [String(i.user), String(i._id)]));
  const round = (run.reopened || []).length;
  const text = payslipReadyText(periodLabel(run.period), round > 0);
  return notifyEach(
    items.map((i) => i.user),
    (userId) => ({
      kind: "payslips",
      key: `payslip:${String(run._id)}:${round}`,
      group: `payslip:${String(run._id)}`,
      title: text.title,
      body: text.body,
      url: `/dashboard/my-payslips?item=${itemOf.get(userId)}`,
      school: run.school,
    }),
    "Push payslips"
  );
}
