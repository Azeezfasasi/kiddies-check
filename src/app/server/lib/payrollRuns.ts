import PayRun from "@/app/server/models/PayRun";
import PayRunItem from "@/app/server/models/PayRunItem";
import StaffPay from "@/app/server/models/StaffPay";
import User from "@/app/server/models/User";
import { getSettings as getStaffSettings, localParts, staffOf } from "@/app/server/lib/staffAttendance";
import { getPayrollSettings, gradesOf, PayrollInputError, readDeductions } from "@/app/server/lib/payroll";
import { loansDue, type LoanLine } from "@/app/server/lib/payrollLoans";
import { addMonths, bankCodeOf, isPeriod, money, type BankRow, monthlyPayslip, type Allowance, type PayLine, type PayrollSettings, type Payslip, workingDaysIn } from "@/utils/payroll";

/**
 * Pay runs: one month's payroll. Starting a run copies everyone's pay details into it; the copy is
 * what the run pays, so later changes to pay details, grades or settings never alter it (until a
 * draft is refreshed). Approving locks it.
 */

type Id = string;
type RunDoc = {
  _id: unknown;
  school: unknown;
  period: string;
  status: "draft" | "approved";
  settings: PayrollSettings;
  workingDays: number;
  payDate?: string;
  totals?: Record<string, number>;
  note?: string;
  createdAt?: Date;
  refreshedAt?: Date | null;
  approvedAt?: Date | null;
  approvedBy?: unknown;
  paidAt?: Date | null;
  createdBy?: unknown;
  reopened?: { by?: unknown; at?: Date; reason?: string }[];
};
type ItemDoc = {
  _id: unknown;
  user: unknown;
  name?: string;
  role?: string;
  gradeName?: string;
  basic?: number;
  allowances?: Allowance[];
  deductions?: PayLine[];
  annualRent?: number;
  paye?: boolean;
  pension?: boolean;
  nhf?: boolean;
  bank?: { name?: string; accountLast4?: string; accountName?: string };
  included?: boolean;
  bonuses?: PayLine[];
  oneOffDeductions?: PayLine[];
  unpaidDays?: number;
  loans?: LoanLine[];
  note?: string;
  payslip?: Payslip | null;
  payment?: { status?: PaymentStatus; at?: Date | null; by?: unknown; reason?: string };
};
type PaymentStatus = "pending" | "paid" | "failed";

/** The months a run can be started for: up to a year back and one month ahead. */
export async function allowedPeriods(schoolId: Id) {
  const tz = (await getStaffSettings(schoolId)).timezone;
  const now = localParts(tz).day.slice(0, 7);
  return { now, from: addMonths(now, -12), to: addMonths(now, 1) };
}

export function payslipFor(item: ItemDoc, run: Pick<RunDoc, "settings" | "workingDays">): Payslip {
  return monthlyPayslip(
    {
      basic: item.basic,
      allowances: item.allowances,
      deductions: item.deductions,
      annualRent: item.annualRent,
      paye: item.paye,
      pension: item.pension,
      nhf: item.nhf,
      bonuses: item.bonuses,
      // Loan and advance repayments come off after tax, like other one-off deductions
      oneOffDeductions: [...(item.oneOffDeductions || []), ...(item.loans || []).filter((l) => l.amount > 0).map((l) => ({ name: l.name, amount: l.amount }))],
      unpaidDays: item.unpaidDays,
      workingDays: run.workingDays,
    },
    run.settings
  );
}

