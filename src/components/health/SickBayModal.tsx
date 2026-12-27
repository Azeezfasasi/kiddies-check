"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Loader2, Pill, Plus, Stethoscope, Trash2 } from "lucide-react";
import toast from "react-hot-toast";
import { btn, inputClass } from "@/components/dashboard-ui";
import { Field, Modal, Toggle } from "@/components/payroll/PayrollUi";
import { LEAVES_SCHOOL, MAX_MEDICINES, medicineWarnings, OUTCOME_LABELS, OUTCOMES, type EntryKind, type Outcome, type RecentDose } from "@/utils/sickBay";

export type SickBayEntryView = {
  id: string;
  kind: EntryKind;
  at: string;
  complaint: string;
  temperature: number | null;
  action: string;
  medicines: { name: string; dose: string; at: string }[];
  outcome: Outcome;
  notes: string;
  tellParent: boolean;
  parentToldAt: string | null;
  recordedBy: string;
  student?: { id: string; name: string };
  className?: string;
  canChange?: boolean;
  canDelete?: boolean;
};

type Pupil = { id: string; name: string; className?: string };
type Allergy = { name: string; severity: string };
type RecordMedicine = { name: string; dose: string; when: string; atSchool: boolean };
type MedRow = { name: string; dose: string; time: string };

/** "2026-12-27T10:15" in the user's own time zone, for datetime-local inputs. */
const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
const timeOf = (iso: string) => localInput(new Date(iso)).slice(11, 16);
/** The medicine's time on the visit's date. */
const onDay = (visit: string, time: string) => new Date(`${visit.slice(0, 10)}T${time || visit.slice(11, 16)}`).toISOString();

/**
 * Log a sick bay visit or a dose of medicine, or correct an entry. Shows the pupil's allergies
 * and the medicines the parents have said they take at school, and warns before a dose that
 * looks like an allergy or repeats a recent one.
 */
