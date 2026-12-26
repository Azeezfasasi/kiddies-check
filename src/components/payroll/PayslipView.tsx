"use client";

import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import toast from "react-hot-toast";
import { btn } from "@/components/dashboard-ui";
import { naira, type PayslipDocument } from "@/utils/payroll";
import { downloadPayslipsPdf, roleName } from "@/utils/payslipPdf";

const day = (ymd: string) => (ymd ? new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : "");

export function DownloadPayslips({ docs, label = "Download PDF", className = btn.secondary }: { docs: PayslipDocument[] | (() => Promise<PayslipDocument[]>); label?: string; className?: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={className}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const list = typeof docs === "function" ? await docs() : docs;
          if (!list.length) throw new Error("There are no payslips to download");
          await downloadPayslipsPdf(list);
        } catch (e) {
          toast.error(e instanceof Error ? e.message : "Couldn't make the PDF");
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Download className="h-4 w-4" aria-hidden="true" />} {label}
    </button>
  );
}

/** A payslip on screen. Amounts are shown here only, never in notifications. */
export default function PayslipView({ d }: { d: PayslipDocument }) {
  const p = d.payslip;
  const row = (label: string, v: number, minus = false, key?: string | number) => (
    <div key={key} className="flex justify-between gap-3 py-1">
      <dt className="text-slate-600">{label}</dt>
      <dd className="tabular-nums text-kc-ink">
        {minus && v > 0 ? "−" : ""}
        {naira(v)}
      </dd>
    </div>
  );
  const deductions = [
    p.pension > 0 && row("Pension (staff share)", p.pension, false, "pen"),
    p.nhf > 0 && row("National Housing Fund", p.nhf, false, "nhf"),
    p.paye > 0 && row("PAYE income tax", p.paye, false, "paye"),
    ...p.otherDeductions.map((x, i) => row(x.name, x.amount, false, `d${i}`)),
    ...(p.oneOffDeductions || []).map((x, i) => row(x.name, x.amount, false, `o${i}`)),
  ].filter(Boolean);

  return (
    <article className="rounded-2xl border border-slate-200/70 bg-white p-5 shadow-sm sm:p-6" aria-label={`Payslip for ${d.periodLabel}`}>
      <header className="flex flex-wrap items-start justify-between gap-3 border-b-2 border-kc-navy pb-3">
        <div className="min-w-0">
          <p className="font-display text-lg font-semibold text-kc-navy">{d.school.name}</p>
          <p className="text-xs text-slate-500">{[d.school.location, d.school.phone, d.school.email].filter(Boolean).join(" · ")}</p>
        </div>
        <div className="text-right">
          <p className="font-semibold text-kc-ink">Payslip: {d.periodLabel}</p>
          {d.status !== "approved" && <p className="text-xs font-semibold text-red-700">Draft: not final</p>}
        </div>
      </header>

      <dl className="mt-4 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        {[
          ["Name", d.person.name],
          ["Role", roleName(d.person.role) + (d.person.gradeName ? ` · ${d.person.gradeName}` : "")],
          ["Pay date", day(d.payDate)],
          ["Paid to", d.bank.accountLast4 ? `${d.bank.name || "Bank"} •••• ${d.bank.accountLast4}` : "No bank account on record"],
          ...(d.ids.taxIdLast4 ? [["Tax ID", `•••• ${d.ids.taxIdLast4}`]] : []),
          ...(d.ids.pensionPinLast4 ? [["Pension PIN", `•••• ${d.ids.pensionPinLast4}${d.ids.pfa ? ` (${d.ids.pfa})` : ""}`]] : []),
        ].map(([k, v]) => (
          <div key={k} className="flex gap-2">
            <dt className="w-24 shrink-0 text-slate-500">{k}</dt>
            <dd className="min-w-0 text-kc-ink">{v}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-5 grid gap-5 md:grid-cols-2">
        <section>
          <h3 className="mb-1 rounded-lg bg-kc-sky/50 px-2 py-1 text-sm font-semibold text-kc-navy">Earnings</h3>
          <dl className="px-2 text-sm">
            {row("Basic pay", p.basic)}
            {p.allowances.map((a, i) => row(a.name, a.amount, false, `a${i}`))}
            {(p.bonuses || []).map((b, i) => row(b.name, b.amount, false, `b${i}`))}
            {p.unpaidDeduction > 0 && row(`Unpaid days (${p.unpaidDays})`, p.unpaidDeduction, true)}
            <div className="mt-1 flex justify-between border-t border-slate-200 pt-1 font-semibold">
              <dt>Gross pay</dt>
              <dd className="tabular-nums">{naira(p.gross)}</dd>
            </div>
          </dl>
        </section>
        <section>
          <h3 className="mb-1 rounded-lg bg-kc-sky/50 px-2 py-1 text-sm font-semibold text-kc-navy">Deductions</h3>
          <dl className="px-2 text-sm">
            {deductions.length ? deductions : <p className="py-1 text-slate-500">None</p>}
            <div className="mt-1 flex justify-between border-t border-slate-200 pt-1 font-semibold">
              <dt>Total deductions</dt>
              <dd className="tabular-nums">{naira(p.totalDeductions)}</dd>
            </div>
          </dl>
        </section>
      </div>

      <div className="mt-5 flex items-center justify-between rounded-xl bg-kc-navy px-4 py-3 text-white">
        <span className="font-semibold">Take-home pay</span>
        <span className="font-display text-xl font-semibold tabular-nums">{naira(p.net)}</span>
      </div>
      {p.employerPension > 0 && <p className="mt-2 text-xs text-slate-500">The school also paid {naira(p.employerPension)} into your pension.</p>}

      {d.ytd.months > 0 && (
        <section className="mt-4">
          <h3 className="text-sm font-semibold text-kc-navy">Year to date ({d.period.slice(0, 4)})</h3>
          <dl className="mt-1 grid grid-cols-2 gap-x-6 text-sm sm:grid-cols-4">
            {[
              [`Gross (${d.ytd.months} mo)`, d.ytd.gross],
              ["PAYE", d.ytd.paye],
              ["Pension", d.ytd.pension],
              ["Take-home", d.ytd.net],
            ].map(([k, v]) => (
              <div key={k as string}>
                <dt className="text-xs text-slate-500">{k}</dt>
                <dd className="tabular-nums text-kc-ink">{naira(v as number)}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </article>
  );
}
