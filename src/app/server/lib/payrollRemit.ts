import PayRun from "@/app/server/models/PayRun";
import PayRunItem from "@/app/server/models/PayRunItem";
import StaffPay from "@/app/server/models/StaffPay";
import { PayrollInputError } from "@/app/server/lib/payroll";
import { namesOf, type ItemDoc, type RunDoc } from "@/app/server/lib/payrollRuns";
import { money, REMIT_KINDS, remitDueDates, type RemitKind, type RemitRow } from "@/utils/payroll";

/**
 * Remittances: what a school pays over each month from approved payrolls. PAYE goes to the state
 * tax office, pension to each person's PFA, NHF to FMBN. Schedules use each person's IDs as they
 * are in their pay details now. The school records when it paid each one, with a reference.
 */

type Recorded = { at?: Date | null; by?: unknown; reference?: string } | null | undefined;
type RemitRunDoc = RunDoc & { remittances?: Partial<Record<RemitKind, Recorded>> };
type IdsDoc = { user: unknown; taxId?: string; pensionPin?: string; pfa?: string; nhfNumber?: string };

const amountsOf = (t: Record<string, number> = {}) => ({
  paye: money(t.paye || 0),
  pension: money((t.pension || 0) + (t.employerPension || 0)),
  nhf: money(t.nhf || 0),
});

async function idsFor(schoolId: unknown, users: unknown[]) {
  const pays = await StaffPay.find({ school: schoolId, user: { $in: users } }).select("user taxId pensionPin pfa nhfNumber").lean<IdsDoc[]>();
  return new Map(pays.map((p) => [String(p.user), p]));
}

/** Who is missing the ID a schedule needs (only people with something to pay). */
function missingIds(rows: RemitRow[]) {
  return {
    paye: rows.filter((r) => r.paye > 0 && !r.taxId).map((r) => r.name),
    pension: rows.filter((r) => r.pension + r.employerPension > 0 && (!r.pensionPin || !r.pfa)).map((r) => r.name),
    nhf: rows.filter((r) => r.nhf > 0 && !r.nhfNumber).map((r) => r.name),
  };
}