/** Everyone who should be paid this month, with a fresh copy of their pay details. */
async function payableStaff(schoolId: Id) {
  const [staff, pays, grades] = await Promise.all([
    staffOf(schoolId),
    StaffPay.find({ school: schoolId, onPayroll: true }).select("+bank.accountNumber").lean(),
    gradesOf(schoolId),
  ]);
  const payOf = new Map(pays.map((p) => [String(p.user), p]));
  const gradeOf = new Map(grades.map((g) => [g.id, g]));
  const rows: Record<string, unknown>[] = [];
  const leftOut: { id: string; name: string; reason: string }[] = [];
  for (const s of staff) {
    const p = payOf.get(s.id);
    if (!p) {
      leftOut.push({ id: s.id, name: s.name, reason: (await StaffPay.exists({ school: schoolId, user: s.id })) ? "Off payroll" : "No pay details" });
      continue;
    }
    const grade = p.grade ? gradeOf.get(String(p.grade)) : null;
    rows.push({
      user: s.id,
      name: s.name,
      role: s.role,
      gradeName: grade?.name || "",
      basic: grade ? grade.basic : p.basic || 0,
      allowances: [...(grade?.allowances || []), ...((p.allowances as Allowance[]) || [])].map((a) => ({ name: a.name, kind: a.kind, amount: a.amount })),
      deductions: ((p.deductions as PayLine[]) || []).map((d) => ({ name: d.name, amount: d.amount })),
      annualRent: p.annualRent || 0,
      paye: p.paye !== false,
      pension: p.pension !== false,
      nhf: p.nhf !== false,
      bank: { name: p.bank?.name || "", accountNumber: p.bank?.accountNumber || "", accountLast4: p.bank?.accountLast4 || "", accountName: p.bank?.accountName || "" },
    });
  }
  return { rows, leftOut };
}

async function runRules(schoolId: Id, period: string) {
  const [settings, staffSettings] = await Promise.all([getPayrollSettings(schoolId), getStaffSettings(schoolId)]);
  return { settings, workingDays: workingDaysIn(period, staffSettings.schoolDays), payDate: `${period}-${String(settings.payDay).padStart(2, "0")}` };
}

export async function recomputeTotals(runId: unknown) {
  const items = await PayRunItem.find({ run: runId, included: true }).select("payslip").lean<{ payslip?: Payslip | null }[]>();
  const t = { people: items.length, gross: 0, net: 0, paye: 0, pension: 0, employerPension: 0, nhf: 0, employerCost: 0 };
  for (const { payslip: p } of items) {
    if (!p) continue;
    t.gross += p.gross;
    t.net += p.net;
    t.paye += p.paye;
    t.pension += p.pension;
    t.employerPension += p.employerPension;
    t.nhf += p.nhf;
    t.employerCost += p.employerCost;
  }
  for (const k of Object.keys(t) as (keyof typeof t)[]) if (k !== "people") t[k] = money(t[k]);
  await PayRun.updateOne({ _id: runId }, { $set: { totals: t } });
  return t;
}

export async function startRun(schoolId: Id, period: unknown, userId: unknown) {
  if (!isPeriod(period)) throw new PayrollInputError("Choose a month");
  const allowed = await allowedPeriods(schoolId);
  if (period < allowed.from || period > allowed.to) throw new PayrollInputError("Choose a month from the last year or next month");
  if (await PayRun.exists({ school: schoolId, period })) throw new PayrollInputError("There's already a payroll for that month");
  const { rows } = await payableStaff(schoolId);
  if (!rows.length) throw new PayrollInputError("Nobody is on payroll yet. Add pay details for your staff first.");
  const rules = await runRules(schoolId, period);
  const due = await loansDue(schoolId, rows.map((r) => r.user), period);
  for (const r of rows) r.loans = due.get(String(r.user)) || [];
  let run;
  try {
    run = await PayRun.create({ school: schoolId, period, status: "draft", ...rules, createdBy: userId });
  } catch (e) {
    if ((e as { code?: number }).code === 11000) throw new PayrollInputError("There's already a payroll for that month");
    throw e;
  }
  await PayRunItem.insertMany(rows.map((r) => ({ ...r, run: run._id, school: schoolId, payslip: payslipFor(r as ItemDoc, rules), updatedBy: userId })));
  await recomputeTotals(run._id);
  return run;
}

