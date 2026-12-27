"use client";

import { useEffect, type ComponentType, type ReactNode } from "react";
import { Plus, Trash2, Wallet, X } from "lucide-react";
import { btn, inputClass } from "@/components/dashboard-ui";
import { ALLOWANCE_KINDS, ALLOWANCE_LABEL, naira, type AllowanceKind, type PayLine, type Payslip } from "@/utils/payroll";

/** Shared pieces of the payroll pages. */

export async function api(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || d.success === false) throw new Error(d.message || "Something went wrong");
  return d;
}

/** A payslip's lines: earnings, deductions and take-home pay. */
export function PayslipPreview({ p, title = "This month's estimate" }: { p: Payslip; title?: string }) {
  const line = (label: string, v: number, minus = false, key?: string | number) => (
    <div key={key} className="flex justify-between gap-3">
      <dt className="text-slate-600">{label}</dt>
      <dd className="tabular-nums text-kc-ink">
        {minus && v > 0 ? "−" : ""}
        {naira(v)}
      </dd>
    </div>
  );
  return (
    <section className="rounded-2xl border border-kc-navy/15 bg-kc-sky/40 p-4" aria-label={title}>
      <h3 className="mb-2 text-sm font-semibold text-kc-ink">{title}</h3>
      <dl className="space-y-1 text-sm">
        {line("Basic pay", p.basic)}
        {p.allowances.map((a, i) => line(a.name, a.amount, false, `a${i}`))}
        {(p.bonuses || []).map((b, i) => line(b.name, b.amount, false, `b${i}`))}
        {p.unpaidDeduction > 0 && line(`Unpaid days (${p.unpaidDays})`, p.unpaidDeduction, true)}
        <div className="border-t border-kc-navy/10 pt-1 font-semibold">{line("Gross pay", p.gross)}</div>
        {p.pension > 0 && line("Pension", p.pension, true)}
        {p.nhf > 0 && line("NHF", p.nhf, true)}
        {p.paye > 0 && line("PAYE tax", p.paye, true)}
        {p.otherDeductions.map((d, i) => line(d.name, d.amount, true, `d${i}`))}
        {(p.oneOffDeductions || []).map((d, i) => line(d.name, d.amount, true, `o${i}`))}
        <div className={`flex justify-between gap-3 border-t border-kc-navy/10 pt-1 text-base font-semibold ${p.net < 0 ? "text-red-700" : "text-kc-ink"}`}>
          <dt>Take-home pay</dt>
          <dd className="tabular-nums">{naira(p.net)}</dd>
        </div>
        {p.net < 0 && <p className="text-xs font-medium text-red-700">Deductions are more than the pay. Lower a deduction before approving.</p>}
        {p.employerPension > 0 && <p className="pt-1 text-xs text-slate-500">The school also pays {naira(p.employerPension)} pension on top.</p>}
      </dl>
    </section>
  );
}


export function Modal({ title, subtitle, onClose, children, footer, wide = false, icon: Icon = Wallet }: { title: string; subtitle?: string; onClose: () => void; children: ReactNode; footer: ReactNode; wide?: boolean; icon?: ComponentType<{ className?: string }> }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="pr-modal-title">
      <div className="absolute inset-0 bg-kc-ink/50 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <div className={`kc-anim-drop relative flex max-h-[92vh] w-full ${wide ? "max-w-3xl" : "max-w-xl"} flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl`}>
        <div className="flex items-start gap-3 border-b border-slate-100 bg-gradient-to-br from-kc-sky/70 via-white to-kc-cream/60 px-5 py-4">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-kc-navy text-white">
            <Icon className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="pr-modal-title" className="font-display text-lg font-semibold text-kc-ink">{title}</h2>
            {subtitle && <p className="text-sm text-slate-500">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} className={btn.icon} aria-label="Close">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">{children}</div>
        <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3">{footer}</div>
      </div>
    </div>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</h3>
      {children}
    </section>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-kc-ink">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

export function MoneyInput({ value, onChange, className = "" }: { value: number; onChange: (v: number) => void; className?: string }) {
  return (
    <div className={`relative ${className}`}>
      <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-slate-400">₦</span>
      <input type="number" min={0} step="0.01" inputMode="decimal" className={`${inputClass} pl-8 tabular-nums`} value={value || ""} placeholder="0" onChange={(e) => onChange(e.target.value === "" ? 0 : Number(e.target.value))} />
    </div>
  );
}

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <input type="checkbox" className="peer sr-only" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span aria-hidden="true" className={`relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition peer-focus-visible:ring-2 peer-focus-visible:ring-kc-navy/40 ${checked ? "bg-kc-navy" : "bg-slate-300"}`}>
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${checked ? "left-[1.375rem]" : "left-0.5"}`} />
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-medium text-kc-ink">{label}</span>
        {hint && <span className="block text-xs text-slate-500">{hint}</span>}
      </span>
    </label>
  );
}

export function LinesEditor({ title, hint, lines, withKind = false, onChange, addLabel }: { title: string; hint?: string; lines: (PayLine & { kind?: AllowanceKind })[]; withKind?: boolean; onChange: (v: (PayLine & { kind?: AllowanceKind })[]) => void; addLabel: string }) {
  const update = (i: number, patch: Partial<PayLine & { kind: AllowanceKind }>) => onChange(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  return (
    <div>
      <p className="text-sm font-medium text-kc-ink">{title}</p>
      {hint && <p className="text-xs text-slate-500">{hint}</p>}
      <ul className="mt-2 space-y-2">
        {lines.map((l, i) => (
          <li key={i} className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
            {withKind && (
              <select
                aria-label="Type"
                className={`${inputClass} sm:w-32`}
                value={l.kind || "other"}
                onChange={(e) => {
                  const kind = e.target.value as AllowanceKind;
                  update(i, { kind, name: !l.name || Object.values(ALLOWANCE_LABEL).includes(l.name) ? (kind === "other" ? "" : ALLOWANCE_LABEL[kind]) : l.name });
                }}
              >
                {ALLOWANCE_KINDS.map((k) => (
                  <option key={k} value={k}>{ALLOWANCE_LABEL[k]}</option>
                ))}
              </select>
            )}
            <input aria-label="Name" className={`${inputClass} min-w-0 flex-1`} value={l.name} placeholder="Name" maxLength={60} onChange={(e) => update(i, { name: e.target.value })} />
            <MoneyInput value={l.amount} onChange={(v) => update(i, { amount: v })} className="w-36" />
            <button type="button" className={btn.icon} aria-label={`Remove ${l.name || "line"}`} onClick={() => onChange(lines.filter((_, j) => j !== i))}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className={`${btn.ghost} mt-1 !px-2`} onClick={() => onChange([...lines, withKind ? { name: lines.length ? "" : "Housing", kind: lines.length ? "other" : "housing", amount: 0 } : { name: "", amount: 0 }])}>
        <Plus className="h-4 w-4" aria-hidden="true" /> {addLabel}
      </button>
    </div>
  );
}
