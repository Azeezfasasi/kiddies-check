"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowRight, BookOpen, CheckCircle2, ClipboardCheck, Copy, FileText, Layers, Loader2, School, Search, TriangleAlert } from "lucide-react";
import { toast } from "react-hot-toast";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { btn, inputClass, PageHeader } from "@/components/dashboard-ui";

type SchoolRow = { id: string; name: string; location: string; classes: number; subjects: number };
type ClassRow = { id: string; name: string; level: string; subjectIds: string[]; exists: boolean };
type SubjectRow = { id: string; name: string; code: string; exists: boolean };
type Source = {
  classes: ClassRow[];
  subjects: SubjectRow[];
  scoring: { available: boolean; targetHasOwn: boolean };
  reportCards: { available: boolean; targetHasOwn: boolean };
  target: { classes: number; subjects: number } | null;
};
type ExtraState = "not-chosen" | "source-has-none" | "target-has-own" | "copy";
type Preview = {
  from: string;
  to: string;
  classes: { create: string[]; skip: string[] };
  subjects: { create: string[]; skip: string[] };
  links: number;
  scoring: ExtraState;
  reportCards: ExtraState;
};

async function api(path: string, init?: RequestInit) {
  const res = await fetch(path, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.success === false) throw new Error(data.message || "Something went wrong");
  return data;
}
const ENDPOINT = "/api/admin/school-setup-copy";
const post = (body: Record<string, unknown>) => api(ENDPOINT, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
// "a, b and c"
const listOf = (parts: string[]) => {
  const p = parts.filter(Boolean);
  return p.length > 1 ? `${p.slice(0, -1).join(", ")} and ${p[p.length - 1]}` : p[0] || "";
};
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function Step({ n, title, hint, done, active, children }: { n: number; title: string; hint?: string; done: boolean; active: boolean; children?: ReactNode }) {
  return (
    <section className={`rounded-2xl border bg-white p-5 shadow-sm transition sm:p-6 ${active ? "border-kc-navy/20" : "border-slate-200/70"}`}>
      <div className="flex items-start gap-3">
        <span
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${
            done ? "bg-kc-leaf text-white" : active ? "bg-kc-navy text-white" : "bg-slate-100 text-slate-500"
          }`}
        >
          {done ? <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> : n}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className={`font-display text-lg font-semibold ${active || done ? "text-kc-ink" : "text-slate-400"}`}>{title}</h2>
          {hint && <p className="text-sm text-slate-500">{hint}</p>}
        </div>
      </div>
      {children && <div className="mt-4 sm:pl-11">{children}</div>}
    </section>
  );
}

function SchoolPicker({ schools, value, onChange, exclude, label }: { schools: SchoolRow[]; value: string; onChange: (id: string) => void; exclude?: string; label: string }) {
  const [q, setQ] = useState("");
  const list = schools.filter((s) => s.id !== exclude && (!q || s.name.toLowerCase().includes(q.toLowerCase())));
  return (
    <div>
      <div className="relative mb-3">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search schools…" aria-label={`Search ${label}`} className={`${inputClass} pl-9`} />
      </div>
      <div className="grid max-h-72 gap-2 overflow-y-auto pr-1 sm:grid-cols-2" role="radiogroup" aria-label={label}>
        {list.map((s) => {
          const on = value === s.id;
          return (
            <button
              key={s.id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange(s.id)}
              className={`flex items-start gap-3 rounded-xl border p-3 text-left transition ${on ? "border-kc-navy bg-kc-sky/60 ring-2 ring-kc-navy/15" : "border-slate-200 hover:border-kc-navy/30 hover:bg-slate-50"}`}
            >
              <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${on ? "bg-kc-navy text-white" : "bg-slate-100 text-slate-500"}`}>
                <School className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <span className="block truncate font-medium text-kc-ink">{s.name}</span>
                <span className="block text-xs text-slate-500">
                  {plural(s.classes, "class", "classes")} · {plural(s.subjects, "subject")}
                  {s.location ? ` · ${s.location}` : ""}
                </span>
              </span>
            </button>
          );
        })}
        {!list.length && <p className="text-sm text-slate-500">No schools match.</p>}
      </div>
    </div>
  );
}

