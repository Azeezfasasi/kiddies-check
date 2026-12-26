"use client";

import { useCallback, useEffect, useState } from "react";
import { Clock, FileText, Lock } from "lucide-react";
import { EmptyState, LoadingBlock, PageHeader } from "@/components/dashboard-ui";
import PayslipView, { DownloadPayslips } from "@/components/payroll/PayslipView";
import { naira, type PayslipDocument } from "@/utils/payroll";

type Entry = { itemId: string; period: string; periodLabel: string; payDate: string; school: string; ready: boolean; net: number | null; gross: number | null };

/** Staff: their own payslips. Only theirs; amounts never go in notifications. */
export default function MyPayslipsPage() {
  const [list, setList] = useState<Entry[] | null>(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [doc, setDoc] = useState<PayslipDocument | null>(null);
  const [docError, setDocError] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/payroll/payslips");
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.message || "Couldn't load your payslips");
        setList(d.payslips);
        const wanted = new URLSearchParams(window.location.search).get("item");
        const first = (d.payslips as Entry[]).find((p) => p.itemId === wanted) || (d.payslips as Entry[]).find((p) => p.ready);
        setSelected(first?.itemId || null);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Couldn't load your payslips");
      }
    })();
  }, []);

  const open = useCallback(async (itemId: string) => {
    setDoc(null);
    setDocError("");
    try {
      const res = await fetch(`/api/payroll/payslips/${itemId}`);
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.message || "Couldn't load the payslip");
      setDoc(d.payslip);
    } catch (e) {
      setDocError(e instanceof Error ? e.message : "Couldn't load the payslip");
    }
  }, []);
  useEffect(() => {
    if (selected) open(selected);
  }, [selected, open]);

  if (error) return <EmptyState icon={Lock} title="Payslips aren't available" text={error} />;
  if (!list) return <LoadingBlock label="Loading your payslips…" />;
  const many = new Set(list.map((p) => p.school)).size > 1;

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader eyebrow="Account" title="My payslips" subtitle="Your payslips from your school's payroll. Only you (and your school's payroll team) can see them." />
      {list.length === 0 ? (
        <EmptyState icon={FileText} title="No payslips yet" text="Your payslip appears here once your school approves a month's payroll. We'll let you know when it's ready." />
      ) : (
        <div className="grid gap-5 lg:grid-cols-[18rem_1fr]">
          <nav aria-label="Months">
            <ul className="space-y-2">
              {list.map((p) => (
                <li key={p.itemId}>
                  <button
                    type="button"
                    onClick={() => setSelected(p.itemId)}
                    aria-current={selected === p.itemId ? "true" : undefined}
                    className={`flex w-full items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left transition ${selected === p.itemId ? "border-kc-navy bg-kc-sky/50" : "border-slate-200 bg-white hover:border-kc-navy/30"}`}
                  >
                    <span className="min-w-0">
                      <span className="block font-semibold text-kc-ink">{p.periodLabel}</span>
                      {many && <span className="block truncate text-xs text-slate-500">{p.school}</span>}
                    </span>
                    {p.ready ? (
                      <span className="shrink-0 font-semibold tabular-nums text-kc-ink">{naira(p.net || 0)}</span>
                    ) : (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">
                        <Clock className="h-3 w-3" aria-hidden="true" /> Being updated
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </nav>
          <div className="min-w-0">
            {docError ? (
              <EmptyState icon={Clock} title="Not ready yet" text={docError} />
            ) : !doc ? (
              <LoadingBlock label="Loading payslip…" />
            ) : (
              <>
                <div className="mb-3 flex justify-end">
                  <DownloadPayslips docs={[doc]} />
                </div>
                <PayslipView d={doc} />
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