/** A draft picks up pay details, grades and settings as they are now; this month's one-offs stay. */
export async function refreshRun(run: RunDoc & { _id: unknown }, schoolId: Id, userId: unknown) {
  const { rows } = await payableStaff(schoolId);
  const rules = await runRules(schoolId, run.period);
  const existing = await PayRunItem.find({ run: run._id }).lean<(ItemDoc & { user: unknown })[]>();
  const byUser = new Map(existing.map((i) => [String(i.user), i]));
  // Loans: amounts changed in this draft stay; new loans join; repaid or stopped ones drop off
  const keepLoans = new Map(existing.flatMap((i) => (i.loans || []).filter((l) => l.custom).map((l) => [String(l.loan), l.amount] as [string, number])));
  const due = await loansDue(schoolId, rows.map((r) => r.user), run.period, run._id, keepLoans);
  for (const r of rows) r.loans = due.get(String(r.user)) || [];
  const keep = new Set<string>();
  let added = 0;
  for (const r of rows) {
    const id = String(r.user);
    keep.add(id);
    const old = byUser.get(id);
    const monthOnly = old ? { included: old.included !== false, bonuses: old.bonuses || [], oneOffDeductions: old.oneOffDeductions || [], unpaidDays: old.unpaidDays || 0, note: old.note || "" } : {};
    const payslip = payslipFor({ ...(r as ItemDoc), ...monthOnly }, rules);
    if (old) await PayRunItem.updateOne({ _id: old._id }, { $set: { ...r, payslip, updatedBy: userId } });
    else {
      await PayRunItem.create({ ...r, run: run._id, school: schoolId, payslip, updatedBy: userId });
      added++;
    }
  }
  const gone = existing.filter((i) => !keep.has(String(i.user)));
  if (gone.length) await PayRunItem.deleteMany({ _id: { $in: gone.map((i) => i._id) } });
  await PayRun.updateOne({ _id: run._id }, { $set: { ...rules, refreshedAt: new Date() } });
  await recomputeTotals(run._id);
  return { added, removed: gone.map((i) => i.name || "Staff") };
}

/** This month's one-offs for one person (draft runs only). */
export function readItemChanges(body: Record<string, unknown>, workingDays: number) {
  const set: Record<string, unknown> = {};
  const changed: string[] = [];
  if (body.included !== undefined) {
    set.included = !!body.included;
    changed.push(body.included ? "put back in this month" : "left out this month");
  }
  if (body.bonuses !== undefined) {
    set.bonuses = readDeductions(body.bonuses, "bonus");
    changed.push("bonus");
  }
  if (body.oneOffDeductions !== undefined) {
    set.oneOffDeductions = readDeductions(body.oneOffDeductions, "deduction");
    changed.push("one-off deduction");
  }
  if (body.unpaidDays !== undefined) {
    const d = Number(body.unpaidDays);
    if (!Number.isFinite(d) || d < 0 || d > workingDays || Math.round(d * 2) !== d * 2) throw new PayrollInputError(`Unpaid days must be between 0 and ${workingDays} (half days are fine)`);
    set.unpaidDays = d;
    changed.push("unpaid days");
  }
  if (body.note !== undefined) {
    set.note = String(body.note ?? "").trim().slice(0, 300);
    changed.push("note");
  }
  return { set, changed };
}

// ---- What the dashboard gets (never a full account number) ----------------------------------

export const runShape = (r: RunDoc, names: Map<string, string> = new Map()) => ({
  id: String(r._id),
  period: r.period,
  status: r.status,
  workingDays: r.workingDays,
  payDate: r.payDate || "",
  settings: r.settings,
  totals: r.totals || {},
  note: r.note || "",
  createdAt: r.createdAt || null,
  refreshedAt: r.refreshedAt || null,
  createdBy: names.get(String(r.createdBy)) || "",
  approvedAt: r.approvedAt || null,
  approvedBy: names.get(String(r.approvedBy)) || "",
  paidAt: r.paidAt || null,
  reopened: (r.reopened || []).map((x) => ({ at: x.at || null, by: names.get(String(x.by)) || "", reason: x.reason || "" })),
});

export const itemShape = (i: ItemDoc) => ({
  id: String(i._id),
  userId: String(i.user),
  name: i.name || "",
  role: i.role || "",
  gradeName: i.gradeName || "",
  // The copied pay details, for the live estimate while adjusting
  basic: i.basic || 0,
  allowances: i.allowances || [],
  deductions: i.deductions || [],
  annualRent: i.annualRent || 0,
  paye: i.paye !== false,
  pension: i.pension !== false,
  nhf: i.nhf !== false,
  included: i.included !== false,
  bonuses: i.bonuses || [],
  oneOffDeductions: i.oneOffDeductions || [],
  unpaidDays: i.unpaidDays || 0,
  loans: (i.loans || []).map((l) => ({ loan: String(l.loan), name: l.name, amount: l.amount })),
  note: i.note || "",
  bank: { name: i.bank?.name || "", accountLast4: i.bank?.accountLast4 || "", accountName: i.bank?.accountName || "" },
  payslip: i.payslip || null,
  payment: { status: i.payment?.status || "pending", at: i.payment?.at || null, reason: i.payment?.reason || "" },
});

