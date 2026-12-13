"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, Clock, Receipt, TrendingUp, Wallet } from "lucide-react";
import { SectionHeader, StatTile } from "@/components/dashboard-ui";

type Summary = {
  term: { session: string; term: string; label: string } | null;
  billed: number;
  collected: number;
  outstanding: number;
  collectionRate: number | null;
  bills: number;
  counts: { paid: number; partial: number; unpaid: number; waived: number };
  recentPayments: { billId: string; student: string; className: string; amount: number; method: string; receiptNo: string; paidAt: string }[];
  largestBalances: { billId: string; student: string; className: string; balance: number; status: string }[];
};

const naira = new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 });
const METHOD: Record<string, string> = { cash: "Cash", "bank-transfer": "Bank transfer", pos: "POS", cheque: "Cheque", online: "Online", other: "Other" };

/** The bursar / accountant's home: this term's fees at a glance. */
export default function BursarDashboard() {
  const [data, setData] = useState<Summary | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const schoolId = localStorage.getItem("activeSchoolId") || localStorage.getItem("schoolId");
    if (!schoolId) return setFailed(true);
    fetch(`/api/billing/summary?schoolId=${schoolId}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => setData(d))
      .catch(() => setFailed(true));
  }, []);

  if (failed) {
    return (
      <section className="mt-8 rounded-2xl border border-slate-200/70 bg-white p-6 text-center text-sm text-slate-500 shadow-sm">
        Billing isn&apos;t available right now. Open <Link href="/dashboard/billing" className="font-semibold text-kc-navy hover:underline">Student Bills</Link> to try again.
      </section>
    );
  }
  if (data && !data.term) {
    return (
      <section className="mt-8 rounded-2xl border border-slate-200/70 bg-white p-8 text-center shadow-sm">
        <Wallet className="mx-auto h-8 w-8 text-kc-navy" aria-hidden="true" />
        <p className="mt-3 font-display text-lg font-semibold text-kc-ink">No bills yet</p>
        <p className="mt-1 text-sm text-slate-500">Set the fees for each class, and bills are created for every pupil.</p>
        <Link href="/dashboard/billing/fee-setup" className="mt-4 inline-flex rounded-full bg-kc-navy px-5 py-2.5 text-sm font-semibold text-white hover:bg-kc-ink">
          Go to fee setup
        </Link>
      </section>
    );
  }

  const loading = !data;
  return (
    <section className="mt-8 space-y-6">
      <SectionHeader icon={Wallet} title="School fees" subtitle={data?.term ? `${data.term.label} · ${data.bills} bills` : "Loading…"} />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatTile icon={CheckCircle2} label="Collected" prefix="₦" value={data?.collected ?? 0} tone="leaf" loading={loading} index={0} />
        <StatTile icon={AlertCircle} label="Outstanding" prefix="₦" value={data?.outstanding ?? 0} tone="coral" loading={loading} index={1} />
        <StatTile icon={TrendingUp} label="Collection rate" value={data?.collectionRate ?? 0} suffix="%" decimals={0} tone="navy" note={data ? `of ${naira.format(data.billed)} billed` : undefined} loading={loading} index={2} />
        <StatTile
          icon={Clock}
          label="Still to pay"
          value={data ? data.counts.unpaid + data.counts.partial : 0}
          tone="sun"
          note={data ? `${data.counts.unpaid} unpaid · ${data.counts.partial} part-paid` : undefined}
          loading={loading}
          index={3}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200/70 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
            <h3 className="flex items-center gap-2 font-semibold text-kc-ink">
              <Receipt className="h-4 w-4 text-kc-navy" aria-hidden="true" /> Recent payments
            </h3>
            <Link href="/dashboard/billing/payments" className="text-sm font-semibold text-kc-navy hover:underline">
              All payments
            </Link>
          </div>
          {data && data.recentPayments.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-slate-500">No payments recorded this term yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {(data?.recentPayments ?? []).map((p) => (
                <li key={`${p.billId}-${p.receiptNo}`} className="flex items-center gap-3 px-5 py-3 text-sm">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-kc-ink">{p.student}</span>
                    <span className="block truncate text-xs text-slate-500">
                      {[p.className, METHOD[p.method] ?? p.method, p.receiptNo].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="block font-semibold tabular-nums text-emerald-700">{naira.format(p.amount)}</span>
                    <span className="block text-xs text-slate-400">{new Date(p.paidAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200/70 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
            <h3 className="flex items-center gap-2 font-semibold text-kc-ink">
              <AlertCircle className="h-4 w-4 text-rose-600" aria-hidden="true" /> Largest balances
            </h3>
            <Link href="/dashboard/billing" className="text-sm font-semibold text-kc-navy hover:underline">
              Student bills
            </Link>
          </div>
          {data && data.largestBalances.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-slate-500">Everyone has paid in full this term. 🎉</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {(data?.largestBalances ?? []).map((b) => (
                <li key={b.billId} className="flex items-center gap-3 px-5 py-3 text-sm">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-kc-ink">{b.student}</span>
                    <span className="block truncate text-xs text-slate-500">
                      {b.className} · {b.status === "partial" ? "Part-paid" : "Unpaid"}
                    </span>
                  </span>
                  <span className="font-semibold tabular-nums text-rose-700">{naira.format(b.balance)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
