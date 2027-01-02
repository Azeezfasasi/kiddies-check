"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ArrowLeft, Banknote, CalendarRange, CalendarX, CheckCircle2, CircleCheck, Clock, FileSpreadsheet, Gift, Landmark, Loader2, Lock, RefreshCw, RotateCcw, Trash2, Users, Wallet, XCircle } from "lucide-react";
import toast from "react-hot-toast";
import { ConfirmDialog, EmptyState, LoadingBlock, StatTile, btn, inputClass } from "@/components/dashboard-ui";
import { Field, LinesEditor, Modal, MoneyInput, PayslipPreview, Toggle, api } from "@/components/payroll/PayrollUi";
import PayslipView, { DownloadPayslips } from "@/components/payroll/PayslipView";
import { addMonths, maskAccount, monthlyPayslip, naira, periodLabel, type Allowance, type BankRow, type PayLine, type PayrollSettings, type Payslip, type PayslipDocument } from "@/utils/payroll";
import { XLSX_TYPE, bankCsv, bankFileName, bankWorkbook, payrollFileName, payrollWorkbook, saveFile } from "@/utils/payrollFiles";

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
  paidAt: string | null;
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
  loans: { loan: string; name: string; amount: number }[];
  note: string;
  bank: { name: string; accountLast4: string; accountName: string };
  payslip: Payslip | null;
  payment: { status: PayStatus; at: string | null; reason: string };
};
type PayStatus = "pending" | "paid" | "failed";
type Suggestion = { absent: number; awayOther: number; days: number };
const THIRTEENTH = "13th month";
type Detail = {
  run: Run;
  items: Item[];
  leftOut: { id: string; name: string; reason: string }[];
  payments: Record<PayStatus, number> | null;
  attendance: { through: string; byItem: Record<string, Suggestion> } | null;
  files: { schoolName: string; you: string };
  canEdit: boolean;
  canApprove: boolean;
  /** "Someone else must approve": separate = in force at this school, youPrepared = you started or changed this payroll */
  approval?: { separate: boolean; youPrepared: boolean };
};
type ListData = { runs: Run[]; periods: { now: string; from: string; to: string }; taken: string[] };

const ROLE_LABEL: Record<string, string> = { "school-leader": "School leader", "learning-specialist": "Learning specialist", teacher: "Teacher", staff: "Staff", bursar: "Bursar / Accountant" };
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "");
const dayLabel = (ymd: string) => (ymd ? new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "");