export default function SickBayModal({
  kind: startKind,
  studentId: fixedStudent,
  studentName,
  pupils = [],
  entry,
  onClose,
  onSaved,
}: {
  kind: EntryKind;
  studentId?: string | null;
  studentName?: string;
  pupils?: Pupil[];
  entry?: SickBayEntryView | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const kind = entry?.kind || startKind;
  const [pupilId, setPupilId] = useState(fixedStudent || entry?.student?.id || "");
  const [find, setFind] = useState("");
  const [at, setAt] = useState(entry ? localInput(new Date(entry.at)) : localInput(new Date()));
  const [complaint, setComplaint] = useState(entry?.complaint || "");
  const [temperature, setTemperature] = useState(entry?.temperature != null ? String(entry.temperature) : "");
  const [action, setAction] = useState(entry?.action || "");
  const [meds, setMeds] = useState<MedRow[]>(entry ? entry.medicines.map((m) => ({ name: m.name, dose: m.dose, time: timeOf(m.at) })) : kind === "medicine" ? [{ name: "", dose: "", time: "" }] : []);
  const [outcome, setOutcome] = useState<Outcome>(entry?.outcome || "class");
  const [notes, setNotes] = useState(entry?.notes || "");
  const [tellParent, setTellParent] = useState(entry ? entry.tellParent : true);
  const [allergies, setAllergies] = useState<Allergy[]>([]);
  const [schoolMeds, setSchoolMeds] = useState<RecordMedicine[]>([]);
  const [recent, setRecent] = useState<RecentDose[]>([]);
  const [firstName, setFirstName] = useState((studentName || entry?.student?.name || "").split(" ")[0] || "");
  const [serverWarnings, setServerWarnings] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  // The chosen pupil's allergies, school medicines and today's doses
  useEffect(() => {
    setAllergies([]);
    setSchoolMeds([]);
    setRecent([]);
    setServerWarnings([]);
    if (!pupilId) return;
    let live = true;
    const since = new Date(Date.now() - 24 * 3_600_000).toISOString();
    Promise.all([
      fetch(`/api/health/${pupilId}`).then((r) => (r.ok ? r.json() : null)),
      fetch(`/api/health/log?studentId=${pupilId}&from=${encodeURIComponent(since)}`).then((r) => (r.ok ? r.json() : null)),
    ])
      .then(([rec, log]) => {
        if (!live) return;
        if (rec) {
          setAllergies(rec.record.allergies || []);
          setSchoolMeds((rec.record.medicines || []).filter((m: RecordMedicine) => m.atSchool));
          setFirstName(rec.student.name.split(" ")[0] || "");
        }
        if (log) {
          setRecent(
            (log.entries as SickBayEntryView[])
              .filter((e) => e.id !== entry?.id)
              .flatMap((e) => e.medicines.map((m) => ({ name: m.name, at: m.at, by: e.recordedBy })))
          );
        }
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [pupilId, entry?.id]);

  const medicines = meds.filter((m) => m.name.trim()).map((m) => ({ name: m.name.trim(), dose: m.dose.trim(), at: onDay(at, m.time) }));
  const warnings = useMemo(() => medicineWarnings({ firstName, medicines, allergies, recent }), [firstName, JSON.stringify(medicines), allergies, recent]); // eslint-disable-line react-hooks/exhaustive-deps
  const leaves = LEAVES_SCHOOL.includes(outcome);
  const parentAlways = kind === "medicine" || medicines.length > 0 || leaves;

  const shownPupils = useMemo(() => {
    const q = find.trim().toLowerCase();
    return (q ? pupils.filter((p) => p.name.toLowerCase().includes(q) || (p.className || "").toLowerCase().includes(q)) : pupils).slice(0, 200);
  }, [pupils, find]);

  const save = async (confirm = false) => {
    if (!pupilId) return toast.error("Choose a pupil");
    setSaving(true);
    try {
      const body = { studentId: pupilId, kind, at: new Date(at).toISOString(), complaint, temperature, action, medicines, outcome, notes, tellParent, confirm };
      const res = await fetch(entry ? `/api/health/log/${entry.id}` : "/api/health/log", { method: entry ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = await res.json().catch(() => ({}));
      if (res.status === 409 && d.needsConfirm) {
        setServerWarnings(d.warnings || []);
        return;
      }
      if (!res.ok || d.success === false) throw new Error(d.message || "Couldn't save this entry");
      toast.success(entry ? "Entry corrected" : kind === "visit" ? "Sick bay visit logged" : "Medicine logged");
      onSaved();
      onClose();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const title = entry ? "Correct entry" : kind === "visit" ? "Log a sick bay visit" : "Log medicine given";
  const footer = (
    <>
      <button type="button" className={btn.secondary} onClick={onClose} disabled={saving}>Cancel</button>
      {serverWarnings.length > 0 ? (
        <button type="button" className={`${btn.primary} !bg-red-700 hover:!bg-red-800`} onClick={() => save(true)} disabled={saving}>
          {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} I&rsquo;ve checked: save anyway
        </button>
      ) : (
        <button type="button" className={btn.primary} onClick={() => save(false)} disabled={saving || !pupilId}>
          {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Save
        </button>
      )}
    </>
  );

  return (
    <Modal title={title} subtitle={studentName || entry?.student?.name || undefined} onClose={onClose} footer={footer} wide icon={kind === "visit" ? Stethoscope : Pill}>
      {!fixedStudent && !entry && (
        <Field label="Pupil">
          <input className={`${inputClass} mb-2`} value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search by name or class" aria-label="Search pupils" />
          <select className={inputClass} value={pupilId} onChange={(e) => setPupilId(e.target.value)} aria-label="Pupil" size={Math.min(6, Math.max(2, shownPupils.length + 1))}>
            <option value="">Choose a pupil</option>
            {shownPupils.map((p) => (
              <option key={p.id} value={p.id}>{p.name}{p.className ? ` · ${p.className}` : ""}</option>
            ))}
          </select>
        </Field>
      )}

      {allergies.length > 0 && (
        <div className="flex gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-red-800" role="note">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <p className="text-sm">
            <span className="font-semibold">Allergies: </span>
            {allergies.map((a) => `${a.name}${a.severity === "severe" ? " (severe)" : ""}`).join(", ")}
          </p>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={kind === "visit" ? "When they came in" : "When"}>
          <input type="datetime-local" className={inputClass} value={at} max={localInput(new Date(Date.now() + 5 * 60000))} onChange={(e) => setAt(e.target.value)} />
        </Field>
        {kind === "visit" && (
          <Field label="Temperature (°C)" hint="Optional">
            <input className={inputClass} inputMode="decimal" value={temperature} onChange={(e) => setTemperature(e.target.value)} placeholder="e.g. 37.8" />
          </Field>
        )}
      </div>

      {kind === "visit" && (
        <>
          <Field label="What was wrong">
            <input className={inputClass} value={complaint} onChange={(e) => setComplaint(e.target.value)} maxLength={200} placeholder="e.g. Headache, grazed knee" />
          </Field>
          <Field label="What was done" hint="Optional">
            <input className={inputClass} value={action} onChange={(e) => setAction(e.target.value)} maxLength={300} placeholder="e.g. Cleaned and plastered, rested for 20 minutes" />
          </Field>
        </>
      )}

      <section className="space-y-2" aria-label="Medicines given">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-medium text-kc-ink">Medicine given</h3>
          {meds.length < MAX_MEDICINES && (
            <button type="button" className={`${btn.ghost} !px-2 !py-1 text-sm`} onClick={() => setMeds((m) => [...m, { name: "", dose: "", time: "" }])}>
              <Plus className="h-4 w-4" aria-hidden="true" /> Add medicine
            </button>
          )}
        </div>
        {schoolMeds.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            <span className="text-xs text-slate-500">From the health record:</span>
            {schoolMeds.map((m, i) => (
              <button
                key={i}
                type="button"
                className="rounded-full bg-kc-sky px-2.5 py-0.5 text-xs font-medium text-kc-navy hover:bg-kc-sky/70"
                onClick={() => setMeds((rows) => [...rows.filter((r) => r.name.trim()), { name: m.name, dose: m.dose, time: "" }])}
                title={m.when || undefined}
              >
                + {m.name}{m.dose ? ` (${m.dose})` : ""}
              </button>
            ))}
          </div>
        )}
        {meds.length === 0 && <p className="text-sm text-slate-400">No medicine given.</p>}
        {meds.map((m, i) => (
          <div key={i} className="grid grid-cols-[1fr_7rem_6.5rem_auto] items-end gap-2">
            <input className={inputClass} value={m.name} onChange={(e) => setMeds((rows) => rows.map((r, j) => (j === i ? { ...r, name: e.target.value } : r)))} placeholder="Medicine" aria-label={`Medicine ${i + 1}`} maxLength={60} />
            <input className={inputClass} value={m.dose} onChange={(e) => setMeds((rows) => rows.map((r, j) => (j === i ? { ...r, dose: e.target.value } : r)))} placeholder="Dose" aria-label={`Dose ${i + 1}`} maxLength={60} />
            <input type="time" className={inputClass} value={m.time || at.slice(11, 16)} onChange={(e) => setMeds((rows) => rows.map((r, j) => (j === i ? { ...r, time: e.target.value } : r)))} aria-label={`Time given ${i + 1}`} />
            <button type="button" className={btn.icon} onClick={() => setMeds((rows) => rows.filter((_, j) => j !== i))} aria-label={`Remove medicine ${i + 1}`}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        ))}
        {(serverWarnings.length ? serverWarnings : warnings).map((w) => (
          <p key={w} className="flex gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900" role="alert">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> {w}
          </p>
        ))}
      </section>

      {kind === "visit" && (
        <Field label="Then">
          <select className={inputClass} value={outcome} onChange={(e) => setOutcome(e.target.value as Outcome)}>
            {OUTCOMES.map((o) => <option key={o} value={o}>{OUTCOME_LABELS[o]}</option>)}
          </select>
        </Field>
      )}
      <Field label="Notes" hint="Optional. The parent can read these.">
        <textarea className={inputClass} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} />
      </Field>

      {parentAlways ? (
        <p className="rounded-xl bg-kc-sky/60 px-4 py-3 text-sm text-kc-navy">
          {leaves ? "The parent and the class teacher will be told straight away, and the parent asked to call the school." : "The parent will be told medicine was given."}
        </p>
      ) : (
        <Toggle checked={tellParent} onChange={setTellParent} label="Tell the parent" hint="They get a short alert and can read this entry. Turn off for small things like a plaster." />
      )}
    </Modal>
  );
}