function rowsOf(items: ItemDoc[], ids: Map<string, IdsDoc>): RemitRow[] {
  return items
    .filter((i) => i.payslip)
    .map((i) => {
      const p = i.payslip!;
      const id = ids.get(String(i.user));
      return {
        name: i.name || "",
        taxId: id?.taxId || "",
        pensionPin: id?.pensionPin || "",
        pfa: id?.pfa || "",
        nhfNumber: id?.nhfNumber || "",
        basic: money(p.basic),
        gross: money(p.gross),
        paye: money(p.paye),
        pension: money(p.pension),
        employerPension: money(p.employerPension),
        nhf: money(p.nhf),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** One approved month's schedule rows, with full IDs. */
export async function remitRows(run: RunDoc) {
  const items = await PayRunItem.find({ run: run._id, included: true }).select("user name payslip").lean<ItemDoc[]>();
  const rows = rowsOf(items, await idsFor(run.school, items.map((i) => i.user)));
  return { rows, missing: missingIds(rows) };
}

/** The approved months of a year, with what's owed, when it's due and what's been recorded. */
export async function remitYear(schoolId: string, year: number) {
  const runs = await PayRun.find({ school: schoolId, status: "approved", period: { $gte: `${year}-01`, $lte: `${year}-12` } })
    .sort({ period: 1 })
    .lean<RemitRunDoc[]>();
  const items = runs.length
    ? await PayRunItem.find({ run: { $in: runs.map((r) => r._id) }, included: true }).select("run user name payslip").lean<(ItemDoc & { run: unknown })[]>()
    : [];
  const ids = await idsFor(schoolId, [...new Set(items.map((i) => String(i.user)))]);
  const names = await namesOf(runs.flatMap((r) => REMIT_KINDS.map((k) => r.remittances?.[k]?.by)));
  const months = runs.map((r) => {
    const rows = rowsOf(items.filter((i) => String(i.run) === String(r._id)), ids);
    const due = remitDueDates(r.period, r.payDate || "");
    const amounts = amountsOf(r.totals);
    const missing = missingIds(rows);
    return {
      runId: String(r._id),
      period: r.period,
      payDate: r.payDate || "",
      people: rows.length,
      kinds: Object.fromEntries(
        REMIT_KINDS.map((k) => {
          const rec = r.remittances?.[k];
          return [
            k,
            {
              amount: amounts[k],
              due: due[k],
              missing: missing[k],
              recorded: rec?.at ? { at: rec.at, by: names.get(String(rec.by)) || "", reference: rec.reference || "" } : null,
            },
          ];
        })
      ) as Record<RemitKind, { amount: number; due: string; missing: string[]; recorded: { at: Date; by: string; reference: string } | null }>,
    };
  });
  // The years that have approved payroll, for the year picker
  const periods: string[] = await PayRun.distinct("period", { school: schoolId, status: "approved" });
  const years = [...new Set(periods.map((p) => Number(p.slice(0, 4))))].sort((a, b) => b - a);
  return { months, years };
}

/** Each person's totals for a year, for the annual PAYE return (full tax IDs). */
export async function yearTotals(schoolId: string, year: number) {
  const runs = await PayRun.find({ school: schoolId, status: "approved", period: { $gte: `${year}-01`, $lte: `${year}-12` } })
    .select("_id period")
    .lean<{ _id: unknown; period: string }[]>();
  if (!runs.length) throw new PayrollInputError(`There's no approved payroll in ${year}`);
  const periodOf = new Map(runs.map((r) => [String(r._id), r.period]));
  const items = await PayRunItem.find({ run: { $in: runs.map((r) => r._id) }, included: true }).select("run user name payslip").lean<(ItemDoc & { run: unknown })[]>();
  const ids = await idsFor(schoolId, [...new Set(items.map((i) => String(i.user)))]);
  const people = new Map<string, RemitRow & { months: string[] }>();
  for (const i of items) {
    const [row] = rowsOf([i], ids);
    if (!row) continue;
    const key = String(i.user);
    const t = people.get(key);
    const period = periodOf.get(String(i.run)) || "";
    if (!t) people.set(key, { ...row, months: [period] });
    else {
      for (const k of ["basic", "gross", "paye", "pension", "employerPension", "nhf"] as const) t[k] = money(t[k] + row[k]);
      t.months.push(period);
      t.name = row.name || t.name;
    }
  }
  const rows = [...people.values()].map((p) => ({ ...p, months: p.months.sort() })).sort((a, b) => a.name.localeCompare(b.name));
  return { rows, periods: runs.map((r) => r.period).sort() };
}

/** Records (or clears) that a month's PAYE, pension or NHF was paid over. */
export async function recordRemittance(run: RemitRunDoc, body: Record<string, unknown>, userId: unknown) {
  if (run.status !== "approved") throw new PayrollInputError("Approve this payroll first");
  const kind = body.kind as RemitKind;
  if (!REMIT_KINDS.includes(kind)) throw new PayrollInputError("Choose PAYE, pension or NHF");
  if (body.undo) {
    await PayRun.updateOne({ _id: run._id }, { $unset: { [`remittances.${kind}`]: "" } });
    return { kind, undone: true };
  }
  if (amountsOf(run.totals)[kind] <= 0) throw new PayrollInputError("There's nothing to pay for this month");
  const reference = String(body.reference ?? "").trim().slice(0, 80);
  if (reference.length < 3) throw new PayrollInputError("Enter the payment reference or receipt number");
  const date = String(body.date ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(new Date(`${date}T12:00:00Z`).getTime())) throw new PayrollInputError("Enter the date you paid");
  const at = new Date(`${date}T12:00:00Z`);
  if (at.getTime() > Date.now() + 36 * 3600e3) throw new PayrollInputError("The date can't be in the future");
  if (date < `${run.period}-01`) throw new PayrollInputError("The date can't be before the payroll month");
  await PayRun.updateOne({ _id: run._id }, { $set: { [`remittances.${kind}`]: { at, by: userId, reference } } });
  return { kind, undone: false };
}

export type { RemitRunDoc };
