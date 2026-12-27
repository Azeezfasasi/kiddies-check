"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, HeartPulse, Loader2, Phone, Pill, Plus, Stethoscope, Trash2 } from "lucide-react";
import toast from "react-hot-toast";
import { btn, inputClass } from "@/components/dashboard-ui";
import { Field, Modal, Section, Toggle, api } from "@/components/payroll/PayrollUi";
import SickBayModal, { type SickBayEntryView } from "./SickBayModal";
import SickBayList from "./SickBayList";
import type { EntryKind } from "@/utils/sickBay";
import {
  BLOOD_GROUPS,
  emptyHealthRecord,
  GENOTYPES,
  LIMITS,
  SEVERITIES,
  SEVERITY_LABELS,
  telHref,
  type Allergy,
  type Condition,
  type Contact,
  type HealthRecordFields,
  type Medicine,
} from "@/utils/health";

type Loaded = {
  student: { id: string; name: string; picture: string; className: string; guardian: { name: string; relationship: string; phone: string } | null };
  record: HealthRecordFields;
  exists: boolean;
  updatedAt: string | null;
  updatedBy: string;
  reviewedAt: string | null;
  canEdit: boolean;
  canLog?: boolean;
};

const day = (d: string | null) => (d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "");

const SEVERITY_STYLE: Record<string, string> = {
  severe: "border-red-200 bg-red-50 text-red-800",
  moderate: "border-amber-200 bg-amber-50 text-amber-900",
  mild: "border-slate-200 bg-slate-50 text-slate-700",
};

