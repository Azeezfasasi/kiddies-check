"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Banknote, Building2, CalendarRange, HandCoins, Info, Landmark, Layers, Loader2, Lock, Plus, Settings2, Trash2, Users, Wallet } from "lucide-react";
import toast from "react-hot-toast";
import { ConfirmDialog, EmptyState, LoadingBlock, PageHeader, SearchInput, StatTile, btn, inputClass } from "@/components/dashboard-ui";
import { Field, LinesEditor, Modal, MoneyInput, PayslipPreview, Section, Toggle, api } from "@/components/payroll/PayrollUi";
import PayRuns from "@/components/payroll/PayRuns";
import Remittances from "@/components/payroll/Remittances";
import Loans from "@/components/payroll/Loans";
import {
  NIGERIAN_BANKS,
  maskAccount,
  monthlyPayslip,
  naira,
  type Allowance,
  type PayGrade,
  type PayLine,
  type PayrollSettings,
  type Payslip,
} from "@/utils/payroll";

type Grade = PayGrade & { archived: boolean };
type Pay = {
  onPayroll: boolean;
  gradeId: string | null;
  basic: number;
  allowances: Allowance[];
  deductions: PayLine[];
  annualRent: number;
  paye: boolean;
  pension: boolean;
  nhf: boolean;
  bank: { name: string; accountLast4: string; accountName: string };
  pensionPin: string;
  pfa: string;
  taxId: string;
  nhfNumber: string;
  startDate: string;
  note: string;
};
type StaffRow = { id: string; name: string; email: string; role: string; avatar?: string; pay: Pay | null; payslip: Payslip | null };
type Data = {
  who: "admin" | "leader" | "bursar";
  canEdit: boolean;
  readOnlyReason: string;
  settings: PayrollSettings;
  /** "Someone else must approve": chosen = the setting, applies = in force (needs both a leader and a bursar) */
  approval: { chosen: boolean; applies: boolean };
  grades: Grade[];
  staff: StaffRow[];
  totals: { staff: number; onPayroll: number; notSetUp: number; missingBank: number; gross: number; net: number; employerCost: number; paye: number; pension: number; nhf: number };
};
type Tab = "runs" | "remit" | "loans" | "staff" | "grades" | "settings";

const ROLE_LABEL: Record<string, string> = { "school-leader": "School leader", "learning-specialist": "Learning specialist", teacher: "Teacher", staff: "Staff", bursar: "Bursar / Accountant" };
const EMPTY_PAY: Pay = {
  onPayroll: true,
  gradeId: null,
  basic: 0,
  allowances: [],
  deductions: [],
  annualRent: 0,
  paye: true,
  pension: true,
  nhf: true,
  bank: { name: "", accountLast4: "", accountName: "" },
  pensionPin: "",
  pfa: "",
  taxId: "",
  nhfNumber: "",
  startDate: "",
  note: "",
};

