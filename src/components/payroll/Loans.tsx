"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { HandCoins, Loader2, Plus } from "lucide-react";
import toast from "react-hot-toast";
import { ConfirmDialog, EmptyState, LoadingBlock, btn, inputClass } from "@/components/dashboard-ui";
import { Field, Modal, MoneyInput, api } from "@/components/payroll/PayrollUi";
import { addMonths, naira, periodLabel } from "@/utils/payroll";

type Loan = {
  id: string;
  userId: string;
  name: string;
  kind: "loan" | "advance";
  title: string;
  amount: number;
  monthly: number;
  startPeriod: string;
  status: "active" | "done" | "stopped";
  balance: number;
  repayments: { period: string; amount: number }[];
  note: string;
};
type Data = { loans: Loan[]; staff: { id: string; name: string }[]; periods: { now: string; from: string; to: string }; canEdit: boolean };

const STATUS: Record<Loan["status"], { label: string; cls: string }> = {
  active: { label: "Repaying", cls: "bg-amber-50 text-amber-800 ring-amber-200" },
  done: { label: "Repaid", cls: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  stopped: { label: "Stopped", cls: "bg-slate-100 text-slate-600 ring-slate-200" },
};

export default function Loans({ schoolId }: { schoolId: string }) {
  const [d, setD] = useState<Data | null>(null);
  const [editing, setEditing] = useState<Loan | "new" | null>(null);
  const [show, setShow] = useState<"open" | "all">("open");

  const load = useCallback(async () => {
    try {
      setD(await api(`/api/payroll/loans?schoolId=${schoolId}`, "GET"));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't load loans");
    }
  }, [schoolId]);
  useEffect(() => {
    load();
  }, [load]);

  if (!d) return <LoadingBlock label="Loading loans…" />;
  const list = show === "open" ? d.loans.filter((l) => l.status === "active") : d.loans;
  const owed = d.loans.filter((l) => l.status === "active").reduce((t, l) => t + l.balance, 0);

  return (
    <>
      <div className="mb-5 flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm">
        <div className="min-w-[15rem] flex-1">
          <h2 className="font-semibold text-kc-ink">Loans and salary advances</h2>
          <p className="text-sm text-slate-500">
            Repayments come off pay each month from the first month you choose, after tax. The balance goes down when a month&apos;s payroll is approved. A draft payroll picks up new or changed loans when you refresh it.
          </p>
        </div>
        {d.canEdit && (
          <button type="button" className={btn.primary} onClick={() => setEditing("new")}>
            <Plus className="h-4 w-4" aria-hidden="true" /> Add loan or advance
          </button>
        )}
      </div>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1 rounded-full border border-slate-200 bg-white p-1" role="group" aria-label="Which loans">
          {(["open", "all"] as const).map((k) => (
            <button key={k} type="button" aria-pressed={show === k} onClick={() => setShow(k)} className={`rounded-full px-3 py-1 text-sm font-semibold ${show === k ? "bg-kc-navy text-white" : "text-slate-600 hover:bg-slate-100"}`}>
              {k === "open" ? "Being repaid" : "All"}
            </button>
          ))}
        </div>
        <p className="text-sm text-slate-600">
          Still owed: <span className="font-semibold tabular-nums text-kc-ink">{naira(owed)}</span>
        </p>
      </div>

      {list.length === 0 ? (
        <EmptyState icon={HandCoins} title={show === "open" ? "No loans being repaid" : "No loans yet"} text={d.canEdit ? "Add a loan or salary advance and its repayments come off pay automatically." : "Nothing recorded yet."} />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200/70 bg-white shadow-sm">
          <table className="w-full min-w-[46rem] text-sm">
            <caption className="sr-only">Loans and salary advances</caption>
            <thead>
              <tr className="border-b border-slate-100 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                <th scope="col" className="px-4 py-3">Staff</th>
                <th scope="col" className="px-3 py-3 text-right">Amount</th>
                <th scope="col" className="px-3 py-3 text-right">Monthly</th>
                <th scope="col" className="px-3 py-3 text-right">Balance</th>
                <th scope="col" className="px-3 py-3">From</th>
                <th scope="col" className="px-3 py-3">Status</th>
                <th scope="col" className="px-3 py-3"><span className="sr-only">Edit</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {list.map((l) => (
                <tr key={l.id} className="hover:bg-slate-50/60">
                  <th scope="row" className="px-4 py-3 text-left font-normal">
                    <span className="block font-semibold text-kc-ink">{l.name}</span>
                    <span className="text-xs text-slate-500">
                      {l.kind === "advance" ? "Advance" : "Loan"}: {l.title}
                    </span>
                  </th>
                  <td className="px-3 py-3 text-right tabular-nums">{naira(l.amount)}</td>
                  <td className="px-3 py-3 text-right tabular-nums text-slate-600">{naira(l.monthly)}</td>
                  <td className="px-3 py-3 text-right font-semibold tabular-nums text-kc-ink">{naira(l.balance)}</td>
                  <td className="px-3 py-3 text-slate-600">{periodLabel(l.startPeriod)}</td>
                  <td className="px-3 py-3">
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${STATUS[l.status].cls}`}>{STATUS[l.status].label}</span>
                  </td>
                  <td className="px-3 py-3 text-right">
                    <button type="button" className={btn.ghost} onClick={() => setEditing(l)} aria-label={`${d.canEdit ? "Edit" : "View"} ${l.name}'s ${l.kind}`}>
                      {d.canEdit ? "Edit" : "View"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <LoanModal
          schoolId={schoolId}
          data={d}
          loan={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await load();
          }}
        />
      )}
    </>
  );
}

function LoanModal({ schoolId, data, loan, onClose, onSaved }: { schoolId: string; data: Data; loan: Loan | null; onClose: () => void; onSaved: () => void }) {
  const [userId, setUserId] = useState(loan?.userId || "");
  const [kind, setKind] = useState<Loan["kind"]>(loan?.kind || "loan");
  const [title, setTitle] = useState(loan?.title || "");
  const [amount, setAmount] = useState(loan?.amount || 0);
  const [monthly, setMonthly] = useState(loan?.monthly || 0);
  const [start, setStart] = useState(loan?.startPeriod || data.periods.now);
  const [note, setNote] = useState(loan?.note || "");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<"stop" | "delete" | null>(null);
  const canEdit = data.canEdit;
  const repaid = loan ? loan.amount - loan.balance : 0;
  const months = useMemo(() => {
    const out: string[] = [];
    for (let p = data.periods.from; p <= data.periods.to; p = addMonths(p, 1)) out.push(p);
    return out;
  }, [data.periods]);
  const pay = kind === "advance" && !loan ? monthly || amount : monthly;
  const count = pay > 0 ? Math.ceil(Math.max(0, amount - repaid) / pay) : 0;

  const save = async (extra: Record<string, unknown> = {}) => {
    setBusy(true);
    try {
      if (loan) await api(`/api/payroll/loans/${loan.id}`, "PUT", { schoolId, name: title, amount, monthly, note, ...extra });
      else await api("/api/payroll/loans", "POST", { schoolId, userId, kind, name: title, amount, monthly: pay, startPeriod: start, note });
      toast.success(extra.status === "stopped" ? "Repayments stopped" : extra.status === "active" ? "Repayments restarted" : "Saved");
      onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save");
      setBusy(false);
    }
  };
  const remove = async () => {
    setBusy(true);
    try {
      await api(`/api/payroll/loans/${loan!.id}?schoolId=${schoolId}`, "DELETE");
      toast.success("Deleted");
      onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't delete");
      setBusy(false);
    }
  };

  return (
    <Modal
      title={loan ? `${loan.name}` : "Add a loan or advance"}
      subtitle={loan ? `${loan.kind === "advance" ? "Advance" : "Loan"} · balance ${naira(loan.balance)}` : undefined}
      onClose={onClose}
      footer={
        canEdit ? (
          <>
            {loan && loan.repayments.length === 0 && (
              <button type="button" className={`${btn.danger} mr-auto`} onClick={() => setConfirm("delete")} disabled={busy}>Delete</button>
            )}
            {loan && loan.repayments.length > 0 && loan.status === "active" && (
              <button type="button" className={`${btn.secondary} mr-auto`} onClick={() => setConfirm("stop")} disabled={busy}>Stop repayments</button>
            )}
            {loan && loan.status === "stopped" && loan.balance > 0 && (
              <button type="button" className={`${btn.secondary} mr-auto`} onClick={() => save({ status: "active" })} disabled={busy}>Restart repayments</button>
            )}
            <button type="button" className={btn.secondary} onClick={onClose} disabled={busy}>Cancel</button>
            <button type="button" className={btn.primary} onClick={() => save()} disabled={busy || (!loan && !userId) || amount <= 0 || (!loan && kind === "loan" && monthly <= 0)}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Save
            </button>
          </>
        ) : (
          <button type="button" className={btn.secondary} onClick={onClose}>Close</button>
        )
      }
    >
      <fieldset disabled={!canEdit} className="space-y-4">
        {!loan && (
          <>
            <Field label="Staff member">
              <select className={inputClass} value={userId} onChange={(e) => setUserId(e.target.value)}>
                <option value="">Choose…</option>
                {data.staff.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </Field>
            <fieldset>
              <legend className="mb-1 text-sm font-medium text-kc-ink">Type</legend>
              <div className="flex flex-wrap gap-2">
                {(["loan", "advance"] as const).map((k) => (
                  <label key={k} className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm ${kind === k ? "border-kc-navy bg-kc-sky/40" : "border-slate-200"}`}>
                    <input type="radio" name="loan-kind" checked={kind === k} onChange={() => setKind(k)} />
                    {k === "loan" ? "Loan (repaid over months)" : "Salary advance (usually repaid next month)"}
                  </label>
                ))}
              </div>
            </fieldset>
          </>
        )}
        <Field label="What it's for">
          <input className={inputClass} value={title} maxLength={40} onChange={(e) => setTitle(e.target.value)} placeholder={kind === "advance" ? "Salary advance" : "e.g. Rent loan"} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Amount" hint={loan && repaid > 0 ? `${naira(repaid)} repaid so far` : undefined}>
            <MoneyInput value={amount} onChange={setAmount} />
          </Field>
          <Field label="Monthly repayment" hint={kind === "advance" && !loan ? "Leave empty to take it all in one month" : undefined}>
            <MoneyInput value={monthly} onChange={setMonthly} />
          </Field>
        </div>
        {!loan && (
          <Field label="First month to repay">
            <select className={inputClass} value={start} onChange={(e) => setStart(e.target.value)}>
              {months.map((p) => (
                <option key={p} value={p}>{periodLabel(p)}</option>
              ))}
            </select>
          </Field>
        )}
        {count > 0 && amount > repaid && (
          <p className="rounded-xl bg-kc-sky/40 px-3 py-2 text-sm text-slate-700">
            {count === 1 ? "Repaid in one month." : `About ${count} monthly repayments${pay * count > amount - repaid ? `, the last one smaller` : ""}.`}
          </p>
        )}
        <Field label="Note">
          <textarea className={inputClass} rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </fieldset>
      {loan && loan.repayments.length > 0 && (
        <div className="mt-5">
          <h3 className="mb-2 text-sm font-semibold text-kc-ink">Repayments</h3>
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 text-sm">
            {loan.repayments.map((r, i) => (
              <li key={i} className="flex justify-between px-3 py-2">
                <span>{periodLabel(r.period)}</span>
                <span className="tabular-nums">{naira(r.amount)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {confirm === "stop" && (
        <ConfirmDialog title="Stop repayments?" message="No more repayments will be taken. What's been repaid stays on record, and you can restart it later." confirmLabel="Stop" busy={busy} onCancel={() => setConfirm(null)} onConfirm={() => save({ status: "stopped" })} />
      )}
      {confirm === "delete" && <ConfirmDialog title="Delete this loan?" message="Nothing has been repaid yet, so it's removed completely." busy={busy} onCancel={() => setConfirm(null)} onConfirm={remove} />}
    </Modal>
  );
}