/** One pupil's health record: read it, call a contact, and (school staff) change it. */
export default function HealthRecordModal({ studentId, onClose, onSaved }: { studentId: string; onClose: () => void; onSaved: () => void }) {
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<HealthRecordFields>(emptyHealthRecord());
  const [saving, setSaving] = useState(false);
  // Logging a sick bay visit or medicine takes the place of the record until it's saved or cancelled
  const [logging, setLogging] = useState<{ kind: EntryKind; entry?: SickBayEntryView } | null>(null);
  const [logVersion, setLogVersion] = useState(0);

  const load = useCallback(async () => {
    try {
      const d = (await api(`/api/health/${studentId}`, "GET")) as Loaded;
      setData(d);
      setDraft(d.record);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [studentId]);
  useEffect(() => {
    load();
  }, [load]);

  const save = async (reviewed = false) => {
    setSaving(true);
    try {
      const d = (await api(`/api/health/${studentId}`, "PUT", { ...(reviewed ? data!.record : draft), reviewed })) as Loaded;
      setData(d);
      setDraft(d.record);
      setEditing(false);
      toast.success(reviewed ? "Marked as checked" : "Health record saved");
      onSaved();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const title = data?.student.name || "Health record";
  const subtitle = data ? [data.student.className, editing ? "Editing" : ""].filter(Boolean).join(" · ") : undefined;

  const footer = !data ? (
    <button type="button" className={btn.secondary} onClick={onClose}>Close</button>
  ) : editing ? (
    <>
      <button type="button" className={btn.secondary} onClick={() => { setDraft(data.record); setEditing(false); }} disabled={saving}>Cancel</button>
      <button type="button" className={btn.primary} onClick={() => save(false)} disabled={saving}>
        {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Save
      </button>
    </>
  ) : (
    <>
      <button type="button" className={btn.secondary} onClick={onClose}>Close</button>
      {data.canEdit && data.exists && (
        <button type="button" className={btn.secondary} onClick={() => save(true)} disabled={saving} title="Confirm the record is still right">
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Still correct
        </button>
      )}
      {data.canEdit && (
        <button type="button" className={btn.primary} onClick={() => setEditing(true)}>{data.exists ? "Edit" : "Fill in record"}</button>
      )}
    </>
  );

  if (logging && data) {
    return (
      <SickBayModal
        kind={logging.kind}
        entry={logging.entry}
        studentId={studentId}
        studentName={data.student.name}
        onClose={() => setLogging(null)}
        onSaved={() => {
          setLogVersion((v) => v + 1);
          onSaved();
        }}
      />
    );
  }

  return (
    <Modal title={title} subtitle={subtitle} onClose={onClose} footer={footer} wide icon={HeartPulse}>
      {error ? (
        <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>
      ) : !data ? (
        <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500" aria-busy="true">
          <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> Loading health record…
        </div>
      ) : editing ? (
        <Editor draft={draft} setDraft={setDraft} guardian={data.student.guardian} />
      ) : (
        <>
          <View data={data} />
          <SickBaySection studentId={studentId} canLog={!!data.canLog} version={logVersion} onLog={(kind, entry) => setLogging({ kind, entry })} />
        </>
      )}
    </Modal>
  );
}

// ---- Reading ---------------------------------------------------------------------------------

function CallButton({ name, relationship, phone, note }: { name: string; relationship?: string; phone: string; note?: string }) {
  return (
    <a
      href={telHref(phone)}
      className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2.5 transition hover:border-kc-navy/30 hover:shadow-sm"
      aria-label={`Call ${name}${relationship ? `, ${relationship}` : ""}, ${phone}`}
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
        <Phone className="h-4 w-4" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-kc-ink">{name}{relationship ? <span className="font-normal text-slate-500"> · {relationship}</span> : null}</span>
        <span className="block text-sm text-slate-600">{phone}{note ? <span className="text-xs text-slate-400"> · {note}</span> : null}</span>
      </span>
    </a>
  );
}

const Empty = ({ children }: { children: ReactNode }) => <p className="text-sm text-slate-400">{children}</p>;

function View({ data }: { data: Loaded }) {
  const r = data.record;
  const severe = r.allergies.filter((a) => a.severity === "severe");
  const nothing = !r.allergies.length && !r.conditions.length && !r.medicines.length && !r.dietary && !r.bloodGroup && !r.genotype;
  return (
    <>
      {!data.exists && (
        <p className="rounded-xl bg-kc-sky/60 px-4 py-3 text-sm text-kc-navy">
          {r.notes ? "No health record yet. The notes below come from the pupil's profile." : "No health record has been filled in yet."}
        </p>
      )}
      {severe.length > 0 && (
        <div className="flex gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-red-800" role="note">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <p className="text-sm font-semibold">Severe allergy: {severe.map((a) => a.name).join(", ")}</p>
        </div>
      )}

      <Section title="Emergency contacts">
        <div className="grid gap-2 sm:grid-cols-2">
          {r.contacts.map((c, i) => (
            <CallButton key={i} name={c.name} relationship={c.relationship} phone={c.phone} note={c.canPickUp ? "Can pick up" : undefined} />
          ))}
          {data.student.guardian && !r.contacts.some((c) => c.phone.replace(/\D/g, "") === data.student.guardian!.phone.replace(/\D/g, "")) && (
            <CallButton name={data.student.guardian.name || "Parent or guardian"} relationship={data.student.guardian.relationship} phone={data.student.guardian.phone} note="From the pupil's profile" />
          )}
        </div>
        {!r.contacts.length && !data.student.guardian && <Empty>No emergency contact yet.</Empty>}
      </Section>

      <Section title="Allergies">
        {r.allergies.length ? (
          <ul className="space-y-2">
            {r.allergies.map((a, i) => (
              <li key={i} className={`rounded-xl border px-3 py-2.5 ${SEVERITY_STYLE[a.severity]}`}>
                <p className="text-sm font-semibold">
                  {a.name} <span className="font-normal">· {SEVERITY_LABELS[a.severity]}</span>
                </p>
                {a.reaction && <p className="text-sm">Reaction: {a.reaction}</p>}
                {a.action && <p className="text-sm">What to do: {a.action}</p>}
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No allergies recorded.</Empty>
        )}
      </Section>

      <Section title="Medical conditions">
        {r.conditions.length ? (
          <ul className="space-y-2">
            {r.conditions.map((c, i) => (
              <li key={i} className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-amber-900">
                <p className="text-sm font-semibold">{c.name}</p>
                {c.notes && <p className="text-sm">{c.notes}</p>}
                {c.action && <p className="text-sm">What to do: {c.action}</p>}
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No medical conditions recorded.</Empty>
        )}
      </Section>

      <Section title="Medicines">
        {r.medicines.length ? (
          <ul className="space-y-2">
            {r.medicines.map((m, i) => (
              <li key={i} className="flex gap-3 rounded-xl border border-slate-200 px-3 py-2.5">
                <Pill className="mt-0.5 h-4 w-4 shrink-0 text-violet-600" aria-hidden="true" />
                <div className="min-w-0 text-sm text-slate-700">
                  <p className="font-semibold text-kc-ink">
                    {m.name}
                    {m.atSchool && <span className="ml-2 rounded-full bg-violet-50 px-2 py-0.5 text-xs font-medium text-violet-700">At school</span>}
                  </p>
                  {(m.dose || m.when) && <p>{[m.dose, m.when].filter(Boolean).join(" · ")}</p>}
                  {m.notes && <p>{m.notes}</p>}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No medicines recorded.</Empty>
        )}
      </Section>

      <Section title="Other details">
        <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
          <div><dt className="text-slate-500">Blood group</dt><dd className="font-medium text-kc-ink">{r.bloodGroup || "Not recorded"}</dd></div>
          <div><dt className="text-slate-500">Genotype</dt><dd className="font-medium text-kc-ink">{r.genotype || "Not recorded"}</dd></div>
          <div className="sm:col-span-3"><dt className="text-slate-500">Dietary needs</dt><dd className="font-medium text-kc-ink">{r.dietary || "None recorded"}</dd></div>
        </dl>
      </Section>

      <Section title="Doctor">
        {r.doctor.name || r.doctor.phone || r.doctor.clinic ? (
          r.doctor.phone ? (
            <CallButton name={r.doctor.name || "Doctor"} relationship={r.doctor.clinic} phone={r.doctor.phone} />
          ) : (
            <p className="flex items-center gap-2 text-sm text-slate-700"><Stethoscope className="h-4 w-4 text-slate-400" aria-hidden="true" />{[r.doctor.name, r.doctor.clinic].filter(Boolean).join(" · ")}</p>
          )
        ) : (
          <Empty>No doctor recorded.</Empty>
        )}
      </Section>

      {r.notes && (
        <Section title="Notes">
          <p className="whitespace-pre-line text-sm text-slate-700">{r.notes}</p>
        </Section>
      )}

      {nothing && data.exists && <p className="text-sm text-slate-500">No health needs recorded for this pupil.</p>}
      {data.exists && (
        <p className="border-t border-slate-100 pt-3 text-xs text-slate-500">
          Last updated {day(data.updatedAt)}{data.updatedBy ? ` by ${data.updatedBy}` : ""}
          {data.reviewedAt && day(data.reviewedAt) !== day(data.updatedAt) ? ` · checked ${day(data.reviewedAt)}` : ""}
          {!data.canEdit ? ". Please tell the school about any changes." : ""}
        </p>
      )}
    </>
  );
}

// ---- Sick bay ---------------------------------------------------------------------------------

/** The pupil's sick bay visits and medicines from the last 30 days. */
function SickBaySection({ studentId, canLog, version, onLog }: { studentId: string; canLog: boolean; version: number; onLog: (kind: EntryKind, entry?: SickBayEntryView) => void }) {
  const [entries, setEntries] = useState<SickBayEntryView[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    try {
      const d = await api(`/api/health/log?studentId=${studentId}`, "GET");
      setEntries(d.entries);
    } catch {
      setFailed(true);
    }
  }, [studentId]);
  useEffect(() => {
    load();
  }, [load, version]);
  if (failed) return null;
  return (
    <Section title="Sick bay and medicine (last 30 days)">
      {canLog && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={`${btn.secondary} !px-3 !py-2`} onClick={() => onLog("visit")}>
            <Stethoscope className="h-4 w-4" aria-hidden="true" /> Log a visit
          </button>
          <button type="button" className={`${btn.secondary} !px-3 !py-2`} onClick={() => onLog("medicine")}>
            <Pill className="h-4 w-4" aria-hidden="true" /> Give medicine
          </button>
        </div>
      )}
      {!entries ? (
        <p className="flex items-center gap-2 text-sm text-slate-400"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading…</p>
      ) : entries.length ? (
        <SickBayList entries={entries} onEdit={(e) => onLog(e.kind, e)} onChanged={load} />
      ) : (
        <Empty>No sick bay visits or medicine in the last 30 days.</Empty>
      )}
    </Section>
  );
}

// ---- Editing ---------------------------------------------------------------------------------

function RowList<T>({ items, max, addLabel, blank, onChange, render }: { items: T[]; max: number; addLabel: string; blank: T; onChange: (v: T[]) => void; render: (item: T, set: (patch: Partial<T>) => void, i: number) => ReactNode }) {
  return (
    <div className="space-y-3">
      {items.map((item, i) => (
        <div key={i} className="relative rounded-xl border border-slate-200 p-3 pr-12">
          {render(item, (patch) => onChange(items.map((x, j) => (j === i ? { ...x, ...patch } : x))), i)}
          <button type="button" onClick={() => onChange(items.filter((_, j) => j !== i))} className={`${btn.icon} absolute right-1.5 top-1.5`} aria-label={`Remove ${addLabel.replace(/^Add /, "")} ${i + 1}`}>
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ))}
      {items.length < max && (
        <button type="button" className={btn.ghost} onClick={() => onChange([...items, blank])}>
          <Plus className="h-4 w-4" aria-hidden="true" /> {addLabel}
        </button>
      )}
    </div>
  );
}

const grid = "grid gap-3 sm:grid-cols-2";

function Editor({ draft, setDraft, guardian }: { draft: HealthRecordFields; setDraft: (r: HealthRecordFields) => void; guardian: Loaded["student"]["guardian"] }) {
  const set = (patch: Partial<HealthRecordFields>) => setDraft({ ...draft, ...patch });
  return (
    <>
      <Section title="Emergency contacts">
        {guardian && !draft.contacts.length && (
          <p className="text-sm text-slate-500">
            The pupil&rsquo;s profile lists {guardian.name || "a guardian"} ({guardian.phone}).{" "}
            <button type="button" className="font-medium text-kc-navy underline" onClick={() => set({ contacts: [{ name: guardian.name || "Parent or guardian", relationship: guardian.relationship || "", phone: guardian.phone, canPickUp: true }] })}>
              Add as a contact
            </button>
          </p>
        )}
        <RowList<Contact>
          items={draft.contacts}
          max={LIMITS.contacts}
          addLabel="Add contact"
          blank={{ name: "", relationship: "", phone: "", canPickUp: false }}
          onChange={(contacts) => set({ contacts })}
          render={(c, upd) => (
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Name"><input className={inputClass} value={c.name} onChange={(e) => upd({ name: e.target.value })} maxLength={60} /></Field>
                <Field label="Relationship"><input className={inputClass} value={c.relationship} onChange={(e) => upd({ relationship: e.target.value })} placeholder="Mother, uncle…" maxLength={40} /></Field>
                <Field label="Phone"><input className={inputClass} type="tel" inputMode="tel" value={c.phone} onChange={(e) => upd({ phone: e.target.value })} maxLength={20} /></Field>
              </div>
              <Toggle checked={c.canPickUp} onChange={(v) => upd({ canPickUp: v })} label="Can pick the child up from school" />
            </div>
          )}
        />
      </Section>

      <Section title="Allergies">
        <RowList<Allergy>
          items={draft.allergies}
          max={LIMITS.allergies}
          addLabel="Add allergy"
          blank={{ name: "", severity: "mild", reaction: "", action: "" }}
          onChange={(allergies) => set({ allergies })}
          render={(a, upd) => (
            <div className={grid}>
              <Field label="Allergic to"><input className={inputClass} value={a.name} onChange={(e) => upd({ name: e.target.value })} placeholder="Peanuts, penicillin…" maxLength={60} /></Field>
              <Field label="How serious">
                <select className={inputClass} value={a.severity} onChange={(e) => upd({ severity: e.target.value as Allergy["severity"] })}>
                  {SEVERITIES.map((s) => <option key={s} value={s}>{SEVERITY_LABELS[s]}</option>)}
                </select>
              </Field>
              <Field label="Reaction"><input className={inputClass} value={a.reaction} onChange={(e) => upd({ reaction: e.target.value })} placeholder="Rash, swelling, trouble breathing…" maxLength={200} /></Field>
              <Field label="What to do"><input className={inputClass} value={a.action} onChange={(e) => upd({ action: e.target.value })} placeholder="Use EpiPen in bag, call parent" maxLength={300} /></Field>
            </div>
          )}
        />
      </Section>

      <Section title="Medical conditions">
        <RowList<Condition>
          items={draft.conditions}
          max={LIMITS.conditions}
          addLabel="Add condition"
          blank={{ name: "", notes: "", action: "" }}
          onChange={(conditions) => set({ conditions })}
          render={(c, upd) => (
            <div className={grid}>
              <Field label="Condition"><input className={inputClass} value={c.name} onChange={(e) => upd({ name: e.target.value })} placeholder="Asthma, sickle cell…" maxLength={60} /></Field>
              <Field label="Notes"><input className={inputClass} value={c.notes} onChange={(e) => upd({ notes: e.target.value })} maxLength={300} /></Field>
              <div className="sm:col-span-2"><Field label="What to do"><input className={inputClass} value={c.action} onChange={(e) => upd({ action: e.target.value })} placeholder="If an attack starts…" maxLength={300} /></Field></div>
            </div>
          )}
        />
      </Section>

      <Section title="Medicines">
        <RowList<Medicine>
          items={draft.medicines}
          max={LIMITS.medicines}
          addLabel="Add medicine"
          blank={{ name: "", dose: "", when: "", atSchool: false, notes: "" }}
          onChange={(medicines) => set({ medicines })}
          render={(m, upd) => (
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Medicine"><input className={inputClass} value={m.name} onChange={(e) => upd({ name: e.target.value })} placeholder="Inhaler" maxLength={60} /></Field>
                <Field label="Dose"><input className={inputClass} value={m.dose} onChange={(e) => upd({ dose: e.target.value })} placeholder="2 puffs" maxLength={60} /></Field>
                <Field label="When"><input className={inputClass} value={m.when} onChange={(e) => upd({ when: e.target.value })} placeholder="When wheezing" maxLength={100} /></Field>
              </div>
              <Field label="Notes"><input className={inputClass} value={m.notes} onChange={(e) => upd({ notes: e.target.value })} placeholder="Kept in the class first-aid box" maxLength={200} /></Field>
              <Toggle checked={m.atSchool} onChange={(v) => upd({ atSchool: v })} label="Kept or given at school" />
            </div>
          )}
        />
      </Section>

      <Section title="Other details">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Blood group">
            <select className={inputClass} value={draft.bloodGroup} onChange={(e) => set({ bloodGroup: e.target.value })}>
              <option value="">Not known</option>
              {BLOOD_GROUPS.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
          </Field>
          <Field label="Genotype">
            <select className={inputClass} value={draft.genotype} onChange={(e) => set({ genotype: e.target.value })}>
              <option value="">Not known</option>
              {GENOTYPES.map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Dietary needs"><input className={inputClass} value={draft.dietary} onChange={(e) => set({ dietary: e.target.value })} placeholder="No pork, vegetarian, no fizzy drinks…" maxLength={300} /></Field>
      </Section>

      <Section title="Doctor">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Name"><input className={inputClass} value={draft.doctor.name} onChange={(e) => set({ doctor: { ...draft.doctor, name: e.target.value } })} maxLength={60} /></Field>
          <Field label="Phone"><input className={inputClass} type="tel" inputMode="tel" value={draft.doctor.phone} onChange={(e) => set({ doctor: { ...draft.doctor, phone: e.target.value } })} maxLength={20} /></Field>
          <Field label="Hospital or clinic"><input className={inputClass} value={draft.doctor.clinic} onChange={(e) => set({ doctor: { ...draft.doctor, clinic: e.target.value } })} maxLength={100} /></Field>
        </div>
      </Section>

      <Section title="Notes">
        <Field label="Anything else the school should know" hint="Also shown as the medical notes on the pupil's profile.">
          <textarea className={`${inputClass} min-h-[5rem]`} value={draft.notes} onChange={(e) => set({ notes: e.target.value })} maxLength={1000} />
        </Field>
      </Section>
    </>
  );
}