function StatusChip({ status, paid = false }: { status: Run["status"]; paid?: boolean }) {
  if (status === "approved" && paid)
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-0.5 text-xs font-semibold text-white">
        <CircleCheck className="h-3 w-3" aria-hidden="true" /> Paid
      </span>
    );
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
                    <StatusChip status={r.status} paid={!!r.paidAt} />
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
  const [confirm, setConfirm] = useState<"approve" | "reopen" | "delete" | "pay-all" | "attendance" | null>(null);
  const [thirteenth, setThirteenth] = useState(false);
  const [paying, setPaying] = useState<Item | null>(null);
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
  const pay = d.payments;
  const anyPaid = (pay?.paid || 0) > 0;
  const unpaidCount = (pay?.pending || 0) + (pay?.failed || 0);
  const unpaidNet = included.filter((i) => i.payment.status !== "paid").reduce((s, i) => s + (i.payslip?.net || 0), 0);
  const suggestionFor = (i: Item) => (d.attendance && i.included ? d.attendance.byItem[i.id] : undefined);
  const toApply = included.filter((i) => {
    const s = suggestionFor(i);
    return s && s.days !== i.unpaidDays;
  });
  const has13th = included.some((i) => i.bonuses.some((b) => b.name === THIRTEENTH));
  const extra = async (action: "apply-attendance" | "thirteenth" | "thirteenth-remove", body: Record<string, unknown> = {}) => {
    setBusy(true);
    try {
      const res = await api(`/api/payroll/runs/${runId}`, "POST", { schoolId, action, ...body });
      setD(res);
      setConfirm(null);
      setThirteenth(false);
      toast.success(
        action === "apply-attendance"
          ? `Unpaid days set for ${res.applied} staff`
          : action === "thirteenth"
            ? `13th month added for ${res.thirteenth.people} staff (${naira(res.thirteenth.total)})`
            : "13th month removed"
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  };
  const fileInfo = () => ({ schoolName: d.files.schoolName, downloadedBy: d.files.you, downloadedOn: new Date().toLocaleString("en-GB") });

  const payment = async (ids: string[] | "unpaid", status: PayStatus, why = "") => {
    setBusy(true);
    try {
      setD(await api(`/api/payroll/runs/${runId}`, "POST", { schoolId, action: "payment", ids, status, reason: why }));
      setConfirm(null);
      setPaying(null);
      toast.success(status === "paid" ? "Marked as paid" : status === "failed" ? "Marked as failed" : "Marked as not yet paid");
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save");
      return false;
    } finally {
      setBusy(false);
    }
  };
  const downloadPayroll = async () => {
    try {
      const buf = await payrollWorkbook(run, d.items, fileInfo());
      saveFile(buf, payrollFileName(d.files.schoolName, run.period), XLSX_TYPE);
    } catch (e) {
      console.error(e);
      toast.error("Couldn't make the Excel file");
    }
  };
  const downloadBank = async (kind: "xlsx" | "csv") => {
    setBusy(true);
    try {
      const f = (await api(`/api/payroll/runs/${runId}/bank-file?schoolId=${schoolId}`, "GET")) as { rows: BankRow[]; skipped: { name: string; reason: string }[]; period: string; payDate: string };
      const name = bankFileName(d.files.schoolName, run.period, kind);
      if (kind === "csv") saveFile(bankCsv(f.rows, f.period), name, "text/csv;charset=utf-8");
      else saveFile(await bankWorkbook(f.rows, f.skipped, f, fileInfo()), name, XLSX_TYPE);
      toast.success(`Bank file ready: ${f.rows.length} staff${f.skipped.length ? ` (${f.skipped.length} not included)` : ""}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't make the bank file");
    } finally {
      setBusy(false);
    }
  };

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
            {label} <StatusChip status={run.status} paid={!!run.paidAt} />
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
              {d.canApprove && !(d.approval?.separate && d.approval.youPrepared) && (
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
          <button type="button" className={btn.secondary} onClick={downloadPayroll} disabled={busy}>
            <FileSpreadsheet className="h-4 w-4" aria-hidden="true" /> Payroll (Excel)
          </button>
          {run.status === "approved" && d.canApprove && !anyPaid && (
            <button type="button" className={btn.secondary} onClick={() => setConfirm("reopen")} disabled={busy}>
              <RotateCcw className="h-4 w-4" aria-hidden="true" /> Reopen
            </button>
          )}
        </div>
      </div>

      {run.status === "draft" && d.canApprove && d.approval?.separate && d.approval.youPrepared && (
        <p className="mb-4 rounded-xl border border-kc-navy/15 bg-kc-sky/40 px-4 py-3 text-sm text-slate-700">
          Your school needs someone else to approve this payroll, because you prepared it. Ask your school&apos;s other leader or bursar to check and approve it.
        </p>
      )}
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

      {run.status === "approved" && pay && (
        <section aria-labelledby="pr-pay-h" className="mb-4 rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <h3 id="pr-pay-h" className="font-semibold text-kc-ink">Paying staff</h3>
              <p className="mt-0.5 text-sm text-slate-500">
                {run.paidAt
                  ? `Everyone was marked as paid on ${when(run.paidAt)}.`
                  : d.canApprove
                    ? "Download the bank file and upload it to your bank. When the money has gone, mark staff as paid. Anyone whose payment fails goes into the next bank file."
                    : "The school's leaders or bursar download the bank file and record payments."}
              </p>
              <p className="mt-2 flex flex-wrap gap-2 text-xs">
                <PayChip status="paid" count={pay.paid} />
                {pay.failed > 0 && <PayChip status="failed" count={pay.failed} />}
                {pay.pending > 0 && <PayChip status="pending" count={pay.pending} />}
              </p>
            </div>
            {d.canApprove && unpaidCount > 0 && (
              <div className="flex flex-wrap gap-2">
                <button type="button" className={btn.secondary} onClick={() => downloadBank("xlsx")} disabled={busy} title="Excel file for your bank's bulk payment upload. Full account numbers.">
                  <Landmark className="h-4 w-4" aria-hidden="true" /> Bank file (Excel)
                </button>
                <button type="button" className={btn.secondary} onClick={() => downloadBank("csv")} disabled={busy} title="CSV file for your bank's bulk payment upload. Full account numbers.">
                  CSV
                </button>
                <button type="button" className={btn.primary} onClick={() => setConfirm("pay-all")} disabled={busy}>
                  <CircleCheck className="h-4 w-4" aria-hidden="true" /> Mark {pay.paid ? "the rest" : "all"} as paid
                </button>
              </div>
            )}
          </div>
          {anyPaid && d.canApprove && <p className="mt-3 text-xs text-slate-500">Money has gone out, so this payroll can no longer be reopened.</p>}
        </section>
      )}

      {d.canEdit && (
        <section aria-label="Before approving" className="mb-4 grid gap-3 md:grid-cols-2">
          <div className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm">
            <h3 className="flex items-center gap-2 font-semibold text-kc-ink">
              <CalendarX className="h-4 w-4 text-kc-navy" aria-hidden="true" /> Staff sign-in
            </h3>
            {!d.attendance ? (
              <p className="mt-1 text-sm text-slate-500">No staff sign-in recorded for this month yet, so there&apos;s nothing to suggest.</p>
            ) : toApply.length === 0 ? (
              <p className="mt-1 text-sm text-slate-500">Unpaid days match staff sign-in up to {dayLabel(d.attendance.through)}.</p>
            ) : (
              <>
                <p className="mt-1 text-sm text-slate-600">
                  Up to {dayLabel(d.attendance.through)}, sign-in suggests different unpaid days for {toApply.length} staff. Days with no sign-in and days away for &quot;other&quot; reasons count; sick, leave and official days don&apos;t.
                </p>
                <ul className="mt-2 space-y-0.5 text-sm text-slate-700">
                  {toApply.slice(0, 5).map((i) => {
                    const s = suggestionFor(i)!;
                    return (
                      <li key={i.id}>
                        {i.name}: {i.unpaidDays} → <span className="font-semibold">{s.days}</span> day{s.days === 1 ? "" : "s"}
                      </li>
                    );
                  })}
                  {toApply.length > 5 && <li className="text-slate-500">and {toApply.length - 5} more</li>}
                </ul>
                <button type="button" className={`${btn.secondary} mt-3`} onClick={() => setConfirm("attendance")} disabled={busy}>
                  Apply to all {toApply.length}
                </button>
              </>
            )}
          </div>
          <div className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm">
            <h3 className="flex items-center gap-2 font-semibold text-kc-ink">
              <Gift className="h-4 w-4 text-kc-navy" aria-hidden="true" /> 13th month
            </h3>
            <p className="mt-1 text-sm text-slate-500">{has13th ? "A 13th month bonus is in this payroll. It's taxed like any bonus." : "Add an extra month's pay as a bonus, usually in December. It's taxed like any bonus."}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className={btn.secondary} onClick={() => setThirteenth(true)} disabled={busy}>
                {has13th ? "Change 13th month" : "Add 13th month"}
              </button>
              {has13th && (
                <button type="button" className={btn.ghost} onClick={() => extra("thirteenth-remove")} disabled={busy}>
                  Remove
                </button>
              )}
            </div>
          </div>
        </section>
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
              {run.status === "approved" && <th scope="col" className="px-3 py-3">Payment</th>}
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
                    {i.bonuses.some((b) => b.name !== THIRTEENTH) && <Tag tone="leaf">Bonus</Tag>}
                    {i.unpaidDays > 0 && <Tag tone="sun">{i.unpaidDays} unpaid day{i.unpaidDays === 1 ? "" : "s"}</Tag>}
                    {i.oneOffDeductions.length > 0 && <Tag tone="sun">One-off deduction</Tag>}
                    {i.loans.some((l) => l.amount > 0) && <Tag tone="sun">Loan repayment</Tag>}
                    {i.bonuses.some((b) => b.name === THIRTEENTH) && <Tag tone="leaf">13th month</Tag>}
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
                {run.status === "approved" && (
                  <td className="px-3 py-3">
                    {i.included &&
                      (d.canApprove ? (
                        <button type="button" onClick={() => setPaying(i)} className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kc-navy" aria-label={`Payment for ${i.name}: ${PAY_LABEL[i.payment.status]}. Change`}>
                          <PayChip status={i.payment.status} reason={i.payment.reason} />
                        </button>
                      ) : (
                        <PayChip status={i.payment.status} reason={i.payment.reason} />
                      ))}
                  </td>
                )}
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
          suggestion={suggestionFor(adjusting)}
          canEdit={d.canEdit}
          onClose={() => setAdjusting(null)}
          onSaved={async () => {
            setAdjusting(null);
            await load();
          }}
        />
      )}
      {paying && <PaymentModal item={paying} busy={busy} onClose={() => setPaying(null)} onSave={(status, why) => payment([paying.id], status, why)} />}
      {confirm === "attendance" && (
        <ConfirmDialog
          title={`Set unpaid days for ${toApply.length} staff?`}
          tone="primary"
          confirmLabel="Apply"
          busy={busy}
          message="Each person's unpaid days become what staff sign-in suggests, and their pay is recalculated. You can still change anyone afterwards."
          onCancel={() => setConfirm(null)}
          onConfirm={() => extra("apply-attendance")}
        />
      )}
      {thirteenth && <ThirteenthModal busy={busy} onClose={() => setThirteenth(false)} onSave={(basis, prorate) => extra("thirteenth", { basis, prorate })} />}
      {confirm === "pay-all" && (
        <ConfirmDialog
          title={`Mark ${unpaidCount} staff as paid?`}
          tone="primary"
          confirmLabel="Mark as paid"
          busy={busy}
          message={
            <>
              <p>
                Take-home pay {naira(unpaidNet)}. Do this once your bank has sent the money{pay?.failed ? `, including the ${pay.failed} whose payment failed before` : ""}.
              </p>
              <p className="mt-2">Once anyone is marked as paid, this payroll can&apos;t be reopened. If a payment fails later, mark that person as failed.</p>
            </>
          }
          onCancel={() => setConfirm(null)}
          onConfirm={() => payment("unpaid", "paid")}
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

const PAY_LABEL: Record<PayStatus, string> = { paid: "Paid", failed: "Failed", pending: "Not yet paid" };

function PayChip({ status, count, reason }: { status: PayStatus; count?: number; reason?: string }) {
  const cls = status === "paid" ? "bg-emerald-50 text-emerald-700 ring-emerald-200" : status === "failed" ? "bg-red-50 text-red-700 ring-red-200" : "bg-slate-100 text-slate-600 ring-slate-200";
  const Icon = status === "paid" ? CircleCheck : status === "failed" ? XCircle : Clock;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${cls}`} title={reason || undefined}>
      <Icon className="h-3 w-3" aria-hidden="true" />
      {count !== undefined ? `${count} ${PAY_LABEL[status].toLowerCase()}` : PAY_LABEL[status]}
    </span>
  );
}

function PaymentModal({ item, busy, onClose, onSave }: { item: Item; busy: boolean; onClose: () => void; onSave: (status: PayStatus, reason: string) => Promise<boolean> }) {
  const [status, setStatus] = useState<PayStatus>(item.payment.status);
  const [reason, setReason] = useState(item.payment.reason);
  const options: { value: PayStatus; label: string; hint: string }[] = [
    { value: "paid", label: "Paid", hint: "The money reached their account." },
    { value: "failed", label: "Failed", hint: "The bank sent it back. They go into the next bank file." },
    { value: "pending", label: "Not yet paid", hint: "Use this to undo a mark made by mistake." },
  ];
  return (
    <Modal
      title={item.name}
      subtitle={`Payment · ${naira(item.payslip?.net || 0)}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className={btn.secondary} onClick={onClose} disabled={busy}>Cancel</button>
          <button type="button" className={btn.primary} onClick={() => onSave(status, reason)} disabled={busy || (status === item.payment.status && reason === item.payment.reason) || (status === "failed" && reason.trim().length < 3)}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Save
          </button>
        </>
      }
    >
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium text-kc-ink">Did the money reach {item.name}?</legend>
        {options.map((o) => (
          <label key={o.value} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${status === o.value ? "border-kc-navy bg-kc-sky/40" : "border-slate-200"}`}>
            <input type="radio" name="pay-status" className="mt-1" checked={status === o.value} onChange={() => setStatus(o.value)} />
            <span>
              <span className="block text-sm font-semibold text-kc-ink">{o.label}</span>
              <span className="block text-xs text-slate-500">{o.hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {status === "failed" && (
        <Field label="Why did it fail?">
          <input className={inputClass} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Wrong account number" />
        </Field>
      )}
      <p className="mt-4 text-xs text-slate-500">
        Bank: {item.bank.name || "—"} {maskAccount(item.bank.accountLast4)}
      </p>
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

function ThirteenthModal({ busy, onClose, onSave }: { busy: boolean; onClose: () => void; onSave: (basis: "basic" | "regular", prorate: boolean) => void }) {
  const [basis, setBasis] = useState<"basic" | "regular">("basic");
  const [prorate, setProrate] = useState(true);
  return (
    <Modal
      title="13th month"
      subtitle="Added as a bonus for everyone in this payroll"
      onClose={onClose}
      footer={
        <>
          <button type="button" className={btn.secondary} onClick={onClose} disabled={busy}>Cancel</button>
          <button type="button" className={btn.primary} onClick={() => onSave(basis, prorate)} disabled={busy}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Add
          </button>
        </>
      }
    >
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium text-kc-ink">How much?</legend>
        {(
          [
            ["basic", "One month's basic pay", "The most common choice."],
            ["regular", "One month's regular pay", "Basic pay plus allowances."],
          ] as const
        ).map(([v, label, hint]) => (
          <label key={v} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${basis === v ? "border-kc-navy bg-kc-sky/40" : "border-slate-200"}`}>
            <input type="radio" name="thirteenth-basis" className="mt-1" checked={basis === v} onChange={() => setBasis(v)} />
            <span>
              <span className="block text-sm font-semibold text-kc-ink">{label}</span>
              <span className="block text-xs text-slate-500">{hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <div className="mt-4">
        <Toggle checked={prorate} onChange={setProrate} label="Pro-rate for staff who started this year" hint="Someone who started in July gets 6/12. Uses the start date in their pay details." />
      </div>
      <p className="mt-4 text-xs text-slate-500">Adding it again replaces the earlier amount. Change anyone&apos;s amount under Adjust.</p>
    </Modal>
  );
}

function AdjustModal({ schoolId, run, item, suggestion, canEdit, onClose, onSaved }: { schoolId: string; run: Run; item: Item; suggestion?: Suggestion; canEdit: boolean; onClose: () => void; onSaved: () => void }) {
  const [included, setIncluded] = useState(item.included);
  const [bonuses, setBonuses] = useState<PayLine[]>(item.bonuses);
  const [oneOff, setOneOff] = useState<PayLine[]>(item.oneOffDeductions);
  const [unpaidDays, setUnpaidDays] = useState(item.unpaidDays);
  const [note, setNote] = useState(item.note);
  const [loans, setLoans] = useState(item.loans);
  const [saving, setSaving] = useState(false);
  const loanLines = loans.filter((l) => l.amount > 0).map((l) => ({ name: l.name, amount: l.amount }));
  const preview = monthlyPayslip({ ...item, bonuses, oneOffDeductions: [...oneOff, ...loanLines], unpaidDays, workingDays: run.workingDays }, run.settings);

  const save = async () => {
    setSaving(true);
    try {
      await api(`/api/payroll/runs/${run.id}/items/${item.id}`, "PUT", { schoolId, included, bonuses, oneOffDeductions: oneOff, unpaidDays, note, ...(item.loans.length ? { loans: loans.map((l) => ({ loan: l.loan, amount: l.amount })) } : {}) });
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
            {suggestion && (
              <p className="-mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                <span>
                  Staff sign-in: {suggestion.days} day{suggestion.days === 1 ? "" : "s"} ({suggestion.absent} with no sign-in{suggestion.awayOther ? `, ${suggestion.awayOther} away for another reason` : ""})
                </span>
                {suggestion.days !== unpaidDays && canEdit && (
                  <button type="button" className="font-semibold text-kc-navy underline-offset-2 hover:underline" onClick={() => setUnpaidDays(suggestion.days)}>
                    Use {suggestion.days}
                  </button>
                )}
              </p>
            )}
            {loans.length > 0 && (
              <div>
                <span className="mb-1 block text-sm font-medium text-kc-ink">Loan repayments</span>
                <span className="mb-2 block text-xs text-slate-500">Taken after tax. Set 0 to skip this month.</span>
                <div className="space-y-2">
                  {loans.map((l) => (
                    <label key={l.loan} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <span className="text-slate-700">{l.name}</span>
                      <MoneyInput className="w-40" value={l.amount} onChange={(v) => setLoans(loans.map((x) => (x.loan === l.loan ? { ...x, amount: v } : x)))} />
                    </label>
                  ))}
                </div>
              </div>
            )}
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
