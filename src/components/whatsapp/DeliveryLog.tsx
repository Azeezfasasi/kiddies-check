"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Check, CheckCheck, Clock, Eye, HelpCircle, Loader2, Mail, MinusCircle, RefreshCw, Send, XCircle } from "lucide-react";
import { Pager, btn, inputClass } from "@/components/dashboard-ui";
import { alertLabel } from "@/utils/whatsapp";

type Row = {
  id: string;
  kind: string;
  correction?: boolean;
  children?: string[];
  status: string;
  phone: string;
  parentName: string;
  schoolName?: string;
  reason: string;
  attempts: number;
  createdAt: string;
  nextAttemptAt: string | null;
  sentAt: string | null;
  deliveredAt: string | null;
  readAt: string | null;
};

/** Each status with an icon and words, so it never relies on colour alone. */
const STATUS: Record<string, { label: string; icon: typeof Check; tone: string }> = {
  queued: { label: "Waiting", icon: Clock, tone: "bg-slate-100 text-slate-700" },
  sending: { label: "Sending", icon: Send, tone: "bg-sky-50 text-sky-800" },
  sent: { label: "Sent", icon: Check, tone: "bg-sky-50 text-sky-800" },
  delivered: { label: "Delivered", icon: CheckCheck, tone: "bg-emerald-50 text-emerald-800" },
  read: { label: "Read", icon: Eye, tone: "bg-emerald-50 text-emerald-800" },
  failed: { label: "Failed", icon: XCircle, tone: "bg-red-50 text-red-800" },
  unknown: { label: "Unclear", icon: HelpCircle, tone: "bg-amber-50 text-amber-800" },
  skipped: { label: "Not sent", icon: MinusCircle, tone: "bg-slate-100 text-slate-700" },
  cancelled: { label: "Cancelled", icon: MinusCircle, tone: "bg-slate-100 text-slate-700" },
  emailed: { label: "Sent by email", icon: Mail, tone: "bg-sky-50 text-sky-800" },
};

/** Alerts held back by free mode still went out by email, so they are not failures. */
const rowStatus = (r: Row) => (r.status === "skipped" && r.reason.startsWith("Free mode: sent by email") ? "emailed" : r.status);

const FILTERS = [
  { value: "", label: "All messages" },
  { value: "problems", label: "Problems (failed, unclear, not sent)" },
  { value: "queued", label: "Waiting" },
  { value: "delivered", label: "Delivered" },
  { value: "read", label: "Read" },
  { value: "failed", label: "Failed" },
];

const fmt = (d: string | null) => (d ? new Date(d).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");

/** The WhatsApp delivery log, for one school (schoolId) or every school (all, platform admins). */
export default function DeliveryLog({ schoolId, all = false, refreshKey = 0 }: { schoolId?: string; all?: boolean; refreshKey?: number }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!all && !schoolId) return;
    setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams({ page: String(page), ...(status ? { status } : {}), ...(all ? { all: "1" } : { schoolId: schoolId! }) });
      const res = await fetch(`/api/whatsapp/log?${qs}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.message || "The delivery log couldn't be loaded.");
      setRows(json.rows);
      setTotal(json.total);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [all, schoolId, page, status]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor="wa-log-filter">Show</label>
        <select id="wa-log-filter" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className={`${inputClass} w-full sm:w-auto`}>
          {FILTERS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
        </select>
        <button type="button" onClick={load} disabled={loading} className={btn.secondary}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="h-4 w-4" aria-hidden="true" />} Refresh
        </button>
      </div>

      {error ? (
        <p className="mt-3 flex items-start gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-800"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{error}</p>
      ) : !rows ? (
        <p className="mt-3 text-sm text-slate-500">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="mt-3 rounded-xl bg-slate-50 p-4 text-sm text-slate-600">{status ? "No messages match this filter." : "No WhatsApp messages yet."}</p>
      ) : (
        <>
          <ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-100">
            {rows.map((r) => {
              const s = STATUS[rowStatus(r)] || STATUS.queued;
              const Icon = s.icon;
              const latest = r.readAt ? `Read ${fmt(r.readAt)}` : r.deliveredAt ? `Delivered ${fmt(r.deliveredAt)}` : r.sentAt ? `Sent ${fmt(r.sentAt)}` : r.nextAttemptAt ? `Next try ${fmt(r.nextAttemptAt)}` : `Queued ${fmt(r.createdAt)}`;
              return (
                <li key={r.id} className="p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium text-kc-ink">{r.parentName || "Parent"} <span className="font-normal text-slate-500">· {r.phone}</span></p>
                      <p className="text-xs text-slate-500">
                        {r.kind === "test" ? "Test message" : r.correction ? "Absence correction" : alertLabel(r.kind)}
                        {r.children?.length ? ` for ${r.children.join(", ")}` : ""}
                        {r.schoolName ? ` · ${r.schoolName}` : ""} · {latest}
                        {r.attempts > 1 ? ` · ${r.attempts} tries` : ""}
                      </p>
                    </div>
                    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${s.tone}`}>
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" /> {s.label}
                    </span>
                  </div>
                  {r.reason && <p className="mt-1 text-sm text-slate-600">{r.reason}</p>}
                </li>
              );
            })}
          </ul>
          <div className="mt-3">
            <Pager page={page} pageSize={20} total={total} onPage={setPage} noun="messages" />
          </div>
        </>
      )}
    </div>
  );
}