export default function PayrollPage() {
  const [schoolId, setSchoolId] = useState<string | null | undefined>(undefined);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("runs");

  useEffect(() => {
    setSchoolId(localStorage.getItem("activeSchoolId") || localStorage.getItem("schoolId"));
  }, []);

  const load = useCallback(async () => {
    if (!schoolId) return;
    try {
      const res = await fetch(`/api/payroll?schoolId=${schoolId}`);
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.message || "Couldn't load payroll");
      setData(d);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load payroll");
    }
  }, [schoolId]);
  useEffect(() => {
    load();
  }, [load]);

  if (schoolId === null) return <EmptyState icon={Building2} title="Choose a school first" text="Pick a school from the school switcher at the top of the page." />;
  if (error) return <EmptyState icon={Lock} title="Payroll isn't available" text={error} />;
  if (!data || !schoolId) return <LoadingBlock label="Loading payroll…" />;

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        eyebrow="School"
        title="Payroll"
        subtitle="Staff pay, pay grades and deductions. KiddiesCheck works out pay and keeps the records; your school pays staff through its own bank."
      />

      {!data.canEdit && (
        <p className="mb-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" role="status">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          {data.readOnlyReason || "You can view payroll but not change it."}
        </p>
      )}

      <div className="mb-5 flex gap-1 overflow-x-auto rounded-full border border-slate-200 bg-white p-1 sm:w-fit" role="tablist" aria-label="Payroll sections">
        {(
          [
            ["runs", "Monthly payroll", CalendarRange],
            ["remit", "Remittances", Landmark],
            ["loans", "Loans", HandCoins],
            ["staff", "Staff pay", Users],
            ["grades", "Pay grades", Layers],
            ["settings", "Tax & pension", Settings2],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition ${tab === key ? "bg-kc-navy text-white shadow" : "text-slate-600 hover:bg-slate-100"}`}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>

      {tab === "runs" && <PayRuns schoolId={schoolId} canEdit={data.canEdit} who={data.who} onGoToStaff={() => setTab("staff")} />}
      {tab === "remit" && <Remittances schoolId={schoolId} />}
      {tab === "loans" && <Loans schoolId={schoolId} />}
      {tab === "staff" && <StaffTab schoolId={schoolId} data={data} reload={load} goToGrades={() => setTab("grades")} />}
      {tab === "grades" && <GradesTab schoolId={schoolId} data={data} reload={load} />}
      {tab === "settings" && <SettingsTab schoolId={schoolId} data={data} reload={load} />}
    </div>
  );
}

// ---- Staff pay ------------------------------------------------------------------------------

function StaffTab({ schoolId, data, reload, goToGrades }: { schoolId: string; data: Data; reload: () => Promise<void>; goToGrades: () => void }) {
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<StaffRow | null>(null);
  const gradeName = useMemo(() => new Map(data.grades.map((g) => [g.id, g.name])), [data.grades]);
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return data.staff.filter((s) => !q || s.name.toLowerCase().includes(q) || s.email.toLowerCase().includes(q));
  }, [data.staff, query]);
  const t = data.totals;

  return (
    <>
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile icon={Users} label="On payroll" value={t.onPayroll} note={`of ${t.staff} staff`} index={0} />
        <StatTile icon={Banknote} label="Monthly gross pay" value={Math.round(t.gross)} prefix="₦" tone="teal" index={1} />
        <StatTile icon={Wallet} label="Take-home pay" value={Math.round(t.net)} prefix="₦" tone="leaf" note="After deductions" index={2} />
        <StatTile icon={Landmark} label="School's monthly cost" value={Math.round(t.employerCost)} prefix="₦" tone="violet" note="Gross pay + school pension" index={3} />
      </div>

      {(t.notSetUp > 0 || t.missingBank > 0) && (
        <div className="mb-4 flex flex-wrap gap-2 text-sm">
          {t.notSetUp > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 font-medium text-amber-800 ring-1 ring-amber-200">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" /> {t.notSetUp} staff without pay details
            </span>
          )}
          {t.missingBank > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 font-medium text-amber-800 ring-1 ring-amber-200">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" /> {t.missingBank} on payroll without a bank account
            </span>
          )}
        </div>
      )}

      <div className="rounded-2xl border border-slate-200/70 bg-white shadow-sm">
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4">
          <SearchInput value={query} onChange={setQuery} placeholder="Search staff" label="Search staff" />
          {data.grades.length === 0 && data.canEdit && (
            <button type="button" className={btn.ghost} onClick={goToGrades}>
              <Layers className="h-4 w-4" aria-hidden="true" /> Set up pay grades (optional)
            </button>
          )}
        </div>
        {data.staff.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500">No staff yet. Invite your teachers and staff first; they appear here once they join.</p>
        ) : rows.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500">No staff match.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[52rem] text-sm">
              <caption className="sr-only">Staff pay</caption>
              <thead>
                <tr className="border-b border-slate-100 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <th scope="col" className="px-4 py-3">Staff</th>
                  <th scope="col" className="px-3 py-3">Grade</th>
                  <th scope="col" className="px-3 py-3 text-right">Gross</th>
                  <th scope="col" className="px-3 py-3 text-right">Deductions</th>
                  <th scope="col" className="px-3 py-3 text-right">Take-home</th>
                  <th scope="col" className="px-3 py-3">Bank</th>
                  <th scope="col" className="px-3 py-3"><span className="sr-only">Edit</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/60">
                    <th scope="row" className="px-4 py-3 text-left font-normal">
                      <span className="block font-semibold text-kc-ink">{s.name}</span>
                      <span className="text-xs text-slate-500">{ROLE_LABEL[s.role] || s.role}</span>
                    </th>
                    {!s.pay ? (
                      <td colSpan={5} className="px-3 py-3 text-slate-500">
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">Not set up</span>
                      </td>
                    ) : !s.pay.onPayroll ? (
                      <td colSpan={5} className="px-3 py-3 text-slate-500">
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">Off payroll</span>
                      </td>
                    ) : (
                      <>
                        <td className="px-3 py-3 text-slate-600">{s.pay.gradeId ? gradeName.get(s.pay.gradeId) || "—" : <span className="text-slate-400">Own pay</span>}</td>
                        <td className="px-3 py-3 text-right tabular-nums text-kc-ink">{naira(s.payslip?.gross || 0)}</td>
                        <td className="px-3 py-3 text-right tabular-nums text-slate-600">{naira(s.payslip?.totalDeductions || 0)}</td>
                        <td className="px-3 py-3 text-right font-semibold tabular-nums text-kc-ink">{naira(s.payslip?.net || 0)}</td>
                        <td className="px-3 py-3 text-slate-600">
                          {s.pay.bank.accountLast4 ? (
                            <span>
                              {s.pay.bank.name || "Bank"} <span className="tabular-nums text-slate-400">{maskAccount(s.pay.bank.accountLast4)}</span>
                            </span>
                          ) : (
                            <span className="text-amber-700">No account</span>
                          )}
                        </td>
                      </>
                    )}
                    <td className="px-3 py-3 text-right">
                      <button type="button" className={btn.ghost} onClick={() => setEditing(s)} aria-label={`${data.canEdit ? (s.pay ? "Edit" : "Set up") : "View"} pay for ${s.name}`}>
                        {data.canEdit ? (s.pay ? "Edit" : "Set up") : "View"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <p className="mt-3 text-xs text-slate-500">Amounts are this month&apos;s estimate from each person&apos;s pay details. Bank account numbers are never shown in full.</p>

      {editing && (
        <StaffPayModal
          schoolId={schoolId}
          row={editing}
          data={data}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await reload();
          }}
        />
      )}
    </>
  );
}

function StaffPayModal({ schoolId, row, data, onClose, onSaved }: { schoolId: string; row: StaffRow; data: Data; onClose: () => void; onSaved: () => void }) {
  const [pay, setPay] = useState<Pay>(row.pay || EMPTY_PAY);
  const [accountNumber, setAccountNumber] = useState("");
  const [saving, setSaving] = useState(false);
  const ro = !data.canEdit;
  const s = data.settings;
  const grade = data.grades.find((g) => g.id === pay.gradeId) || null;
  const preview = monthlyPayslip({ ...pay, grade }, s);
  const set = <K extends keyof Pay>(k: K, v: Pay[K]) => setPay((p) => ({ ...p, [k]: v }));

  const save = async () => {
    const acct = accountNumber.replace(/\s+/g, "");
    if (acct && !/^\d{10}$/.test(acct)) return toast.error("The account number must be 10 digits");
    setSaving(true);
    try {
      await api(`/api/payroll/staff/${row.id}`, "PUT", {
        schoolId,
        ...pay,
        basic: pay.gradeId ? 0 : pay.basic,
        bank: { name: pay.bank.name, accountName: pay.bank.accountName, ...(acct ? { accountNumber: acct } : {}) },
      });
      toast.success(`Saved pay details for ${row.name}`);
      onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={row.name}
      subtitle={`${ROLE_LABEL[row.role] || row.role} · pay details`}
      onClose={onClose}
      footer={
        ro ? (
          <button type="button" className={btn.secondary} onClick={onClose}>Close</button>
        ) : (
          <>
            <button type="button" className={btn.secondary} onClick={onClose} disabled={saving}>Cancel</button>
            <button type="button" className={btn.primary} onClick={save} disabled={saving}>
              {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Save
            </button>
          </>
        )
      }
    >
      <fieldset disabled={ro} className="space-y-5">
        <Toggle checked={pay.onPayroll} onChange={(v) => set("onPayroll", v)} label="On payroll" hint="Off: kept on record but left out of the monthly payroll (e.g. on unpaid leave)." />

        <Section title="Pay">
          <Field label="Pay grade">
            <select className={inputClass} value={pay.gradeId || ""} onChange={(e) => set("gradeId", e.target.value || null)}>
              <option value="">No grade: set this person&apos;s own pay</option>
              {data.grades.filter((g) => !g.archived || g.id === pay.gradeId).map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} ({naira(g.basic)} basic){g.archived ? " · archived" : ""}
                </option>
              ))}
            </select>
          </Field>
          {grade ? (
            <p className="rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-600">
              Basic pay {naira(grade.basic)}
              {grade.allowances.length > 0 && <> + {grade.allowances.map((a) => `${a.name} ${naira(a.amount)}`).join(", ")}</>} from the grade.
            </p>
          ) : (
            <Field label="Basic pay (monthly)">
              <MoneyInput value={pay.basic} onChange={(v) => set("basic", v)} />
            </Field>
          )}
          <LinesEditor title={grade ? "Extra allowances" : "Allowances"} lines={pay.allowances} withKind onChange={(v) => set("allowances", v as Allowance[])} addLabel="Add allowance" />
          <LinesEditor title="Regular deductions" hint="Loan repayments, cooperative and so on, taken every month." lines={pay.deductions} onChange={(v) => set("deductions", v)} addLabel="Add deduction" />
        </Section>

        {(s.paye.enabled || s.pension.enabled || s.nhf.enabled) && (
          <Section title="Tax and pension">
            {s.pension.enabled && <Toggle checked={pay.pension} onChange={(v) => set("pension", v)} label={`Pension (${s.pension.employeeRate}% staff, ${s.pension.employerRate}% school)`} />}
            {s.nhf.enabled && <Toggle checked={pay.nhf} onChange={(v) => set("nhf", v)} label={`NHF (${s.nhf.rate}% of basic pay)`} />}
            {s.paye.enabled && (
              <>
                <Toggle checked={pay.paye} onChange={(v) => set("paye", v)} label="PAYE income tax" />
                {pay.paye && (
                  <Field label="Yearly rent paid (for rent relief)" hint="Optional. 20% of rent comes off taxable pay, up to ₦500,000 a year. Keep the tenancy agreement or receipts.">
                    <MoneyInput value={pay.annualRent} onChange={(v) => set("annualRent", v)} />
                  </Field>
                )}
              </>
            )}
          </Section>
        )}

        <Section title="Bank account">
          <Field label="Bank">
            <input className={inputClass} list="kc-banks" value={pay.bank.name} onChange={(e) => set("bank", { ...pay.bank, name: e.target.value })} placeholder="Choose or type the bank" maxLength={60} />
            <datalist id="kc-banks">
              {NIGERIAN_BANKS.map((b) => (
                <option key={b} value={b} />
              ))}
            </datalist>
          </Field>
          <Field label="Account number" hint={pay.bank.accountLast4 ? `Saved: ${maskAccount(pay.bank.accountLast4)}. Type a new number only to change it.` : "10 digits."}>
            <input
              className={inputClass}
              inputMode="numeric"
              autoComplete="off"
              value={accountNumber}
              onChange={(e) => setAccountNumber(e.target.value.replace(/[^\d ]/g, "").slice(0, 12))}
              placeholder={pay.bank.accountLast4 ? maskAccount(pay.bank.accountLast4) : "0123456789"}
            />
          </Field>
          <Field label="Account name">
            <input className={inputClass} value={pay.bank.accountName} onChange={(e) => set("bank", { ...pay.bank, accountName: e.target.value })} maxLength={100} />
          </Field>
        </Section>

        <Section title="Other details">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Pension PIN (RSA)">
              <input className={inputClass} value={pay.pensionPin} onChange={(e) => set("pensionPin", e.target.value)} maxLength={30} autoComplete="off" />
            </Field>
            <Field label="Pension fund administrator">
              <input className={inputClass} value={pay.pfa} onChange={(e) => set("pfa", e.target.value)} maxLength={60} />
            </Field>
            <Field label="Tax ID (TIN)">
              <input className={inputClass} value={pay.taxId} onChange={(e) => set("taxId", e.target.value)} maxLength={30} autoComplete="off" />
            </Field>
            <Field label="NHF number">
              <input className={inputClass} value={pay.nhfNumber} onChange={(e) => set("nhfNumber", e.target.value)} maxLength={30} autoComplete="off" />
            </Field>
            <Field label="Start date">
              <input type="date" className={inputClass} value={pay.startDate} onChange={(e) => set("startDate", e.target.value)} />
            </Field>
          </div>
          <Field label="Note">
            <textarea className={inputClass} rows={2} value={pay.note} onChange={(e) => set("note", e.target.value)} maxLength={300} />
          </Field>
        </Section>
      </fieldset>

      <PayslipPreview p={preview} />
    </Modal>
  );
}

// ---- Pay grades -----------------------------------------------------------------------------

function GradesTab({ schoolId, data, reload }: { schoolId: string; data: Data; reload: () => Promise<void> }) {
  const [editing, setEditing] = useState<Grade | "new" | null>(null);
  const [deleting, setDeleting] = useState<Grade | null>(null);
  const [busy, setBusy] = useState(false);
  const people = useMemo(() => {
    const m = new Map<string, number>();
    data.staff.forEach((s) => s.pay?.gradeId && m.set(s.pay.gradeId, (m.get(s.pay.gradeId) || 0) + 1));
    return m;
  }, [data.staff]);

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      await reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-slate-600">A pay grade sets basic pay and allowances for everyone on it, so a raise for the grade updates them all. Grades are optional: you can set each person&apos;s pay instead.</p>
        {data.canEdit && (
          <button type="button" className={btn.primary} onClick={() => setEditing("new")}>
            <Plus className="h-4 w-4" aria-hidden="true" /> New pay grade
          </button>
        )}
      </div>
      {data.grades.length === 0 ? (
        <EmptyState icon={Layers} title="No pay grades yet" text="Create grades such as “Teacher Grade 1” or “Support staff” if several people earn the same." />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {data.grades.map((g) => {
            const gross = g.basic + g.allowances.reduce((t, a) => t + a.amount, 0);
            const n = people.get(g.id) || 0;
            return (
              <li key={g.id} className={`rounded-2xl border bg-white p-4 shadow-sm ${g.archived ? "border-dashed border-slate-300 opacity-75" : "border-slate-200/70"}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="font-semibold text-kc-ink">{g.name}</h3>
                    <p className="text-xs text-slate-500">
                      {n} staff{g.archived ? " · archived" : ""}
                    </p>
                  </div>
                  <span className="font-display text-lg font-semibold tabular-nums text-kc-ink">{naira(gross)}</span>
                </div>
                <dl className="mt-3 space-y-0.5 text-sm">
                  <div className="flex justify-between"><dt className="text-slate-500">Basic</dt><dd className="tabular-nums">{naira(g.basic)}</dd></div>
                  {g.allowances.map((a, i) => (
                    <div key={i} className="flex justify-between"><dt className="text-slate-500">{a.name}</dt><dd className="tabular-nums">{naira(a.amount)}</dd></div>
                  ))}
                </dl>
                {data.canEdit && (
                  <div className="mt-3 flex flex-wrap gap-1 border-t border-slate-100 pt-2">
                    <button type="button" className={btn.ghost} onClick={() => setEditing(g)} disabled={busy}>Edit</button>
                    {g.archived ? (
                      <button type="button" className={btn.ghost} disabled={busy} onClick={() => act(() => api(`/api/payroll/grades/${g.id}`, "PUT", { schoolId, archived: false }), `Restored ${g.name}`)}>Restore</button>
                    ) : (
                      n === 0 && <button type="button" className={btn.ghost} disabled={busy} onClick={() => act(() => api(`/api/payroll/grades/${g.id}`, "PUT", { schoolId, archived: true }), `Archived ${g.name}`)}>Archive</button>
                    )}
                    {n === 0 && (
                      <button type="button" className={btn.danger} disabled={busy} onClick={() => setDeleting(g)}>
                        <Trash2 className="h-4 w-4" aria-hidden="true" /> Delete
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {editing && (
        <GradeModal
          schoolId={schoolId}
          grade={editing === "new" ? null : editing}
          people={editing === "new" ? 0 : people.get(editing.id) || 0}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await reload();
          }}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title={`Delete ${deleting.name}?`}
          message="Nobody is on this grade. This can't be undone."
          busy={busy}
          onCancel={() => setDeleting(null)}
          onConfirm={() => act(() => api(`/api/payroll/grades/${deleting.id}?schoolId=${schoolId}`, "DELETE"), `Deleted ${deleting.name}`).then(() => setDeleting(null))}
        />
      )}
    </>
  );
}

function GradeModal({ schoolId, grade, people, onClose, onSaved }: { schoolId: string; grade: Grade | null; people: number; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(grade?.name || "");
  const [basic, setBasic] = useState(grade?.basic || 0);
  const [allowances, setAllowances] = useState<Allowance[]>(grade?.allowances || []);
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (!name.trim()) return toast.error("Give the pay grade a name");
    setSaving(true);
    try {
      if (grade) await api(`/api/payroll/grades/${grade.id}`, "PUT", { schoolId, name, basic, allowances });
      else await api("/api/payroll/grades", "POST", { schoolId, name, basic, allowances });
      toast.success(grade ? `Saved ${name}` : `Created ${name}`);
      onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save");
    } finally {
      setSaving(false);
    }
  };
  const gross = basic + allowances.reduce((t, a) => t + (Number(a.amount) || 0), 0);
  return (
    <Modal
      title={grade ? `Edit ${grade.name}` : "New pay grade"}
      subtitle={grade && people ? `Changes apply to the ${people} staff on this grade` : "Monthly amounts"}
      onClose={onClose}
      footer={
        <>
          <button type="button" className={btn.secondary} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="button" className={btn.primary} onClick={save} disabled={saving}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Save
          </button>
        </>
      }
    >
      <Field label="Name">
        <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="e.g. Teacher Grade 2" autoFocus />
      </Field>
      <Field label="Basic pay (monthly)">
        <MoneyInput value={basic} onChange={setBasic} />
      </Field>
      <LinesEditor title="Allowances" lines={allowances} withKind onChange={(v) => setAllowances(v as Allowance[])} addLabel="Add allowance" />
      <p className="rounded-xl bg-kc-sky/40 px-3 py-2 text-sm font-semibold text-kc-ink">Gross pay on this grade: {naira(gross)} a month</p>
    </Modal>
  );
}

// ---- Settings -------------------------------------------------------------------------------

function SettingsTab({ schoolId, data, reload }: { schoolId: string; data: Data; reload: () => Promise<void> }) {
  const [s, setS] = useState<PayrollSettings>(data.settings);
  const [separateApproval, setSeparateApproval] = useState(!!data.approval?.chosen);
  const [saving, setSaving] = useState(false);
  const ro = !data.canEdit;
  const save = async () => {
    setSaving(true);
    try {
      await api("/api/payroll/settings", "PUT", { schoolId, ...s, separateApproval });
      toast.success("Payroll settings saved");
      await reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save");
    } finally {
      setSaving(false);
    }
  };
  const num = (v: string) => (v === "" ? 0 : Number(v));

  return (
    <div className="max-w-3xl space-y-4">
      <p className="flex items-start gap-2 rounded-xl border border-kc-navy/15 bg-kc-sky/40 px-4 py-3 text-sm text-slate-700">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-kc-navy" aria-hidden="true" />
        <span>Every deduction here is optional. The rates follow Nigerian law from January 2026 (Nigeria Tax Act 2025, Pension Reform Act, NHF Act). Please confirm them with your school&apos;s accountant.</span>
      </p>
      <fieldset disabled={ro} className="space-y-4">
        <div className="rounded-2xl border border-slate-200/70 bg-white p-5 shadow-sm">
          <Field label="Pay day" hint="The day of the month staff are usually paid.">
            <select className={`${inputClass} sm:w-40`} value={s.payDay} onChange={(e) => setS({ ...s, payDay: Number(e.target.value) })}>
              {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </Field>
        </div>

        <div className="space-y-3 rounded-2xl border border-slate-200/70 bg-white p-5 shadow-sm">
          <Toggle checked={s.pension.enabled} onChange={(v) => setS({ ...s, pension: { ...s.pension, enabled: v } })} label="Pension" hint="Worked out on basic + housing + transport. Required by law for schools with 3 or more staff." />
          {s.pension.enabled && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Staff share (%)"><input type="number" min={0} max={50} step="0.5" className={inputClass} value={s.pension.employeeRate} onChange={(e) => setS({ ...s, pension: { ...s.pension, employeeRate: num(e.target.value) } })} /></Field>
              <Field label="School share (%)"><input type="number" min={0} max={50} step="0.5" className={inputClass} value={s.pension.employerRate} onChange={(e) => setS({ ...s, pension: { ...s.pension, employerRate: num(e.target.value) } })} /></Field>
            </div>
          )}
        </div>

        <div className="space-y-3 rounded-2xl border border-slate-200/70 bg-white p-5 shadow-sm">
          <Toggle checked={s.nhf.enabled} onChange={(v) => setS({ ...s, nhf: { ...s.nhf, enabled: v } })} label="National Housing Fund (NHF)" hint="A share of basic pay." />
          {s.nhf.enabled && (
            <Field label="Rate (%)"><input type="number" min={0} max={10} step="0.5" className={`${inputClass} sm:w-40`} value={s.nhf.rate} onChange={(e) => setS({ ...s, nhf: { ...s.nhf, rate: num(e.target.value) } })} /></Field>
          )}
        </div>

        <div className="space-y-3 rounded-2xl border border-slate-200/70 bg-white p-5 shadow-sm">
          <Toggle checked={s.paye.enabled} onChange={(v) => setS({ ...s, paye: { ...s.paye, enabled: v } })} label="PAYE income tax" hint="2026 bands: first ₦800,000 a year tax-free, then 15% to 25%. Pension, NHF and rent relief come off before tax." />
          {s.paye.enabled && (
            <Field label="No PAYE for monthly pay at or below" hint="The national minimum wage (₦70,000 a month).">
              <MoneyInput value={s.paye.minimumWage} onChange={(v) => setS({ ...s, paye: { ...s.paye, minimumWage: v } })} className="sm:w-56" />
            </Field>
          )}
        </div>

        <div className="space-y-3 rounded-2xl border border-slate-200/70 bg-white p-5 shadow-sm">
          <Toggle
            checked={separateApproval}
            onChange={setSeparateApproval}
            label="Someone else must approve"
            hint="The person who starts or changes a payroll can't approve it. Your school leader prepares and the bursar approves, or the other way round."
          />
          {separateApproval && !data.approval?.applies && (
            <p className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>This only starts once your school has both an active school leader and an active bursar. Until then, one person can prepare and approve.</span>
            </p>
          )}
        </div>
      </fieldset>
      {!ro && (
        <div className="flex justify-end">
          <button type="button" className={btn.primary} onClick={save} disabled={saving}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Save settings
          </button>
        </div>
      )}
    </div>
  );
}

