"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ArrowLeft, Banknote, CalendarRange, CheckCircle2, Landmark, Loader2, Lock, RefreshCw, RotateCcw, Trash2, Users, Wallet } from "lucide-react";
import toast from "react-hot-toast";
import { ConfirmDialog, EmptyState, LoadingBlock, StatTile, btn, inputClass } from "@/components/dashboard-ui";
import { Field, LinesEditor, Modal, PayslipPreview, Toggle, api } from "@/components/payroll/PayrollUi";
import PayslipView, { DownloadPayslips } from "@/components/payroll/PayslipView";
import { addMonths, maskAccount, monthlyPayslip, naira, periodLabel, type Allowance, type PayLine, type PayrollSettings, type Payslip, type PayslipDocument } from "@/utils/payroll";

type Totals = { people?: number; gross?: number; net?: number; paye?: number; pension?: number; employerPension?: number; nhf?: number; employerCost?: number };
type Run = {
  id: string;
  period: string;
  status: "draft" | "approved";
  workingDays: number;
  payDate: string;
  settings: PayrollSettings;
  totals: Totals;
  createdAt: string | null;
  createdBy: string;
  approvedAt: string | null;
  approvedBy: string;
  reopened: { at: string | null; by: string; reason: string }[];
};
type Item = {
  id: string;
  userId: string;
  name: string;
  role: string;
  gradeName: string;
  basic: number;
  allowances: Allowance[];
  deductions: PayLine[];
  annualRent: number;
  paye: boolean;
  pension: boolean;
  nhf: boolean;
  included: boolean;
  bonuses: PayLine[];
  oneOffDeductions: PayLine[];
  unpaidDays: number;
  note: string;
  bank: { name: string; accountLast4: string; accountName: string };
  payslip: Payslip | null;
};
type Detail = { run: Run; items: Item[]; leftOut: { id: string; name: string; reason: string }[]; canEdit: boolean; canApprove: boolean };
type ListData = { runs: Run[]; periods: { now: string; from: string; to: string }; taken: string[] };

const ROLE_LABEL: Record<string, string> = { "school-leader": "School leader", "learning-specialist": "Learning specialist", teacher: "Teacher", staff: "Staff", bursar: "Bursar / Accountant" };
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "");
const dayLabel = (ymd: string) => (ymd ? new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "");

function StatusChip({ status }: { status: Run["status"] }) {
  return status === "approved" ? (
    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
      <Lock className="h-3 w-3" aria-hidden="true" /> Approved
    </span>
  ) : (
    <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800 ring-1 ring-amber-200">Draft</span>
  );
}