// ---- Paying an approved run --------------------------------------------------------------------

/** How many included people are paid, failed or not yet paid; keeps the run's paidAt in step. */
export async function paymentSummary(runId: unknown) {
  const items = await PayRunItem.find({ run: runId, included: true }).select("payment").lean<ItemDoc[]>();
  const s = { paid: 0, failed: 0, pending: 0 };
  for (const i of items) s[i.payment?.status || "pending"]++;
  const allPaid = items.length > 0 && s.paid === items.length;
  await PayRun.updateOne({ _id: runId, paidAt: allPaid ? null : { $ne: null } }, { $set: { paidAt: allPaid ? new Date() : null } });
  return s;
}

/**
 * Marks people in an approved run as paid, failed (with a reason) or back to not yet paid.
 * `ids` "unpaid" means everyone included who isn't paid yet. Returns the names changed.
 */
export async function setPayments(run: RunDoc, ids: unknown, status: unknown, reason: unknown, userId: unknown) {
  if (run.status !== "approved") throw new PayrollInputError("Approve this payroll before recording payments");
  if (status !== "paid" && status !== "failed" && status !== "pending") throw new PayrollInputError("Choose paid, failed or not yet paid");
  const why = String(reason ?? "").trim().slice(0, 200);
  if (status === "failed" && why.length < 3) throw new PayrollInputError("Say why the payment failed, e.g. wrong account number");
  const filter: Record<string, unknown> = { run: run._id, included: true };
  if (ids === "unpaid") filter["payment.status"] = { $ne: "paid" };
  else {
    const list = Array.isArray(ids) ? ids.map(String).filter((x) => /^[a-f0-9]{24}$/i.test(x)) : [];
    if (!list.length || list.length > 1000) throw new PayrollInputError("Choose who to update");
    filter._id = { $in: list };
  }
  const items = await PayRunItem.find(filter).select("name").lean<ItemDoc[]>();
  if (!items.length) throw new PayrollInputError(ids === "unpaid" ? "Everyone is already marked as paid" : "Nobody to update");
  const payment = status === "pending" ? { status, at: null, by: null, reason: "" } : { status, at: new Date(), by: userId, reason: status === "failed" ? why : "" };
  await PayRunItem.updateMany({ _id: { $in: items.map((i) => i._id) } }, { $set: { payment } });
  return { names: items.map((i) => i.name || "Staff"), summary: await paymentSummary(run._id) };
}

/**
 * The bank payment file's rows: everyone included who isn't paid yet, with take-home pay above zero
 * and a bank account. Full account numbers: only for the school's leaders and bursar to download.
 */
export async function bankFileRows(run: RunDoc) {
  const items = await PayRunItem.find({ run: run._id, included: true, "payment.status": { $ne: "paid" } })
    .select("name payslip bank.name bank.accountName bank.accountLast4 +bank.accountNumber payment")
    .sort({ name: 1 })
    .lean<(ItemDoc & { bank?: { accountNumber?: string } })[]>();
  const rows: BankRow[] = [];
  const skipped: { name: string; reason: string }[] = [];
  for (const i of items) {
    const net = money(i.payslip?.net ?? 0);
    const acct = i.bank?.accountNumber || "";
    if (net <= 0) skipped.push({ name: i.name || "Staff", reason: "Nothing to pay this month" });
    else if (!/^\d{10}$/.test(acct)) skipped.push({ name: i.name || "Staff", reason: "No bank account" });
    else
      rows.push({
        name: i.name || "",
        accountName: i.bank?.accountName || i.name || "",
        accountNumber: acct,
        bankName: i.bank?.name || "",
        bankCode: bankCodeOf(i.bank?.name),
        amount: net,
        retry: i.payment?.status === "failed",
      });
  }
  return { rows, skipped };
}

export async function namesOf(ids: unknown[]) {
  const users = await User.find({ _id: { $in: ids.filter(Boolean) } }).select("firstName lastName").lean<{ _id: unknown; firstName?: string; lastName?: string }[]>();
  return new Map(users.map((u) => [String(u._id), `${u.firstName || ""} ${u.lastName || ""}`.trim()]));
}

export { payableStaff };
export type { RunDoc, ItemDoc, PaymentStatus };
