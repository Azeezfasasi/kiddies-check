"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Copy, ExternalLink, Lock, Pencil, Plus, Save, Trash2 } from "lucide-react";
import toast from "react-hot-toast";
import { btn, inputClass, LoadingBlock } from "@/components/dashboard-ui";
import { api, Field, Modal, Toggle } from "@/components/payroll/PayrollUi";
import { applyPath, CUSTOM_TYPES, type CustomType, isLocked, LIMITS, type Question, TYPE_LABELS } from "@/utils/admissions";
import { copyText, formUrl } from "./ApplicationsTab";

type Setup = { slug: string; isOpen: boolean; intro: string; closedMessage: string; classIds: string[]; questions: Question[] };

const SECTION_LABELS: Record<Question["section"], string> = { child: "About the child", parent: "About the parent", other: "More questions" };
const TYPE_NAME: Record<string, string> = { ...TYPE_LABELS, email: "Email", phone: "Phone number", file: "File upload", class: "Class list" };
const hasOptions = (t: string) => t === "choice" || t === "checkboxes";

function QuestionEditor({ q, onSave, onClose }: { q: Question; onSave: (q: Question) => void; onClose: () => void }) {
  const [draft, setDraft] = useState<Question>(q);
  const [optionsText, setOptionsText] = useState((q.options || []).join("\n"));
  const isNew = !q.label;
  const set = (patch: Partial<Question>) => setDraft((d) => ({ ...d, ...patch }));
  const save = () => {
    const label = draft.label.trim();
    if (!label) return toast.error("Give the question a title");
    const options = optionsText
      .split("\n")
      .map((o) => o.trim())
      .filter(Boolean);
    if (hasOptions(draft.type) && options.length < 2) return toast.error("Add at least two choices, one per line");
    onSave({ ...draft, label, help: draft.help?.trim() || undefined, options: hasOptions(draft.type) ? options : undefined });
  };
  return (
    <Modal
      title={isNew ? "Add a question" : "Edit question"}
      subtitle={draft.builtIn ? "A default question: you can change its wording" : undefined}
      onClose={onClose}
      icon={Pencil}
      footer={
        <>
          <button type="button" className={btn.secondary} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={btn.primary} onClick={save}>
            {isNew ? "Add question" : "Done"}
          </button>
        </>
      }
    >
      <Field label="Question">
        <input className={inputClass} value={draft.label} maxLength={LIMITS.label} onChange={(e) => set({ label: e.target.value })} placeholder="For example: Does your child have any brothers or sisters at the school?" autoFocus />
      </Field>
      <Field label="Help text (optional)" hint="Shown under the question">
        <input className={inputClass} value={draft.help || ""} maxLength={LIMITS.help} onChange={(e) => set({ help: e.target.value })} />
      </Field>
      {!draft.builtIn && (
        <>
          <Field label="Kind of answer">
            <select className={inputClass} value={draft.type} onChange={(e) => set({ type: e.target.value as CustomType })}>
              {CUSTOM_TYPES.map((t) => (
                <option key={t} value={t}>
                  {TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Where on the form">
            <select className={inputClass} value={draft.section} onChange={(e) => set({ section: e.target.value as Question["section"] })}>
              {(Object.keys(SECTION_LABELS) as Question["section"][]).map((s) => (
                <option key={s} value={s}>
                  {SECTION_LABELS[s]}
                </option>
              ))}
            </select>
          </Field>
        </>
      )}
      {hasOptions(draft.type) && (
        <Field label="Choices" hint={`One per line, up to ${LIMITS.options}`}>
          <textarea className={inputClass} rows={5} value={optionsText} onChange={(e) => setOptionsText(e.target.value)} />
        </Field>
      )}
      {!isLocked(draft.builtIn) && <Toggle checked={draft.required} onChange={(v) => set({ required: v })} label="Families must answer this" />}
    </Modal>
  );
}

export default function FormSetup({ schoolId, canEdit, onSaved }: { schoolId: string; canEdit: boolean; onSaved: (f: { slug: string; isOpen: boolean }) => void }) {
  const [saved, setSaved] = useState<Setup | null>(null);
  const [draft, setDraft] = useState<Setup | null>(null);
  const [classes, setClasses] = useState<{ id: string; name: string }[]>([]);
  const [editing, setEditing] = useState<{ q: Question; index: number } | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await api(`/api/admissions/form?schoolId=${schoolId}`, "GET");
      setSaved(d.form);
      setDraft(d.form);
      setClasses(d.classes || []);
    } catch (error) {
      toast.error((error as Error).message);
    }
  }, [schoolId]);
  useEffect(() => {
    load();
  }, [load]);

  const dirty = useMemo(() => JSON.stringify(saved) !== JSON.stringify(draft), [saved, draft]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  if (!draft || !saved) return <LoadingBlock label="Loading the form…" />;
  const set = (patch: Partial<Setup>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const setQuestions = (fn: (qs: Question[]) => Question[]) => setDraft((d) => (d ? { ...d, questions: fn(d.questions) } : d));
  const move = (i: number, by: number) =>
    setQuestions((qs) => {
      const j = i + by;
      if (j < 0 || j >= qs.length) return qs;
      const next = [...qs];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  const customCount = draft.questions.filter((q) => !q.builtIn).length;

  const save = async () => {
    setSaving(true);
    try {
      const d = await api(`/api/admissions/form?schoolId=${schoolId}`, "PUT", draft);
      setSaved(d.form);
      setDraft(d.form);
      onSaved({ slug: d.form.slug, isOpen: d.form.isOpen });
      toast.success("Application form saved");
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const url = formUrl(saved.slug);
  const prefix = url.slice(0, url.length - saved.slug.length);
  const allClasses = draft.classIds.length === 0;

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200/70 bg-white p-5 shadow-sm">
        <h2 className="font-display text-lg font-semibold text-kc-ink">Sharing</h2>
        <p className="mt-1 text-sm text-slate-500">Put this link on your website or social media, or send it to families. Anyone with it can apply.</p>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
          <p className="min-w-0 flex-1 truncate rounded-xl bg-slate-50 px-3.5 py-2.5 text-sm text-kc-ink ring-1 ring-slate-200">{url}</p>
          <div className="flex gap-2">
            <button type="button" className={btn.secondary} onClick={() => copyText(url)}>
              <Copy className="h-4 w-4" aria-hidden="true" /> Copy
            </button>
            <a href={applyPath(saved.slug)} target="_blank" rel="noopener" className={btn.ghost}>
              <ExternalLink className="h-4 w-4" aria-hidden="true" /> Open
            </a>
          </div>
        </div>
        <div className="mt-5 space-y-4">
          <Toggle checked={draft.isOpen} onChange={(v) => set({ isOpen: v })} label="Taking applications" hint={draft.isOpen ? "Families can send the form" : "The link shows your closed message instead of the form"} />
          <Field label="Web address" hint="Small letters, numbers and dashes. Changing it stops the old link working.">
            <div className="flex items-center rounded-xl border border-slate-200 bg-white focus-within:border-kc-navy focus-within:ring-2 focus-within:ring-kc-navy/15">
              <span className="hidden shrink-0 pl-3.5 text-sm text-slate-400 sm:inline">{prefix}</span>
              <input
                className="w-full min-w-0 rounded-xl bg-transparent px-3.5 py-2.5 text-sm text-kc-ink focus:outline-none sm:pl-0"
                value={draft.slug}
                maxLength={LIMITS.slug}
                disabled={!canEdit}
                onChange={(e) => set({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-") })}
              />
            </div>
          </Field>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200/70 bg-white p-5 shadow-sm">
        <h2 className="font-display text-lg font-semibold text-kc-ink">What families read</h2>
        <div className="mt-4 space-y-4">
          <Field label="Welcome text (optional)" hint="At the top of the form: for example the session you're admitting for, or what happens after applying">
            <textarea className={inputClass} rows={4} maxLength={LIMITS.intro} value={draft.intro} disabled={!canEdit} onChange={(e) => set({ intro: e.target.value })} />
          </Field>
          <Field label="When applications are closed (optional)" hint="Shown instead of the form">
            <textarea className={inputClass} rows={2} maxLength={LIMITS.closedMessage} value={draft.closedMessage} disabled={!canEdit} onChange={(e) => set({ closedMessage: e.target.value })} placeholder="For example: Applications for the next session open in May." />
          </Field>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200/70 bg-white p-5 shadow-sm">
        <h2 className="font-display text-lg font-semibold text-kc-ink">Classes families can apply for</h2>
        {classes.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">Your school has no classes yet, so the form won&apos;t ask which class. Add classes in School Manager.</p>
        ) : (
          <>
            <div className="mt-3">
              <Toggle checked={allClasses} onChange={(v) => set({ classIds: v ? [] : classes.map((c) => c.id) })} label="Every class" hint={allClasses ? "Families can pick any of your classes" : "Families can pick only the classes ticked below"} />
            </div>
            {!allClasses && (
              <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {classes.map((c) => {
                  const on = draft.classIds.includes(c.id);
                  return (
                    <label key={c.id} className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm ${on ? "border-kc-navy bg-kc-sky/50" : "border-slate-200"}`}>
                      <input type="checkbox" className="accent-kc-navy" checked={on} disabled={!canEdit} onChange={(e) => set({ classIds: e.target.checked ? [...draft.classIds, c.id] : draft.classIds.filter((x) => x !== c.id) })} />
                      {c.name}
                    </label>
                  );
                })}
              </div>
            )}
          </>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200/70 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-kc-ink">Questions</h2>
            <p className="mt-1 text-sm text-slate-500">Turn default questions off, change their wording, or add your own. Applications already sent keep the questions they answered.</p>
          </div>
          {canEdit && (
            <button
              type="button"
              className={btn.secondary}
              disabled={customCount >= LIMITS.questions}
              onClick={() => setEditing({ q: { id: "", label: "", type: "short", required: false, enabled: true, section: "other" }, index: -1 })}
            >
              <Plus className="h-4 w-4" aria-hidden="true" /> Add a question
            </button>
          )}
        </div>
        <ul className="mt-4 divide-y divide-slate-100">
          {draft.questions.map((q, i) => {
            const locked = isLocked(q.builtIn);
            return (
              <li key={q.id || i} className={`flex flex-col gap-3 py-3 sm:flex-row sm:items-center ${q.enabled ? "" : "opacity-60"}`}>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-kc-ink">
                    {q.label}
                    {q.required && q.enabled && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">Required</span>}
                    {!q.enabled && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">Off</span>}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {TYPE_NAME[q.type] || q.type} · {SECTION_LABELS[q.section]} · {q.builtIn ? "Default question" : "Your question"}
                    {locked && (
                      <span className="ml-1 inline-flex items-center gap-1">
                        · <Lock className="h-3 w-3" aria-hidden="true" /> always asked, so the school can reply
                      </span>
                    )}
                  </p>
                </div>
                {canEdit && (
                  <div className="flex items-center gap-1">
                    {!locked && (
                      <label className="mr-2 flex items-center gap-2 text-xs text-slate-600">
                        <input type="checkbox" className="accent-kc-navy" checked={q.enabled} onChange={(e) => setQuestions((qs) => qs.map((x, j) => (j === i ? { ...x, enabled: e.target.checked } : x)))} />
                        Ask
                      </label>
                    )}
                    <button type="button" className={btn.icon} onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move "${q.label}" up`}>
                      <ArrowUp className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button type="button" className={btn.icon} onClick={() => move(i, 1)} disabled={i === draft.questions.length - 1} aria-label={`Move "${q.label}" down`}>
                      <ArrowDown className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button type="button" className={btn.icon} onClick={() => setEditing({ q, index: i })} aria-label={`Edit "${q.label}"`}>
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                    </button>
                    {!q.builtIn && (
                      <button type="button" className={`${btn.icon} hover:!text-red-600`} onClick={() => setQuestions((qs) => qs.filter((_, j) => j !== i))} aria-label={`Remove "${q.label}"`}>
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <p className="mt-3 text-xs text-slate-500">The form shows questions in this order, grouped as About the child, About you and More questions.</p>
      </section>

      {canEdit && (
        <div className="sticky bottom-0 z-30 -mx-1 rounded-2xl border border-slate-200 bg-white/95 px-4 py-3 shadow-lg backdrop-blur">
          <div className="flex flex-wrap items-center justify-end gap-3">
            {dirty && <span className="text-sm text-slate-500">You have changes that aren&apos;t saved</span>}
            <button type="button" className={btn.secondary} disabled={!dirty || saving} onClick={() => setDraft(saved)}>
              Undo changes
            </button>
            <button type="button" className={btn.primary} disabled={!dirty || saving} onClick={save}>
              <Save className="h-4 w-4" aria-hidden="true" /> {saving ? "Saving…" : "Save form"}
            </button>
          </div>
        </div>
      )}

      {editing && (
        <QuestionEditor
          q={editing.q}
          onClose={() => setEditing(null)}
          onSave={(q) => {
            setQuestions((qs) => (editing.index < 0 ? [...qs, q] : qs.map((x, j) => (j === editing.index ? q : x))));
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}