export default function PayRuns({ schoolId, canEdit, who, onGoToStaff }: { schoolId: string; canEdit: boolean; who: string; onGoToStaff: () => void }) {
  const [list, setList] = useState<ListData | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [period, setPeriod] = useState("");
  const [starting, setStarting] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await api(`/api/payroll/runs?schoolId=${schoolId}`, "GET");
      setList(d);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't load the pay runs");
    }
  }, [schoolId]);
  useEffect(() => {
    load();
  }, [load]);

  const choices = useMemo(() => {
    if (!list) return [];
    const out: string[] = [];
    for (let p = list.periods.to; p >= list.periods.from; p = addMonths(p, -1)) if (!list.taken.includes(p)) out.push(p);
    return out;
  }, [list]);
  useEffect(() => {
    if (!list || (period && choices.includes(period))) return;
    setPeriod(choices.includes(list.periods.now) ? list.periods.now : choices[0] || "");
  }, [list, choices, period]);

  if (openId) return <RunDetail schoolId={schoolId} runId={openId} who={who} onBack={() => (setOpenId(null), load())} />;
  if (!list) return <LoadingBlock label="Loading pay runs…" />;

  const start = async () => {
    if (!period) return;
    setStarting(true);
    try {
      const d = await api("/api/payroll/runs", "POST", { schoolId, period });
      toast.success(`Started the ${periodLabel(period)} payroll`);
      setOpenId(d.run.id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't start the payroll");
    } finally {
      setStarting(false);
    }
  };

  return (
    <>
      {canEdit && (
        <div className="mb-5 flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm">
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold text-kc-ink">Start a month&apos;s payroll</h2>
            <p className="text-sm text-slate-500">Everyone on payroll is added with their current pay details. You can then add bonuses, unpaid days and one-off deductions before approving.</p>
          </div>
          {choices.length ? (
            <div className="flex flex-wrap items-center gap-2">
              <label className="sr-only" htmlFor="pr-period">Month</label>
              <select id="pr-period" className={`${inputClass} w-44`} value={period} onChange={(e) => setPeriod(e.target.value)}>
                {choices.map((p) => (
                  <option key={p} value={p}>{periodLabel(p)}</option>
                ))}
              </select>
              <button type="button" className={btn.primary} onClick={start} disabled={starting || !period}>
                {starting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <CalendarRange className="h-4 w-4" aria-hidden="true" />} Start payroll
              </button>
            </div>
          ) : (
            <p className="text-sm text-slate-500">Every month from the last year already has a payroll.</p>
          )}
        </div>
      )}

      {list.runs.length === 0 ? (
        <EmptyState
          icon={CalendarRange}
          title="No payroll yet"
          text={canEdit ? "Add pay details for your staff, then start this month's payroll above." : "Nothing has been run yet."}
          action={
            canEdit ? (
              <button type="button" className={btn.secondary} onClick={onGoToStaff}>
                <Users className="h-4 w-4" aria-hidden="true" /> Staff pay details
              </button>
            ) : undefined
          }
        />
      ) : (
        <ul className="space-y-2">
          {list.runs.map((r) => (
            <li key={r.id}>
              <button type="button" onClick={() => setOpenId(r.id)} className="flex w-full flex-wrap items-center gap-x-6 gap-y-2 rounded-2xl border border-slate-200/70 bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
                <span className="min-w-[10rem] flex-1">
                  <span className="flex items-center gap-2">
                    <span className="font-display text-lg font-semibold text-kc-ink">{periodLabel(r.period)}</span>
                    <StatusChip status={r.status} />
                  </span>
                  <span className="block text-xs text-slate-500">
                    {r.status === "approved" ? `Approved by ${r.approvedBy || "—"} on ${when(r.approvedAt)}` : `Started by ${r.createdBy || "—"} on ${when(r.createdAt)}`}
                  </span>
                </span>
                <Figure label="Staff" value={String(r.totals.people || 0)} />
                <Figure label="Gross" value={naira(r.totals.gross || 0)} />
                <Figure label="Take-home" value={naira(r.totals.net || 0)} strong />
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Figure({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <span className="text-right">
      <span className="block text-xs text-slate-500">{label}</span>
      <span className={`tabular-nums ${strong ? "font-semibold text-kc-ink" : "text-slate-700"}`}>{value}</span>
    </span>
  );
}

// ---- One month ------------------------------------------------------------------------------

function RunDetail({ schoolId, runId, who, onBack }: { schoolId: string; runId: string; who: string; onBack: () => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [busy, setBusy] = useState(false);
  const [adjusting, setAdjusting] = useState<Item | null>(null);
  const [slipFor, setSlipFor] = useState<Item | null>(null);
  const [confirm, setConfirm] = useState<"approve" | "reopen" | "delete" | null>(null);
  const [reason, setReason] = useState("");
  const back = useRef(onBack);
  back.current = onBack;

  const load = useCallback(async () => {
    try {
      setD(await api(`/api/payroll/runs/${runId}?schoolId=${schoolId}`, "GET"));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't load the payroll");
      back.current();
    }
  }, [runId, schoolId]);
  useEffect(() => {
    load();
  }, [load]);

  if (!d) return <LoadingBlock label="Loading payroll…" />;
  const { run } = d;
  const label = `${periodLabel(run.period)} payroll`;
  const included = d.items.filter((i) => i.included);
  const noBank = included.filter((i) => !i.bank.accountLast4);
  const negative = included.filter((i) => (i.payslip?.net ?? 0) < 0);
  const t = run.totals;

  const act = async (action: "refresh" | "approve" | "reopen") => {
    if (action === "reopen" && reason.trim().length < 3) return toast.error("Say why you're reopening it");
    setBusy(true);
    try {
      const res = await api(`/api/payroll/runs/${runId}`, "POST", { schoolId, action, reason });
      setD(res);
      setConfirm(null);
      setReason("");
      if (action === "refresh") {
        const r = res.refreshed || { added: 0, removed: [] };
        toast.success(`Updated from current pay details${r.added ? `: ${r.added} added` : ""}${r.removed?.length ? `, ${r.removed.length} removed` : ""}`);
      } else toast.success(action === "approve" ? `${label} approved` : `${label} reopened`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    setBusy(true);
    try {
      await api(`/api/payroll/runs/${runId}?schoolId=${schoolId}`, "DELETE");
      toast.success(`Deleted the draft ${label}`);
      onBack();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't delete");
      setBusy(false);
    }
  };

  return (
    <>
      <button type="button" className={`${btn.ghost} mb-3 !px-2`} onClick={onBack}>
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> All months
      </button>

      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex flex-wrap items-center gap-2 font-display text-2xl font-semibold text-kc-ink">
            {label} <StatusChip status={run.status} />
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Pay day {dayLabel(run.payDate)} · {run.workingDays} school days
            {run.status === "approved" ? ` · approved by ${run.approvedBy || "—"} on ${when(run.approvedAt)}` : ` · started by ${run.createdBy || "—"}`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {d.canEdit && (
            <>
              <button type="button" className={btn.secondary} onClick={() => act("refresh")} disabled={busy} title="Take everyone's pay details as they are now. Bonuses and other changes for this month stay.">
                <RefreshCw className="h-4 w-4" aria-hidden="true" /> Refresh pay details
              </button>
              <button type="button" className={btn.danger} onClick={() => setConfirm("delete")} disabled={busy}>
                <Trash2 className="h-4 w-4" aria-hidden="true" /> Delete draft
              </button>
              {d.canApprove && (
                <button type="button" className={btn.primary} onClick={() => setConfirm("approve")} disabled={busy || !included.length || negative.length > 0}>
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Approve
                </button>
              )}
            </>
          )}
          {run.status === "approved" && (
            <DownloadPayslips
              label="Download payslips (PDF)"
              docs={async () => (await api(`/api/payroll/runs/${runId}/payslips?schoolId=${schoolId}`, "GET")).payslips as PayslipDocument[]}
            />
          )}
          {run.status === "approved" && d.canApprove && (
            <button type="button" className={btn.secondary} onClick={() => setConfirm("reopen")} disabled={busy}>
              <RotateCcw className="h-4 w-4" aria-hidden="true" /> Reopen
            </button>
          )}
        </div>
      </div>

      {run.status === "draft" && !d.canApprove && d.canEdit && who === "admin" && (
        <p className="mb-4 rounded-xl border border-kc-navy/15 bg-kc-sky/40 px-4 py-3 text-sm text-slate-700">You can prepare this payroll, but only the school&apos;s leaders or bursar can approve it.</p>
      )}

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile icon={Users} label="Staff paid" value={t.people || 0} index={0} />
        <StatTile icon={Banknote} label="Gross pay" value={Math.round(t.gross || 0)} prefix="₦" tone="teal" index={1} />
        <StatTile icon={Wallet} label="Take-home pay" value={Math.round(t.net || 0)} prefix="₦" tone="leaf" note="What goes to staff accounts" index={2} />
        <StatTile icon={Landmark} label="School's cost" value={Math.round(t.employerCost || 0)} prefix="₦" tone="violet" note="Gross pay + school pension" index={3} />
      </div>
      {((t.paye || 0) > 0 || (t.pension || 0) > 0 || (t.nhf || 0) > 0) && (
        <p className="mb-4 text-sm text-slate-600">
          To pay to the government this month:{" "}
          {[
            (t.paye || 0) > 0 && `PAYE ${naira(t.paye || 0)}`,
            (t.pension || 0) + (t.employerPension || 0) > 0 && `pension ${naira((t.pension || 0) + (t.employerPension || 0))} (staff ${naira(t.pension || 0)} + school ${naira(t.employerPension || 0)})`,
            (t.nhf || 0) > 0 && `NHF ${naira(t.nhf || 0)}`,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      )}

      {(negative.length > 0 || noBank.length > 0 || d.leftOut.length > 0) && (
        <div className="mb-4 space-y-2 text-sm">
          {negative.length > 0 && (
            <Warn tone="red">Take-home pay is below zero for {negative.map((i) => i.name).join(", ")}. Lower a deduction before approving.</Warn>
          )}
          {noBank.length > 0 && <Warn>No bank account for {noBank.map((i) => i.name).join(", ")}. Add it under Staff pay, then refresh.</Warn>}
          {d.leftOut.length > 0 && (
            <Warn>
              Not in this payroll:{" "}
              {d.leftOut.map((l, i) => (
                <span key={l.id}>
                  {i > 0 && ", "}
                  {l.name} <span className="text-amber-700/80">({l.reason})</span>
                </span>
              ))}
            </Warn>
          )}
        </div>
      )}

      {run.reopened.length > 0 && (
        <details className="mb-4 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm text-slate-600">
          <summary className="cursor-pointer font-medium text-kc-ink">Reopened {run.reopened.length} time{run.reopened.length === 1 ? "" : "s"}</summary>
          <ul className="mt-2 space-y-1">
            {run.reopened.map((r, i) => (
              <li key={i}>
                {when(r.at)} by {r.by || "—"}: “{r.reason}”
              </li>
            ))}
          </ul>
        </details>
      )}

      <div className="overflow-x-auto rounded-2xl border border-slate-200/70 bg-white shadow-sm">
        <table className="w-full min-w-[54rem] text-sm">
          <caption className="sr-only">{label}</caption>
          <thead>
            <tr className="border-b border-slate-100 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
              <th scope="col" className="px-4 py-3">Staff</th>
              <th scope="col" className="px-3 py-3">This month</th>
              <th scope="col" className="px-3 py-3 text-right">Gross</th>
              <th scope="col" className="px-3 py-3 text-right">Deductions</th>
              <th scope="col" className="px-3 py-3 text-right">Take-home</th>
              <th scope="col" className="px-3 py-3">Bank</th>
              <th scope="col" className="px-3 py-3"><span className="sr-only">Adjust</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {d.items.map((i) => (
              <tr key={i.id} className={i.included ? "hover:bg-slate-50/60" : "bg-slate-50/70 text-slate-400"}>
                <th scope="row" className="px-4 py-3 text-left font-normal">
                  <span className={`block font-semibold ${i.included ? "text-kc-ink" : "text-slate-500 line-through"}`}>{i.name}</span>
                  <span className="text-xs text-slate-500">
                    {ROLE_LABEL[i.role] || i.role}
                    {i.gradeName ? ` · ${i.gradeName}` : ""}
                  </span>
                </th>
                <td className="px-3 py-3">
                  <span className="flex flex-wrap gap-1">
                    {!i.included && <Tag>Left out</Tag>}
                    {i.bonuses.length > 0 && <Tag tone="leaf">Bonus</Tag>}
                    {i.unpaidDays > 0 && <Tag tone="sun">{i.unpaidDays} unpaid day{i.unpaidDays === 1 ? "" : "s"}</Tag>}
                    {i.oneOffDeductions.length > 0 && <Tag tone="sun">One-off deduction</Tag>}
                    {i.note && <Tag>Note</Tag>}
                  </span>
                </td>
                <td className="px-3 py-3 text-right tabular-nums">{i.included ? naira(i.payslip?.gross || 0) : "—"}</td>
                <td className="px-3 py-3 text-right tabular-nums text-slate-600">{i.included ? naira(i.payslip?.totalDeductions || 0) : "—"}</td>
                <td className={`px-3 py-3 text-right font-semibold tabular-nums ${(i.payslip?.net ?? 0) < 0 ? "text-red-700" : "text-kc-ink"}`}>{i.included ? naira(i.payslip?.net || 0) : "—"}</td>
                <td className="px-3 py-3 text-slate-600">
                  {i.bank.accountLast4 ? (
                    <span>
                      {i.bank.name || "Bank"} <span className="tabular-nums text-slate-400">{maskAccount(i.bank.accountLast4)}</span>
                    </span>
                  ) : (
                    <span className="text-amber-700">No account</span>
                  )}
                </td>
                <td className="px-3 py-3 text-right">
                  {run.status === "approved" ? (
                    i.included && (
                      <button type="button" className={btn.ghost} onClick={() => setSlipFor(i)} aria-label={`Payslip for ${i.name}`}>
                        Payslip
                      </button>
                    )
                  ) : (
                    <button type="button" className={btn.ghost} onClick={() => setAdjusting(i)} aria-label={`${d.canEdit ? "Adjust" : "View"} ${i.name}`}>
                      {d.canEdit ? "Adjust" : "View"}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {adjusting && (
        <AdjustModal
          schoolId={schoolId}
          run={run}
          item={adjusting}
          canEdit={d.canEdit}
          onClose={() => setAdjusting(null)}
          onSaved={async () => {
            setAdjusting(null);
            await load();
          }}
        />
      )}
      {slipFor && <PayslipModal itemId={slipFor.id} name={slipFor.name} onClose={() => setSlipFor(null)} />}
      {confirm === "approve" && (
        <ConfirmDialog
          title={`Approve the ${label}?`}
          tone="primary"
          confirmLabel="Approve"
          busy={busy}
          message={
            <>
              <p>
                {included.length} staff, take-home pay {naira(t.net || 0)}. Once approved, the payroll is locked.
              </p>
              {noBank.length > 0 && <p className="mt-2 text-amber-800">{noBank.length} of them have no bank account yet.</p>}
            </>
          }
          onCancel={() => setConfirm(null)}
          onConfirm={() => act("approve")}
        />
      )}
      {confirm === "reopen" && (
        <ConfirmDialog
          title={`Reopen the ${label}?`}
          tone="primary"
          confirmLabel="Reopen"
          busy={busy}
          message={
            <label className="block">
              <span className="mb-1 block">It goes back to draft so it can be changed. Say why (this is kept in the record):</span>
              <textarea className={inputClass} rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Tolu's overtime was missed" />
            </label>
          }
          onCancel={() => (setConfirm(null), setReason(""))}
          onConfirm={() => act("reopen")}
        />
      )}
      {confirm === "delete" && <ConfirmDialog title={`Delete the draft ${label}?`} message="This removes the draft and this month's bonuses and adjustments. Pay details aren't affected." busy={busy} onCancel={() => setConfirm(null)} onConfirm={remove} />}
    </>
  );
}

function PayslipModal({ itemId, name, onClose }: { itemId: string; name: string; onClose: () => void }) {
  const [doc, setDoc] = useState<PayslipDocument | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api(`/api/payroll/payslips/${itemId}`, "GET")
      .then((d) => setDoc(d.payslip))
      .catch((e) => setError(e instanceof Error ? e.message : "Couldn't load the payslip"));
  }, [itemId]);
  return (
    <Modal
      title={name}
      subtitle="Payslip"
      wide
      onClose={onClose}
      footer={
        <>
          <button type="button" className={btn.secondary} onClick={onClose}>Close</button>
          {doc && <DownloadPayslips docs={[doc]} className={btn.primary} />}
        </>
      }
    >
      {error ? <p className="text-sm text-red-700">{error}</p> : doc ? <PayslipView d={doc} /> : <LoadingBlock label="Loading payslip…" />}
    </Modal>
  );
}

function Warn({ children, tone = "sun" }: { children: React.ReactNode; tone?: "sun" | "red" }) {
  return (
    <p className={`flex items-start gap-2 rounded-xl px-3 py-2 ring-1 ${tone === "red" ? "bg-red-50 text-red-800 ring-red-200" : "bg-amber-50 text-amber-900 ring-amber-200"}`}>
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

function Tag({ children, tone = "slate" }: { children: React.ReactNode; tone?: "slate" | "leaf" | "sun" }) {
  const cls = tone === "leaf" ? "bg-emerald-50 text-emerald-700" : tone === "sun" ? "bg-amber-50 text-amber-800" : "bg-slate-100 text-slate-600";
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${cls}`}>{children}</span>;
}

function AdjustModal({ schoolId, run, item, canEdit, onClose, onSaved }: { schoolId: string; run: Run; item: Item; canEdit: boolean; onClose: () => void; onSaved: () => void }) {
  const [included, setIncluded] = useState(item.included);
  const [bonuses, setBonuses] = useState<PayLine[]>(item.bonuses);
  const [oneOff, setOneOff] = useState<PayLine[]>(item.oneOffDeductions);
  const [unpaidDays, setUnpaidDays] = useState(item.unpaidDays);
  const [note, setNote] = useState(item.note);
  const [saving, setSaving] = useState(false);
  const preview = monthlyPayslip({ ...item, bonuses, oneOffDeductions: oneOff, unpaidDays, workingDays: run.workingDays }, run.settings);

  const save = async () => {
    setSaving(true);
    try {
      await api(`/api/payroll/runs/${run.id}/items/${item.id}`, "PUT", { schoolId, included, bonuses, oneOffDeductions: oneOff, unpaidDays, note });
      toast.success(`Saved ${item.name}`);
      onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={item.name}
      subtitle={`${periodLabel(run.period)} · ${ROLE_LABEL[item.role] || item.role}`}
      onClose={onClose}
      footer={
        canEdit ? (
          <>
            <button type="button" className={btn.secondary} onClick={onClose} disabled={saving}>Cancel</button>
            <button type="button" className={btn.primary} onClick={save} disabled={saving}>
              {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Save
            </button>
          </>
        ) : (
          <button type="button" className={btn.secondary} onClick={onClose}>Close</button>
        )
      }
    >
      <fieldset disabled={!canEdit} className="space-y-5">
        <Toggle checked={included} onChange={setIncluded} label="Pay this person this month" hint="Off: left out of this month only. Their pay details don't change." />
        {included && (
          <>
            <Field label="Unpaid days" hint={`Out of ${run.workingDays} school days this month. Each day takes 1/${run.workingDays} of the month's regular pay off. Half days are fine.`}>
              <input type="number" min={0} max={run.workingDays} step="0.5" inputMode="decimal" className={`${inputClass} sm:w-40`} value={unpaidDays || ""} placeholder="0" onChange={(e) => setUnpaidDays(e.target.value === "" ? 0 : Number(e.target.value))} />
            </Field>
            <LinesEditor title="Bonus or overtime" hint="Added to this month's pay and taxed." lines={bonuses} onChange={setBonuses} addLabel="Add bonus" />
            <LinesEditor title="One-off deductions" hint="Taken after tax this month only, e.g. an advance repayment." lines={oneOff} onChange={setOneOff} addLabel="Add deduction" />
          </>
        )}
        <Field label="Note">
          <textarea className={inputClass} rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </fieldset>
      {included && <PayslipPreview p={preview} title={`${periodLabel(run.period)} payslip`} />}
    </Modal>
  );
}
