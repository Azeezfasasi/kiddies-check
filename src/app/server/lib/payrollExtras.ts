import PayRunItem from "@/app/server/models/PayRunItem";
import StaffPay from "@/app/server/models/StaffPay";
import StaffAttendance from "@/app/server/models/StaffAttendance";
import { getSettings as getStaffSettings, localParts } from "@/app/server/lib/staffAttendance";
import { PayrollInputError } from "@/app/server/lib/payroll";
import { payslipFor, recomputeTotals, type ItemDoc, type RunDoc } from "@/app/server/lib/payrollRuns";
import { money, suggestUnpaidDays, thirteenthShare, type DaySignIn, type PayLine } from "@/utils/payroll";

/**
 * Extras for a draft payroll: unpaid days suggested from staff sign-in, and the 13th month.
 * Nothing here changes pay by itself: the school applies a suggestion or adds the 13th month.
 */

export const THIRTEENTH = "13th month";

const weekday = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();
const lastDayOf = (period: string) => {
  const [y, m] = period.split("-").map(Number);
  return `${period}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
};
const ymd = (d: Date | null | undefined) => (d ? new Date(d).toISOString().slice(0, 10) : "");

export type Suggestion = { absent: number; awayOther: number; days: number };

/**
 * Unpaid days suggested from the staff sign-in register for a month, up to yesterday:
 * school days with no sign-in, plus days away for an "other" reason (sick, leave and official
 * days aren't suggested). Days when nobody signed in at all are taken as closures and skipped,
 * as are days before someone's start date or before the school started using sign-in.
 */
export async function attendanceSuggestions(run: Pick<RunDoc, "_id" | "school" | "period" | "workingDays">) {
  const schoolId = String(run.school);
  const settings = await getStaffSettings(schoolId);
  const today = localParts(settings.timezone).day;
  const from = `${run.period}-01`;
  const lastDay = lastDayOf(run.period);
  const to = lastDay < today ? lastDay : addDay(today, -1);
  if (to < from) return null;

  const [records, first, items] = await Promise.all([
    StaffAttendance.find({ school: schoolId, day: { $gte: from, $lte: to } }).select("user day status awayReason").lean<{ user: unknown; day: string; status: string; awayReason?: string }[]>(),
    StaffAttendance.findOne({ school: schoolId }).sort({ day: 1 }).select("day").lean<{ day: string } | null>(),
    PayRunItem.find({ run: run._id, included: true }).select("user unpaidDays").lean<ItemDoc[]>(),
  ]);
  if (!first || !records.length) return null;
  const starts = new Map(
    (await StaffPay.find({ school: schoolId, user: { $in: items.map((i) => i.user) } }).select("user startDate").lean<{ user: unknown; startDate?: Date | null }[]>()).map((p) => [String(p.user), ymd(p.startDate)])
  );

  // School days that were open: someone signed in or reported away
  const open = new Set(records.map((r) => r.day).filter((d) => settings.schoolDays.includes(weekday(d)) && d >= first.day));
  const byUser = new Map<string, DaySignIn[]>();
  for (const r of records) byUser.set(String(r.user), [...(byUser.get(String(r.user)) || []), r]);
  const out: Record<string, Suggestion> = {};
  for (const i of items) out[String(i._id)] = suggestUnpaidDays(open, byUser.get(String(i.user)) || [], starts.get(String(i.user)) || "", run.workingDays);
  return { through: to, byItem: out };
}

function addDay(day: string, n: number) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Sets unpaid days to the suggestion for the chosen people (or everyone with one). */
export async function applySuggestions(run: RunDoc, ids: unknown) {
  if (run.status !== "draft") throw new PayrollInputError("This payroll is approved. Reopen it first to make changes.");
  const s = await attendanceSuggestions(run);
  if (!s) throw new PayrollInputError("There's no staff sign-in for this month yet");
  const wanted = Array.isArray(ids) ? new Set(ids.map(String)) : null;
  const items = await PayRunItem.find({ run: run._id, included: true }).lean<ItemDoc[]>();
  const changed: string[] = [];
  for (const i of items) {
    const sug = s.byItem[String(i._id)];
    if (!sug || (wanted && !wanted.has(String(i._id))) || sug.days === (i.unpaidDays || 0)) continue;
    const next = { ...i, unpaidDays: sug.days };
    await PayRunItem.updateOne({ _id: i._id, run: run._id }, { $set: { unpaidDays: sug.days, payslip: payslipFor(next, run) } });
    changed.push(i.name || "Staff");
  }
  if (changed.length) await recomputeTotals(run._id);
  return changed;
}


/**
 * Adds a 13th month bonus to everyone included (replacing any earlier one): a month's basic pay
 * or regular pay (basic + allowances), optionally pro-rated for staff who started this year.
 * It's taxed like any bonus. `remove` takes it off again.
 */
export async function setThirteenth(run: RunDoc, opts: { basis?: unknown; prorate?: unknown; remove?: boolean }) {
  if (run.status !== "draft") throw new PayrollInputError("This payroll is approved. Reopen it first to make changes.");
  const basis = opts.basis === "regular" ? "regular" : "basic";
  const year = Number(run.period.slice(0, 4));
  const items = await PayRunItem.find({ run: run._id, included: true }).lean<ItemDoc[]>();
  const starts = new Map(
    (await StaffPay.find({ school: run.school, user: { $in: items.map((i) => i.user) } }).select("user startDate").lean<{ user: unknown; startDate?: Date | null }[]>()).map((p) => [String(p.user), ymd(p.startDate)])
  );
  let people = 0;
  let total = 0;
  for (const i of items) {
    const others = (i.bonuses || []).filter((b: PayLine) => b.name !== THIRTEENTH);
    let amount = 0;
    if (!opts.remove) {
      const base = basis === "basic" ? i.basic || 0 : (i.basic || 0) + (i.allowances || []).reduce((t, a) => t + (a.amount || 0), 0);
      amount = money(base * (opts.prorate ? thirteenthShare(starts.get(String(i.user)) || "", year) : 1));
    }
    const bonuses = amount > 0 ? [...others, { name: THIRTEENTH, amount }] : others;
    if (amount > 0) {
      people++;
      total += amount;
    }
    const same = bonuses.length === (i.bonuses || []).length && bonuses.every((b, n) => b.name === i.bonuses![n].name && b.amount === i.bonuses![n].amount);
    if (!same) await PayRunItem.updateOne({ _id: i._id, run: run._id }, { $set: { bonuses, payslip: payslipFor({ ...i, bonuses }, run) } });
  }
  await recomputeTotals(run._id);
  return { people, total: money(total), basis };
}