function Checklist<T extends { id: string; name: string; exists: boolean }>({
  title,
  icon,
  items,
  selected,
  onToggle,
  onAll,
  detail,
}: {
  title: string;
  icon: ReactNode;
  items: T[];
  selected: Set<string>;
  onToggle: (item: T) => void;
  onAll: (on: boolean) => void;
  detail?: (item: T) => string;
}) {
  const [q, setQ] = useState("");
  const shown = items.filter((i) => !q || i.name.toLowerCase().includes(q.toLowerCase()));
  const chosen = items.filter((i) => selected.has(i.id)).length;
  return (
    <div className="flex min-h-0 flex-col rounded-xl border border-slate-200">
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-3 py-2.5">
        <p className="flex items-center gap-2 font-semibold text-kc-ink">
          {icon} {title} <span className="text-sm font-normal text-slate-500">{chosen} of {items.length}</span>
        </p>
        <div className="flex gap-1 text-xs font-semibold">
          <button type="button" onClick={() => onAll(true)} className="rounded-md px-2 py-1 text-kc-navy hover:bg-kc-sky/60">
            All
          </button>
          <button type="button" onClick={() => onAll(false)} className="rounded-md px-2 py-1 text-slate-500 hover:bg-slate-100">
            None
          </button>
        </div>
      </div>
      {items.length > 8 && (
        <div className="border-b border-slate-100 p-2">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Filter ${title.toLowerCase()}…`} aria-label={`Filter ${title.toLowerCase()}`} className={`${inputClass} py-1.5 text-sm`} />
        </div>
      )}
      <ul className="max-h-80 divide-y divide-slate-50 overflow-y-auto">
        {shown.map((i) => (
          <li key={i.id}>
            <label className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-slate-50">
              <input type="checkbox" checked={selected.has(i.id)} onChange={() => onToggle(i)} className="h-4 w-4 rounded border-slate-300 text-kc-navy focus:ring-kc-navy/30" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-kc-ink">{i.name}</span>
                {detail && <span className="block truncate text-xs text-slate-500">{detail(i)}</span>}
              </span>
              {i.exists && <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200">Already there</span>}
            </label>
          </li>
        ))}
        {!shown.length && <li className="px-3 py-6 text-center text-sm text-slate-500">{items.length ? "Nothing matches." : `This school has no ${title.toLowerCase()}.`}</li>}
      </ul>
    </div>
  );
}

function Extra({
  icon,
  title,
  text,
  checked,
  onChange,
  state,
}: {
  icon: ReactNode;
  title: string;
  text: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  state: { available: boolean; targetHasOwn: boolean };
}) {
  const disabled = !state.available || state.targetHasOwn;
  const note = !state.available ? "The source school hasn't set this up, so there's nothing to copy." : state.targetHasOwn ? "The new school already has its own, so it will be kept." : null;
  return (
    <label className={`flex items-start gap-3 rounded-xl border p-3 transition ${disabled ? "cursor-not-allowed border-slate-200 bg-slate-50/70" : checked ? "cursor-pointer border-kc-navy/30 bg-kc-sky/40" : "cursor-pointer border-slate-200 hover:bg-slate-50"}`}>
      <input type="checkbox" checked={checked && !disabled} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="mt-1 h-4 w-4 rounded border-slate-300 text-kc-navy focus:ring-kc-navy/30" />
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-kc-navy ring-1 ring-slate-200">{icon}</span>
      <span className="min-w-0">
        <span className={`block font-medium ${disabled ? "text-slate-500" : "text-kc-ink"}`}>{title}</span>
        <span className="block text-sm text-slate-500">{text}</span>
        {note && <span className="mt-1 block text-xs font-medium text-amber-700">{note}</span>}
      </span>
    </label>
  );
}

function NameList({ names, tone }: { names: string[]; tone: "create" | "skip" }) {
  const [open, setOpen] = useState(false);
  if (!names.length) return null;
  const shown = open ? names : names.slice(0, 12);
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {shown.map((n) => (
        <span key={n} className={`rounded-full px-2 py-0.5 text-xs ${tone === "create" ? "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200" : "bg-slate-100 text-slate-600"}`}>
          {n}
        </span>
      ))}
      {names.length > 12 && (
        <button type="button" onClick={() => setOpen((v) => !v)} className="text-xs font-semibold text-kc-navy hover:underline">
          {open ? "Show fewer" : `+${names.length - 12} more`}
        </button>
      )}
    </div>
  );
}

export default function CopySchoolSetupPage() {
  const [schools, setSchools] = useState<SchoolRow[]>([]);
  const [fromId, setFromId] = useState("");
  const [toId, setToId] = useState("");
  const [source, setSource] = useState<Source | null>(null);
  const [sourceLoading, setSourceLoading] = useState(false);
  const [classIds, setClassIds] = useState<Set<string>>(new Set());
  const [subjectIds, setSubjectIds] = useState<Set<string>>(new Set());
  const [scoring, setScoring] = useState(true);
  const [reportCards, setReportCards] = useState(true);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [nothingToDo, setNothingToDo] = useState(false);
  const [previewError, setPreviewError] = useState("");
  const [previewing, setPreviewing] = useState(false);
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState<Preview | null>(null);

  const loadSchools = () =>
    api(`${ENDPOINT}?view=schools`)
      .then((d) => setSchools(d.schools || []))
      .catch((e) => toast.error(e.message));
  useEffect(() => {
    loadSchools();
  }, []);

  // What the source has, marked against the target; everything chosen to start with
  useEffect(() => {
    setSource(null);
    if (!fromId || !toId) return;
    setSourceLoading(true);
    api(`${ENDPOINT}?view=source&fromSchoolId=${fromId}&toSchoolId=${toId}`)
      .then((d: Source) => {
        setSource(d);
        setClassIds(new Set(d.classes.map((c) => c.id)));
        setSubjectIds(new Set(d.subjects.map((s) => s.id)));
      })
      .catch((e) => toast.error(e.message))
      .finally(() => setSourceLoading(false));
  }, [fromId, toId]);

  const fromSchool = schools.find((s) => s.id === fromId);
  const toSchool = schools.find((s) => s.id === toId);
  const subjectName = useMemo(() => new Map(source?.subjects.map((s) => [s.id, s.name])), [source]);

  // Ask the server what would happen (nothing is saved)
  useEffect(() => {
    setPreview(null);
    setPreviewError("");
    if (!source || !fromId || !toId) return;
    const t = setTimeout(() => {
      setPreviewing(true);
      post({ fromSchoolId: fromId, toSchoolId: toId, classIds: [...classIds], subjectIds: [...subjectIds], scoring, reportCards, dryRun: true })
        .then((d) => {
          setPreview(d.preview);
          setNothingToDo(!!d.nothingToDo);
        })
        .catch((e) => setPreviewError(e.message))
        .finally(() => setPreviewing(false));
    }, 300);
    return () => clearTimeout(t);
  }, [source, fromId, toId, classIds, subjectIds, scoring, reportCards]);

  // Choosing a class brings the subjects it takes along
  const toggleClass = (c: ClassRow) => {
    const next = new Set(classIds);
    if (next.has(c.id)) next.delete(c.id);
    else {
      next.add(c.id);
      setSubjectIds((s) => new Set([...s, ...c.subjectIds]));
    }
    setClassIds(next);
  };
  const toggleSubject = (s: SubjectRow) =>
    setSubjectIds((prev) => {
      const next = new Set(prev);
      if (next.has(s.id)) next.delete(s.id);
      else next.add(s.id);
      return next;
    });

  const run = async () => {
    setRunning(true);
    try {
      const d = await post({ fromSchoolId: fromId, toSchoolId: toId, classIds: [...classIds], subjectIds: [...subjectIds], scoring, reportCards, dryRun: false });
      setDone(d.preview);
      loadSchools();
      toast.success("Set-up copied");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "The copy couldn't be completed");
    } finally {
      setRunning(false);
    }
  };

  const startOver = () => {
    setDone(null);
    setFromId("");
    setToId("");
    setSource(null);
  };

  const extraLine = (state: ExtraState, what: string) =>
    state === "copy" ? `Copy the ${what}` : state === "target-has-own" ? `Keep the new school's own ${what}` : state === "source-has-none" ? `No ${what} to copy` : null;

  return (
    <ProtectedRoute allowedRoles={["admin"]}>
      <div className="mx-auto max-w-5xl">
        <PageHeader eyebrow="Platform" title="Copy school set-up" subtitle="Give a new school a head start: copy classes, subjects, grading and report card layout from a school that's already set up." />

        {done ? (
          <div className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-white p-6 text-center shadow-sm sm:p-8">
            <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-kc-leaf text-white shadow-md">
              <CheckCircle2 className="h-7 w-7" aria-hidden="true" />
            </span>
            <h2 className="mt-4 font-display text-2xl font-semibold text-kc-ink">{done.to} is set up</h2>
            <p className="mx-auto mt-2 max-w-lg text-slate-600">
              Copied from {done.from}: {listOf([
                plural(done.classes.create.length, "class", "classes"),
                plural(done.subjects.create.length, "subject"),
                plural(done.links, "subject link"),
                done.scoring === "copy" ? "the scoring and grading" : "",
                done.reportCards === "copy" ? "the report card layout" : "",
              ])}
              .
            </p>
            <p className="mx-auto mt-2 max-w-lg text-sm text-slate-500">
              Next, the school assigns its own class teachers and subject teachers. Switch to {done.to} with the school switcher to see its classes and subjects.
            </p>
            <button type="button" onClick={startOver} className={`${btn.primary} mt-6`}>
              Copy another school
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <Step n={1} title="Copy from" hint="A school that's already set up the way you want." done={!!fromId} active={!fromId}>
              {fromSchool ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-kc-sky/50 px-4 py-3">
                  <span>
                    <span className="font-semibold text-kc-ink">{fromSchool.name}</span>
                    <span className="ml-2 text-sm text-slate-500">
                      {plural(fromSchool.classes, "class", "classes")} · {plural(fromSchool.subjects, "subject")}
                    </span>
                  </span>
                  <button type="button" onClick={() => setFromId("")} className="text-sm font-semibold text-kc-navy hover:underline">
                    Change
                  </button>
                </div>
              ) : (
                <SchoolPicker schools={schools} value={fromId} onChange={(id) => (setFromId(id), id === toId && setToId(""))} label="School to copy from" />
              )}
            </Step>

            <Step n={2} title="Copy to" hint="Usually the school that has just joined." done={!!toId} active={!!fromId && !toId}>
              {fromId &&
                (toSchool ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-kc-sky/50 px-4 py-3">
                    <span>
                      <span className="font-semibold text-kc-ink">{toSchool.name}</span>
                      <span className="ml-2 text-sm text-slate-500">
                        has {plural(toSchool.classes, "class", "classes")} · {plural(toSchool.subjects, "subject")} now
                      </span>
                    </span>
                    <button type="button" onClick={() => setToId("")} className="text-sm font-semibold text-kc-navy hover:underline">
                      Change
                    </button>
                  </div>
                ) : (
                  <SchoolPicker schools={schools} value={toId} onChange={setToId} exclude={fromId} label="School to copy to" />
                ))}
            </Step>

            <Step n={3} title="Choose what to copy" hint="Everything is chosen to start with. Ticking a class also ticks the subjects it takes." done={false} active={!!source}>
              {sourceLoading && (
                <div className="flex items-center gap-2 text-sm text-slate-500">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading {fromSchool?.name}&apos;s set-up…
                </div>
              )}
              {source && (
                <div className="space-y-4">
                  <div className="grid gap-4 lg:grid-cols-2">
                    <Checklist
                      title="Classes"
                      icon={<Layers className="h-4 w-4 text-kc-navy" aria-hidden="true" />}
                      items={source.classes}
                      selected={classIds}
                      onToggle={toggleClass}
                      onAll={(on) => {
                        setClassIds(new Set(on ? source.classes.map((c) => c.id) : []));
                        if (on) setSubjectIds((s) => new Set([...s, ...source.classes.flatMap((c) => c.subjectIds)]));
                      }}
                      detail={(c) => {
                        const names = c.subjectIds.map((id) => subjectName.get(id)).filter(Boolean);
                        return `${c.level === "secondary" ? "Secondary" : "Primary"} · ${names.length ? plural(names.length, "subject") : "no subjects linked"}`;
                      }}
                    />
                    <Checklist
                      title="Subjects"
                      icon={<BookOpen className="h-4 w-4 text-kc-navy" aria-hidden="true" />}
                      items={source.subjects}
                      selected={subjectIds}
                      onToggle={toggleSubject}
                      onAll={(on) => setSubjectIds(new Set(on ? source.subjects.map((s) => s.id) : []))}
                      detail={(s) => s.code}
                    />
                  </div>
                  <p className="text-xs text-slate-500">
                    Teachers aren&apos;t copied: the new school assigns its own. &ldquo;Already there&rdquo; means {toSchool?.name} has one with the same name, so it&apos;s skipped and
                    only linked.
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Extra
                      icon={<ClipboardCheck className="h-4 w-4" aria-hidden="true" />}
                      title="Scoring and grading"
                      text="What each assessment is scored out of, and the grading scale."
                      checked={scoring}
                      onChange={setScoring}
                      state={source.scoring}
                    />
                    <Extra
                      icon={<FileText className="h-4 w-4" aria-hidden="true" />}
                      title="Report card layout"
                      text="Which sections and fields appear on each card. Head teacher sign-off isn't copied."
                      checked={reportCards}
                      onChange={setReportCards}
                      state={source.reportCards}
                    />
                  </div>
                </div>
              )}
            </Step>

            <Step n={4} title="Review and copy" hint="Nothing is changed until you press Copy. It all happens at once, or not at all." done={false} active={!!preview}>
              {source && (
                <div aria-live="polite">
                  {previewing && !preview && (
                    <div className="flex items-center gap-2 text-sm text-slate-500">
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Working it out…
                    </div>
                  )}
                  {previewError && (
                    <p className="flex items-center gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">
                      <TriangleAlert className="h-4 w-4 shrink-0" aria-hidden="true" /> {previewError}
                    </p>
                  )}
                  {preview && (
                    <div className={`space-y-4 transition-opacity ${previewing ? "opacity-60" : ""}`}>
                      <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-slate-600">
                        <span className="rounded-full bg-slate-100 px-3 py-1">{preview.from}</span>
                        <ArrowRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
                        <span className="rounded-full bg-kc-navy px-3 py-1 text-white">{preview.to}</span>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-3">
                        {[
                          { label: "New classes", n: preview.classes.create.length, skip: preview.classes.skip.length },
                          { label: "New subjects", n: preview.subjects.create.length, skip: preview.subjects.skip.length },
                          { label: "Subject links", n: preview.links, skip: 0 },
                        ].map((t) => (
                          <div key={t.label} className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                            <p className="text-sm text-slate-500">{t.label}</p>
                            <p className="text-2xl font-semibold tabular-nums text-kc-ink">{t.n}</p>
                            {t.skip > 0 && <p className="text-xs text-slate-500">{t.skip} already there, skipped</p>}
                          </div>
                        ))}
                      </div>
                      {(preview.classes.create.length > 0 || preview.subjects.create.length > 0) && (
                        <div className="space-y-2 text-sm">
                          {preview.classes.create.length > 0 && (
                            <div>
                              <p className="font-medium text-kc-ink">Classes to create</p>
                              <NameList names={preview.classes.create} tone="create" />
                            </div>
                          )}
                          {preview.subjects.create.length > 0 && (
                            <div>
                              <p className="font-medium text-kc-ink">Subjects to create</p>
                              <NameList names={preview.subjects.create} tone="create" />
                            </div>
                          )}
                        </div>
                      )}
                      <ul className="space-y-1 text-sm text-slate-600">
                        {[extraLine(preview.scoring, "scoring and grading"), extraLine(preview.reportCards, "report card layout")].filter(Boolean).map((line) => (
                          <li key={line} className="flex items-center gap-2">
                            <CheckCircle2 className={`h-4 w-4 ${line!.startsWith("Copy") ? "text-kc-leaf" : "text-slate-300"}`} aria-hidden="true" /> {line}
                          </li>
                        ))}
                      </ul>
                      {nothingToDo ? (
                        <p className="rounded-xl bg-slate-100 px-3 py-2 text-sm text-slate-600">{preview.to} already has everything you chose. There&apos;s nothing to copy.</p>
                      ) : (
                        <div className="flex justify-end">
                          <button type="button" onClick={run} disabled={running || previewing} className={btn.primary}>
                            {running ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
                            {running ? "Copying…" : `Copy to ${preview.to}`}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </Step>
          </div>
        )}
      </div>
    </ProtectedRoute>
  );
}
