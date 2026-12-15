"use client";

import { useEffect, useMemo, useState } from "react";
import { Copy, Loader2, X } from "lucide-react";
import toast from "react-hot-toast";
import { btn, inputClass } from "@/components/dashboard-ui";

type SubjectRef = { _id: string; name: string; code?: string };
type ClassRef = { _id: string; name: string; section?: string; level?: string; description?: string; subjects?: SubjectRef[] };
type Staff = { _id: string; firstName?: string; lastName?: string; email?: string };

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

/** "Basic 1 A" with section A → "Basic 1"; "Primary 4" stays "Primary 4". */
const baseName = (c: { name: string; section?: string }) => {
  const s = (c.section || "").trim();
  if (s && c.name.trim().toLowerCase().endsWith(` ${s.toLowerCase()}`)) return c.name.trim().slice(0, -(s.length + 1)).trim();
  return c.name.trim();
};

/** The next free stream letter for this class, and the name it would have. */
function suggest(source: ClassRef, classes: ClassRef[]) {
  const base = baseName(source).toLowerCase();
  const names = new Set(classes.map((c) => c.name.trim().toLowerCase()));
  const used = new Set(classes.filter((c) => baseName(c).toLowerCase() === base).map((c) => (c.section || "").trim().toUpperCase()));
  if (!source.section) used.add("A"); // a class without a section is the first stream
  const letter = LETTERS.find((l) => !used.has(l) && !names.has(`${base} ${l.toLowerCase()}`)) || "";
  return { section: letter, name: letter ? `${baseName(source)} ${letter}` : `${source.name} (copy)` };
}

