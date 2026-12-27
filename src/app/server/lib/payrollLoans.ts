import StaffLoan from "@/app/server/models/StaffLoan";
import PayRunItem from "@/app/server/models/PayRunItem";
import { PayrollInputError } from "@/app/server/lib/payroll";
import { loanBalance, loanLineName, money } from "@/utils/payroll";

/**
 * Loans and salary advances, repaid from pay. A draft payroll takes each active loan's monthly
 * repayment (or what's left); it can be changed or skipped for the month. Approving the payroll
 * records the repayments on the loans; reopening takes them back off.
 */

type Id = unknown;
export type LoanDoc = {
  _id: Id;
  school: Id;
  user: Id;
  kind: "loan" | "advance";
  name: string;
  amount: number;
  monthly: number;
  startPeriod: string;
  status: "active" | "done" | "stopped";
  repayments?: { run: Id; period: string; amount: number }[];
  note?: string;
  createdAt?: Date;
};
export type LoanLine = { loan: Id; name: string; amount: number; custom?: boolean };

export { loanBalance, loanLineName };

/**
 * Each person's repayments for a month: every active loan that has started, with this month's
 * amount. `keep` holds amounts changed by hand in the draft (by loan id), which stay (up to what's owed).
 */
export async function loansDue(schoolId: Id, userIds: Id[], period: string, runId?: Id, keep: Map<string, number> = new Map()) {
  const loans = await StaffLoan.find({ school: schoolId, user: { $in: userIds }, status: "active", startPeriod: { $lte: period } })
    .sort({ createdAt: 1 })
    .lean<LoanDoc[]>();
  const out = new Map<string, LoanLine[]>();
  for (const l of loans) {
    const balance = loanBalance(l, runId);
    if (balance <= 0) continue;
    const kept = keep.get(String(l._id));
    const amount = money(Math.min(balance, kept !== undefined ? kept : l.monthly));
    const list = out.get(String(l.user)) || [];
    list.push({ loan: l._id, name: loanLineName(l), amount, custom: kept !== undefined });
    out.set(String(l.user), list);
  }
  return out;
}

/** A draft's changed repayment amounts for one person: only their loans, never more than owed. */
export async function readLoanChanges(item: { user: Id; loans?: LoanLine[] }, raw: unknown, runId: Id) {
  if (!Array.isArray(raw)) throw new PayrollInputError("Check the loan repayments");
  const current = item.loans || [];
  const asked = new Map(raw.map((r) => [String((r as { loan?: unknown })?.loan), Number((r as { amount?: unknown })?.amount)]));
  const loans = await StaffLoan.find({ _id: { $in: current.map((c) => c.loan) }, user: item.user }).lean<LoanDoc[]>();
  const byId = new Map(loans.map((l) => [String(l._id), l]));
  return current.map((c) => {
    const id = String(c.loan);
    if (!asked.has(id)) return c;
    const n = asked.get(id)!;
    const l = byId.get(id);
    if (!Number.isFinite(n) || n < 0) throw new PayrollInputError("A repayment must be 0 or more");
    const balance = l ? loanBalance(l, runId) : 0;
    if (money(n) > balance) throw new PayrollInputError(`${c.name}: the repayment can't be more than what's owed (₦${balance.toLocaleString("en-NG")})`);
    return { ...c, amount: money(n), custom: true };
  });
}

/** On approval: the repayments this payroll took go onto the loans. */
export async function recordRepayments(runId: Id, period: string) {
  await reverseRepayments(runId);
  const items = await PayRunItem.find({ run: runId, included: true, "loans.0": { $exists: true } }).select("loans").lean<{ loans?: LoanLine[] }[]>();
  for (const line of items.flatMap((i) => i.loans || []).filter((l) => l.amount > 0)) {
    const loan = await StaffLoan.findOneAndUpdate({ _id: line.loan }, { $push: { repayments: { run: runId, period, amount: line.amount } } }, { new: true }).lean<LoanDoc>();
    if (loan && loan.status === "active" && loanBalance(loan) <= 0) await StaffLoan.updateOne({ _id: loan._id, status: "active" }, { $set: { status: "done" } });
  }
}

/** On reopening: take this payroll's repayments back off (a repaid loan becomes active again). */
export async function reverseRepayments(runId: Id) {
  const touched = await StaffLoan.find({ "repayments.run": runId }).select("_id").lean<{ _id: Id }[]>();
  if (!touched.length) return;
  await StaffLoan.updateMany({ _id: { $in: touched.map((t) => t._id) } }, { $pull: { repayments: { run: runId } } });
  const after = await StaffLoan.find({ _id: { $in: touched.map((t) => t._id) }, status: "done" }).lean<LoanDoc[]>();
  for (const l of after) if (loanBalance(l) > 0) await StaffLoan.updateOne({ _id: l._id, status: "done" }, { $set: { status: "active" } });
}

export const loanShape = (l: LoanDoc, name = "") => ({
  id: String(l._id),
  userId: String(l.user),
  name: name,
  kind: l.kind,
  title: l.name,
  amount: l.amount,
  monthly: l.monthly,
  startPeriod: l.startPeriod,
  status: l.status,
  balance: loanBalance(l),
  repayments: (l.repayments || []).map((r) => ({ period: r.period, amount: r.amount })).sort((a, b) => a.period.localeCompare(b.period)),
  note: l.note || "",
  createdAt: l.createdAt || null,
});

/** Before approving: repayments that no longer fit their loan (stopped, deleted or repaid since). */
export async function staleLoanLines(runId: Id) {
  const items = await PayRunItem.find({ run: runId, included: true, "loans.0": { $exists: true } }).select("name loans").lean<{ name?: string; loans?: LoanLine[] }[]>();
  const lines = items.flatMap((i) => (i.loans || []).filter((l) => l.amount > 0).map((l) => ({ ...l, who: i.name || "Staff" })));
  if (!lines.length) return [];
  const loans = await StaffLoan.find({ _id: { $in: lines.map((l) => l.loan) } }).lean<LoanDoc[]>();
  const byId = new Map(loans.map((l) => [String(l._id), l]));
  return lines
    .filter((l) => {
      const loan = byId.get(String(l.loan));
      return !loan || loan.status !== "active" || l.amount > loanBalance(loan, runId);
    })
    .map((l) => l.who);
}
