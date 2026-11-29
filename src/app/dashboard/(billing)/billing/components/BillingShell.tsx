"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarX, Loader, ShieldAlert, Wallet } from "lucide-react";
import { STATUS_META, TERM_LABELS, canViewBilling } from "./billingUtils";
import type { ComponentType, ReactNode } from "react";

const TABS = [
  { href: "/dashboard/billing", label: "Student Bills" },
  { href: "/dashboard/billing/fee-setup", label: "Fee Setup" },
  { href: "/dashboard/billing/payments", label: "Payment History" },
];

const selectClass =
  "w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15";

export default function BillingShell({ scope, title, description, actions, children }) {
  const pathname = usePathname();

  if (scope.initialised && !canViewBilling(scope.role)) {
    return (
      <EmptyState
        icon={ShieldAlert}
        title="Access restricted"
        message="Your role does not have access to billing."
      />
    );
  }

  return (
    <div>
      <div className="max-w-7xl mx-auto">
        <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between motion-safe:animate-kc-fade-up">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.16em] text-kc-leaf">
              <Wallet className="h-3.5 w-3.5" aria-hidden="true" /> Billing
            </p>
            <h1 className="font-display text-2xl font-semibold tracking-tight text-kc-ink sm:text-3xl">{title}</h1>
            <p className="mt-1 text-sm text-slate-500 sm:text-base">{description}</p>
          </div>
          {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
        </div>

        <div className="mb-5 flex gap-1 overflow-x-auto rounded-xl bg-white p-1 ring-1 ring-slate-200 sm:w-fit" role="tablist" aria-label="Billing sections">
          {TABS.map((tab) => {
            const active = pathname === tab.href;
            return (
              <Link
                key={tab.href}
                href={tab.href}
                role="tab"
                aria-selected={active}
                className={`whitespace-nowrap rounded-lg px-4 py-2 text-sm font-semibold transition ${
                  active ? "bg-kc-navy text-white shadow-sm" : "text-slate-600 hover:bg-slate-100 hover:text-kc-ink"
                }`}
              >
                {tab.label}
              </Link>
            );
          })}
        </div>

        <div className="bg-white rounded-xl shadow-sm border border-slate-100 p-4 md:p-5 mb-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1">School</label>
              {scope.role === "admin" ? (
                <select value={scope.schoolId} onChange={(e) => scope.selectSchool(e.target.value)} className={selectClass}>
                  {scope.schools.length === 0 && <option value="">No schools found</option>}
                  {scope.schools.map((s) => (
                    <option key={s._id} value={s._id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-slate-50 text-slate-700">
                  {scope.schoolName || (scope.initialised ? "No school assigned" : "Loading your school…")}
                </div>
              )}
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1">
                Academic Session
              </label>
              <select value={scope.academicSession} onChange={(e) => scope.selectSession(e.target.value)} className={selectClass}>
                {scope.sessions.length === 0 && <option value="">No sessions configured</option>}
                {scope.sessions.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1">Term</label>
              <select value={scope.term} onChange={(e) => scope.setTerm(e.target.value)} className={selectClass}>
                {scope.termsForSession.length === 0 && <option value="">No terms</option>}
                {scope.termsForSession.map((t) => (
                  <option key={t} value={t}>
                    {TERM_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {!scope.initialised ? (
          <div className="flex items-center justify-center py-20">
            <Loader className="w-8 h-8 text-kc-navy animate-spin" />
          </div>
        ) : scope.sessions.length === 0 ? (
          <EmptyState
            icon={CalendarX}
            title="No academic calendar yet"
            message="Billing runs per term. Add the academic session and its terms in Academic Calendar first."
            inline
          />
        ) : (
          children
        )}
      </div>
    </div>
  );
}

interface EmptyStateProps {
  icon: ComponentType<{ className?: string }>;
  title: ReactNode;
  message: ReactNode;
  action?: ReactNode;
  inline?: boolean;
}

export function EmptyState({ icon: Icon, title, message, action, inline = false }: EmptyStateProps) {
  return (
    <div className={inline ? "" : "min-h-[60vh] flex items-center justify-center p-4"}>
      <div className="mx-auto max-w-xl rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
        <span className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-kc-sky text-kc-navy">
          <Icon className="h-7 w-7" />
        </span>
        <h2 className="font-display text-xl font-semibold text-kc-ink">{title}</h2>
        <p className="text-slate-500 mt-1 text-sm">{message}</p>
        {action && <div className="mt-5">{action}</div>}
      </div>
    </div>
  );
}

interface StatCardProps {
  label: ReactNode;
  value: ReactNode;
  sub?: ReactNode;
  tone?: "blue" | "green" | "red" | "amber" | "slate";
  icon?: ComponentType<{ className?: string }>;
}

export function StatCard({ label, value, sub, tone = "blue", icon: Icon }: StatCardProps) {
  const tones = {
    blue: "bg-kc-sky text-kc-navy",
    green: "bg-emerald-50 text-emerald-700",
    red: "bg-rose-50 text-rose-700",
    amber: "bg-amber-50 text-amber-700",
    slate: "bg-slate-100 text-slate-600",
  };
  return (
    <div className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md md:p-5 motion-safe:animate-kc-fade-up">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-slate-500">{label}</p>
          <p className="mt-1 break-words font-display text-2xl font-semibold tracking-tight text-kc-ink md:text-[1.75rem]">{value}</p>
          {sub && <p className="text-xs text-slate-500 mt-1">{sub}</p>}
        </div>
        {Icon && (
          <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tones[tone]}`}>
            <Icon className="w-5 h-5" />
          </div>
        )}
      </div>
    </div>
  );
}

export function StatusBadge({ status }) {
  const meta = STATUS_META[status] || STATUS_META.unpaid;
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full border text-xs font-semibold whitespace-nowrap ${meta.className}`}>
      {meta.label}
    </span>
  );
}
