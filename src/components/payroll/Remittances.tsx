"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CircleCheck, Clock, FileSpreadsheet, Landmark, Loader2 } from "lucide-react";
import toast from "react-hot-toast";
import { ConfirmDialog, EmptyState, LoadingBlock, btn, inputClass } from "@/components/dashboard-ui";
import { Field, Modal, api } from "@/components/payroll/PayrollUi";
import { naira, periodLabel, REMIT_KINDS, REMIT_LABEL, REMIT_TO, type RemitKind, type RemitRow } from "@/utils/payroll";
import { XLSX_TYPE, remitFileName, remitWorkbook, saveFile, yearFileName, yearWorkbook } from "@/utils/payrollFiles";

type Kind = { amount: number; due: string; missing: string[]; recorded: { at: string; by: string; reference: string } | null };
type Month = { runId: string; period: string; payDate: string; people: number; kinds: Record<RemitKind, Kind> };
type Data = { year: number; years: number[]; months: Month[]; canRecord: boolean; files: { schoolName: string; you: string } };

const dayLabel = (ymd: string) => (ymd ? new Date(`${ymd.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "");
const todayYmd = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const ID_NAME: Record<RemitKind, string> = { paye: "tax ID", pension: "RSA PIN or PFA", nhf: "NHF number" };

export default function Remittances({ schoolId }: { schoolId: string }) {
  const [d, setD] = useState<Data | null>(null);
  const [year, setYear] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState<{ m: Month; kind: RemitKind } | null>(null);
  const [clearing, setClearing] = useState<{ m: Month; kind: RemitKind } | null>(null);

  const load = useCallback(async () => {
    try {
      setD(await api(`/api/payroll/remittances?schoolId=${schoolId}${year ? `&year=${year}` : ""}`, "GET"));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't load remittances");
    }
  }, [schoolId, year]);
  useEffect(() => {
    load();
  }, [load]);

  if (!d) return <LoadingBlock label="Loading remittances…" />;
  const info = () => ({ schoolName: d.files.schoolName, downloadedBy: d.files.you, downloadedOn: new Date().toLocaleString("en-GB") });

  const schedule = async (m: Month, kind: RemitKind) => {
    setBusy(true);
    try {
      const f = (await api(`/api/payroll/runs/${m.runId}/remittance?schoolId=${schoolId}&kind=${kind}`, "GET")) as { rows: RemitRow[]; period: string; payDate: string };
      saveFile(await remitWorkbook(kind, f.rows, f, info()), remitFileName(kind, d.files.schoolName, m.period), XLSX_TYPE);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't make the schedule");
    } finally {
      setBusy(false);
    }
  };
  const yearly = async () => {
    setBusy(true);
    try {
      const f = (await api(`/api/payroll/remittances/year?schoolId=${schoolId}&year=${d.year}`, "GET")) as { rows: (RemitRow & { months: string[] })[]; periods: string[] };
      saveFile(await yearWorkbook(d.year, f.rows, f.periods, info()), yearFileName(d.files.schoolName, d.year), XLSX_TYPE);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't make the yearly summary");
    } finally {
      setBusy(false);
    }
  };
  const save = async (m: Month, kind: RemitKind, body: Record<string, unknown>) => {
    setBusy(true);
    try {
      await api(`/api/payroll/runs/${m.runId}`, "POST", { schoolId, action: "remit", kind, ...body });
      toast.success(body.undo ? `Cleared the ${REMIT_LABEL[kind]} record` : `Recorded ${REMIT_LABEL[kind]} for ${periodLabel(m.period)}`);
      setRecording(null);
      setClearing(null);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save");
    } finally {
      setBusy(false);
    }
  };

  const today = todayYmd();
  const owed = d.months.flatMap((m) => REMIT_KINDS.filter((k) => m.kinds[k].amount > 0 && !m.kinds[k].recorded).map((k) => ({ m, k })));
  const overdue = owed.filter(({ m, k }) => m.kinds[k].due < today);

  return (
    <>
      <div className="mb-5 flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm">
        <div className="min-w-[15rem] flex-1">
          <h2 className="font-semibold text-kc-ink">Paying PAYE, pension and NHF</h2>
          <p className="text-sm text-slate-500">
            From approved payroll. PAYE goes to the State Internal Revenue Service, pension to each person&apos;s PFA and NHF to FMBN. Download a schedule to send with each payment, then record it here.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="remit-year">Year</label>
          <select id="remit-year" className={`${inputClass} w-28`} value={d.year} onChange={(e) => setYear(Number(e.target.value))}>
            {d.years.map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
          <button type="button" className={btn.secondary} onClick={yearly} disabled={busy || !d.months.length} title="Each person's totals for the year, for the annual PAYE return">
            <FileSpreadsheet className="h-4 w-4" aria-hidden="true" /> {d.year} summary (Excel)
          </button>
        </div>
      </div>

      {overdue.length > 0 && (
        <p className="mb-4 flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800 ring-1 ring-red-200" role="status">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Not recorded and past the usual due date: {overdue.map(({ m, k }) => `${REMIT_LABEL[k]} for ${periodLabel(m.period)}`).join(", ")}. Late payment can attract penalties.
          </span>
        </p>
      )}

      {d.months.length === 0 ? (
        <EmptyState icon={Landmark} title={`No approved payroll in ${d.year}`} text="Once a month's payroll is approved, what to pay over shows here." />
      ) : (
        <ul className="space-y-3">
          {[...d.months].reverse().map((m) => (
            <li key={m.runId} className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm">
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-display text-lg font-semibold text-kc-ink">{periodLabel(m.period)}</h3>
                <span className="text-xs text-slate-500">
                  Pay day {dayLabel(m.payDate)} · {m.people} staff
                </span>
              </div>
              <div className="grid gap-3 md:grid-cols-3">
                {REMIT_KINDS.map((k) => (
                  <KindCard
                    key={k}
                    kind={k}
                    v={m.kinds[k]}
                    today={today}
                    busy={busy}
                    canRecord={d.canRecord}
                    onSchedule={() => schedule(m, k)}
                    onRecord={() => setRecording({ m, kind: k })}
                    onClear={() => setClearing({ m, kind: k })}
                  />
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}

      {recording && <RecordModal m={recording.m} kind={recording.kind} busy={busy} onClose={() => setRecording(null)} onSave={(date, reference) => save(recording.m, recording.kind, { date, reference })} />}
      {clearing && (
        <ConfirmDialog
          title={`Clear the ${REMIT_LABEL[clearing.kind]} record for ${periodLabel(clearing.m.period)}?`}
          message="Only if it was recorded by mistake. The record of who cleared it is kept."
          confirmLabel="Clear record"
          busy={busy}
          onCancel={() => setClearing(null)}
          onConfirm={() => save(clearing.m, clearing.kind, { undo: true })}
        />
      )}
    </>
  );
}

function KindCard({ kind, v, today, busy, canRecord, onSchedule, onRecord, onClear }: { kind: RemitKind; v: Kind; today: string; busy: boolean; canRecord: boolean; onSchedule: () => void; onRecord: () => void; onClear: () => void }) {
  const none = v.amount <= 0;
  const late = !none && !v.recorded && v.due < today;
  return (
    <section aria-label={REMIT_LABEL[kind]} className={`flex flex-col rounded-xl border p-3 ${late ? "border-red-200 bg-red-50/40" : "border-slate-200"}`}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-semibold text-kc-ink">{REMIT_LABEL[kind]}</span>
        <span className={`tabular-nums ${none ? "text-sm text-slate-400" : "font-semibold text-kc-ink"}`}>{none ? "Nothing to pay" : naira(v.amount)}</span>
      </div>
      {!none && (
        <>
          <p className="mt-2 text-xs">
            {v.recorded ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700 ring-1 ring-emerald-200">
                <CircleCheck className="h-3 w-3" aria-hidden="true" /> Paid {dayLabel(v.recorded.at)}
              </span>
            ) : late ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 font-semibold text-red-700 ring-1 ring-red-200">
                <AlertTriangle className="h-3 w-3" aria-hidden="true" /> Overdue: due {dayLabel(v.due)}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 font-semibold text-amber-800 ring-1 ring-amber-200">
                <Clock className="h-3 w-3" aria-hidden="true" /> Due by {dayLabel(v.due)}
              </span>
            )}
          </p>
          {v.recorded && (
            <p className="mt-1 break-words text-xs text-slate-500">
              Ref. {v.recorded.reference}
              {v.recorded.by ? ` · recorded by ${v.recorded.by}` : ""}
            </p>
          )}
          {v.missing.length > 0 && (
            <p className="mt-1 text-xs text-amber-800" title={v.missing.join(", ")}>
              No {ID_NAME[kind]} for {v.missing.length <= 3 ? v.missing.join(", ") : `${v.missing.length} staff`}
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-2 pt-1">
            <button type="button" className={`${btn.secondary} !px-3 !py-1.5 text-xs`} onClick={onSchedule} disabled={busy} aria-label={`Download ${REMIT_LABEL[kind]} schedule`}>
              <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" /> Schedule
            </button>
            {canRecord &&
              (v.recorded ? (
                <button type="button" className={`${btn.ghost} !px-3 !py-1.5 text-xs`} onClick={onClear} disabled={busy} aria-label={`Clear ${REMIT_LABEL[kind]} record`}>
                  Clear
                </button>
              ) : (
                <button type="button" className={`${btn.primary} !px-3 !py-1.5 text-xs`} onClick={onRecord} disabled={busy} aria-label={`Record ${REMIT_LABEL[kind]} payment`}>
                  Record payment
                </button>
              ))}
          </div>
        </>
      )}
    </section>
  );
}

function RecordModal({ m, kind, busy, onClose, onSave }: { m: Month; kind: RemitKind; busy: boolean; onClose: () => void; onSave: (date: string, reference: string) => void }) {
  const [date, setDate] = useState(todayYmd());
  const [reference, setReference] = useState("");
  return (
    <Modal
      title={`${REMIT_LABEL[kind]} for ${periodLabel(m.period)}`}
      subtitle={naira(m.kinds[kind].amount)}
      onClose={onClose}
      footer={
        <>
          <button type="button" className={btn.secondary} onClick={onClose} disabled={busy}>Cancel</button>
          <button type="button" className={btn.primary} onClick={() => onSave(date, reference)} disabled={busy || !date || reference.trim().length < 3}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Save
          </button>
        </>
      }
    >
      <p className="mb-4 text-sm text-slate-600">Record that you paid this to {REMIT_TO[kind]}.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Date paid">
          <input type="date" className={inputClass} value={date} min={`${m.period}-01`} max={todayYmd()} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Reference or receipt number">
          <input className={inputClass} value={reference} maxLength={80} onChange={(e) => setReference(e.target.value)} placeholder="e.g. LIRS-2026-001234" />
        </Field>
      </div>
    </Modal>
  );
}