export default function DuplicateClassModal({
  source,
  classes,
  schoolId,
  userId,
  canSetFees,
  onClose,
  onDone,
}: {
  source: ClassRef;
  classes: ClassRef[];
  schoolId: string;
  userId: string;
  canSetFees: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const first = useMemo(() => suggest(source, classes), [source, classes]);
  const [name, setName] = useState(first.name);
  const [section, setSection] = useState(first.section);
  const [description, setDescription] = useState(source.description || "");
  const [classTeacher, setClassTeacher] = useState("");
  const [subjectIds, setSubjectIds] = useState<Set<string>>(new Set((source.subjects || []).map((s) => s._id)));
  const [copyFees, setCopyFees] = useState(canSetFees);
  const [staff, setStaff] = useState<Staff[] | null>(null);
  const [saving, setSaving] = useState(false);

  const subjects = source.subjects || [];
  const taken = classes.some((c) => c.name.trim().toLowerCase() === name.trim().toLowerCase());

  useEffect(() => {
    fetch(`/api/teacher/staff?schoolId=${schoolId}`, { headers: { "x-user-id": userId } })
      .then((r) => (r.ok ? r.json() : { staff: [] }))
      .then((d) => setStaff(d.staff || []))
      .catch(() => setStaff([]));
  }, [schoolId, userId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !saving && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [saving, onClose]);

  // Changing the section keeps the name in step while it still follows the suggested pattern
  const changeSection = (value: string) => {
    const next = value.toUpperCase().slice(0, 20);
    if (name.trim() === `${baseName(source)} ${section}`.trim() || name.trim() === baseName(source)) setName(`${baseName(source)} ${next}`.trim());
    setSection(next);
  };

  const toggle = (id: string) =>
    setSubjectIds((prev) => {
      const s = new Set(prev);
      if (s.has(id)) s.delete(id);
      else s.add(id);
      return s;
    });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || taken) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/teacher/classes/${source._id}/duplicate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ schoolId, name: name.trim(), section: section.trim(), description, classTeacher: classTeacher || null, subjectIds: [...subjectIds], copyFees: canSetFees && copyFees }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.success) throw new Error(d.message || "Couldn't duplicate the class");
      const parts = [`${d.class.name} created with ${d.subjects} subject${d.subjects === 1 ? "" : "s"}`];
      if (d.fees?.copied) parts.push(`fees copied for ${d.fees.label}`);
      toast.success(parts.join(", "), { duration: 5000 });
      if (copyFees && canSetFees && d.fees && !d.fees.copied && d.fees.reason) toast(d.fees.reason, { icon: "ℹ️", duration: 7000 });
      onDone();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't duplicate the class");
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="dup-title">
      <div className="kc-anim-fade absolute inset-0 bg-kc-ink/50 backdrop-blur-[2px]" onClick={() => !saving && onClose()} />
      <form onSubmit={submit} className="kc-anim-drop relative flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-6 py-5">
          <div>
            <h2 id="dup-title" className="font-display text-xl font-semibold text-kc-ink">
              Duplicate {source.name}
            </h2>
            <p className="mt-0.5 text-sm text-slate-500">Make a new stream with the same subjects. Students stay in {source.name}.</p>
          </div>
          <button type="button" onClick={onClose} disabled={saving} className={btn.icon} aria-label="Close">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-5 overflow-y-auto px-6 py-5">
          <div className="grid gap-4 sm:grid-cols-[1fr_7rem]">
            <div>
              <label htmlFor="dup-name" className="mb-1.5 block text-sm font-medium text-slate-700">
                New class name
              </label>
              <input id="dup-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} required aria-invalid={taken} className={`${inputClass} ${taken ? "border-red-300" : ""}`} />
              {taken && <p className="mt-1 text-xs text-red-600">There is already a class with this name</p>}
            </div>
            <div>
              <label htmlFor="dup-section" className="mb-1.5 block text-sm font-medium text-slate-700">
                Section
              </label>
              <input id="dup-section" value={section} onChange={(e) => changeSection(e.target.value)} placeholder="B" className={inputClass} />
            </div>
          </div>

          <div>
            <label htmlFor="dup-teacher" className="mb-1.5 block text-sm font-medium text-slate-700">
              Class teacher <span className="font-normal text-slate-400">(optional)</span>
            </label>
            <select id="dup-teacher" value={classTeacher} onChange={(e) => setClassTeacher(e.target.value)} disabled={!staff} className={inputClass}>
              <option value="">{staff ? "Not assigned yet" : "Loading staff…"}</option>
              {(staff || []).map((s) => (
                <option key={s._id} value={s._id}>
                  {[s.firstName, s.lastName].filter(Boolean).join(" ") || s.email}
                </option>
              ))}
            </select>
          </div>

          <fieldset>
            <legend className="mb-1.5 flex w-full items-center justify-between text-sm font-medium text-slate-700">
              <span>
                Subjects <span className="font-normal text-slate-400">({subjectIds.size} of {subjects.length})</span>
              </span>
              {subjects.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSubjectIds(subjectIds.size === subjects.length ? new Set() : new Set(subjects.map((s) => s._id)))}
                  className="text-xs font-semibold text-kc-navy hover:underline"
                >
                  {subjectIds.size === subjects.length ? "Untick all" : "Tick all"}
                </button>
              )}
            </legend>
            {subjects.length ? (
              <div className="grid max-h-52 gap-1 overflow-y-auto rounded-xl border border-slate-200 p-2 sm:grid-cols-2">
                {subjects.map((s) => (
                  <label key={s._id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-slate-700 hover:bg-slate-50">
                    <input type="checkbox" checked={subjectIds.has(s._id)} onChange={() => toggle(s._id)} className="h-4 w-4 accent-kc-navy" />
                    <span className="truncate" title={s.name}>
                      {s.name}
                      {s.code && <span className="text-slate-400"> · {s.code}</span>}
                    </span>
                  </label>
                ))}
              </div>
            ) : (
              <p className="rounded-xl border border-dashed border-slate-200 px-3 py-3 text-sm text-slate-500">{source.name} has no subjects yet.</p>
            )}
            <p className="mt-1.5 text-xs text-slate-500">The new class shares these subjects with {source.name}, so subject teachers, report cards and the question bank stay the same.</p>
          </fieldset>

          <div>
            <label htmlFor="dup-desc" className="mb-1.5 block text-sm font-medium text-slate-700">
              Description <span className="font-normal text-slate-400">(optional)</span>
            </label>
            <textarea id="dup-desc" value={description} onChange={(e) => setDescription(e.target.value)} rows={2} maxLength={500} className={inputClass} />
          </div>

          {canSetFees ? (
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3">
              <input type="checkbox" checked={copyFees} onChange={(e) => setCopyFees(e.target.checked)} className="mt-0.5 h-4 w-4 accent-kc-navy" />
              <span className="text-sm">
                <span className="font-medium text-kc-ink">Copy this term&apos;s school fees</span>
                <span className="block text-xs text-slate-500">The same fee items as {source.name} for the current term. Bills are only created when they are generated in Billing.</span>
              </span>
            </label>
          ) : (
            <p className="rounded-xl bg-slate-50 px-3 py-2.5 text-xs text-slate-500">School fees aren&apos;t copied. A school leader or the bursar can set them in Fee Setup.</p>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-100 px-6 py-4">
          <button type="button" onClick={onClose} disabled={saving} className={btn.secondary}>
            Cancel
          </button>
          <button type="submit" disabled={saving || !name.trim() || taken} className={btn.primary}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
            {saving ? "Duplicating…" : "Duplicate class"}
          </button>
        </div>
      </form>
    </div>
  );
}
