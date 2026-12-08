"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Eye, History, Loader2, RotateCcw, School, Sparkles, Star, Trophy, User, Users } from "lucide-react";
import toast from "react-hot-toast";
import { EmptyState, PageHeader, btn } from "@/components/dashboard-ui";
import { ASSESSMENT_TYPES, type AssessmentType } from "@/utils/assessmentScoring";
import { DEFAULT_STARS_RULES, SCHOOL_MEASURES, TEACHER_MEASURES, describeRules, normalizeRules, rulesProblems, type StarsRules } from "@/utils/starsRules";

type Pick = { name: string; subtitle: string | null; score: number } | null;
type Summary = Record<"school" | "teacher" | "student", { winner: Pick; runnersUp: { name: string; score: number }[] } | null>;
type HistoryItem = { effectiveFrom: string; at: string | null; by: string };

const fmtDay = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

function Weight({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
      <span className={`text-sm font-medium ${value ? "text-kc-ink" : "text-slate-400 line-through"}`}>{label}</span>
      <div role="radiogroup" aria-label={`${label}: how much it counts`} className="flex overflow-hidden rounded-lg border border-slate-200">
        {[0, 1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            onClick={() => onChange(n)}
            className={`h-8 min-w-9 px-2 text-xs font-semibold transition ${value === n ? (n ? "bg-kc-navy text-white" : "bg-slate-600 text-white") : "bg-white text-slate-500 hover:bg-slate-50"} ${n ? "border-l border-slate-200" : ""}`}
          >
            {n === 0 ? "Off" : `×${n}`}
          </button>
        ))}
      </div>
    </div>
  );
}

function Stepper({ label, hint, value, min, max, onChange, suffix = "" }: { label: string; hint?: string; value: number; min: number; max: number; onChange: (v: number) => void; suffix?: string }) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
      <span>
        <span className="block text-sm font-medium text-kc-ink">{label}</span>
        {hint && <span className="block text-xs text-slate-500">{hint}</span>}
      </span>
      <div className="flex items-center rounded-lg border border-slate-200">
        <button type="button" onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min} aria-label={`Less: ${label}`} className="h-8 w-8 text-lg text-slate-500 hover:bg-slate-50 disabled:opacity-30">
          −
        </button>
        <span className="w-14 border-x border-slate-200 text-center text-sm font-semibold tabular-nums text-kc-ink" aria-live="polite">
          {value}
          {suffix}
        </span>
        <button type="button" onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max} aria-label={`More: ${label}`} className="h-8 w-8 text-lg text-slate-500 hover:bg-slate-50 disabled:opacity-30">
          +
        </button>
      </div>
    </div>
  );
}

function Percent({ label, hint, value, onChange }: { label: string; hint?: string; value: number; onChange: (v: number) => void }) {
  return (
    <label className="block">
      <span className="flex items-baseline justify-between gap-2">
        <span>
          <span className="block text-sm font-medium text-kc-ink">{label}</span>
          {hint && <span className="block text-xs text-slate-500">{hint}</span>}
        </span>
        <span className="text-sm font-semibold tabular-nums text-kc-navy">{value === 0 ? "No minimum" : `${value}%`}</span>
      </span>
      <input type="range" min={0} max={100} step={5} value={value} onChange={(e) => onChange(Number(e.target.value))} className="mt-2 w-full accent-kc-navy" />
    </label>
  );
}

function Toggle({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <span>
        <span className="block text-sm font-medium text-kc-ink">{label}</span>
        {hint && <span className="block text-xs text-slate-500">{hint}</span>}
      </span>
      <button type="button" role="switch" aria-checked={value} aria-label={label} onClick={() => onChange(!value)} className={`relative h-6 w-11 shrink-0 rounded-full transition ${value ? "bg-kc-navy" : "bg-slate-300"}`}>
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${value ? "left-[22px]" : "left-0.5"}`} />
      </button>
    </div>
  );
}

function Section({ icon: Icon, title, tone, children }: { icon: typeof School; title: string; tone: string; children: React.ReactNode }) {
  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200/70 bg-white shadow-sm">
      <h2 className={`flex items-center gap-2 bg-gradient-to-r px-5 py-3 font-semibold text-white ${tone}`}>
        <Trophy className="h-4 w-4" aria-hidden="true" /> <Icon className="h-4 w-4" aria-hidden="true" /> {title}
      </h2>
      <div className="space-y-5 p-5">{children}</div>
    </section>
  );
}

function Sub({ children }: { children: React.ReactNode }) {
  return <p className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-400">{children}</p>;
}

export default function StarsRulesPage() {
  const [saved, setSaved] = useState<StarsRules | null>(null);
  const [rules, setRules] = useState<StarsRules>(DEFAULT_STARS_RULES);
  const [appliesFrom, setAppliesFrom] = useState("");
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [denied, setDenied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [preview, setPreview] = useState<{ week: { label: string }; actual: Summary; preview: Summary } | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/stars-rules");
    if (res.status === 403) return setDenied(true);
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return toast.error(d.message || "Couldn't load the rules");
    setSaved(d.rules);
    setRules(d.rules);
    setAppliesFrom(d.appliesFrom);
    setHistory(d.history || []);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const draft = useMemo(() => normalizeRules(rules), [rules]);
  const text = useMemo(() => describeRules(draft), [draft]);
  const problems = rulesProblems(draft);
  const dirty = saved !== null && JSON.stringify(draft) !== JSON.stringify(normalizeRules(saved));
  const isDefault = JSON.stringify(draft) === JSON.stringify(DEFAULT_STARS_RULES);

  // Any change makes an earlier preview out of date
  useEffect(() => setPreview(null), [rules]);

  const set = <K extends keyof StarsRules>(k: K, patch: Partial<StarsRules[K]>) => setRules((r) => ({ ...r, [k]: { ...r[k], ...patch } }));
  const schoolCounted = Object.values(draft.school.weights).filter((w) => w > 0).length;
  const teacherCounted = Object.values(draft.teacher.weights).filter((w) => w > 0).length;

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch("/api/admin/stars-rules", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rules: draft }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.message || "Couldn't save the rules");
      toast.success("Rules saved. They apply to this week's stars, announced next Monday.");
      load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save the rules");
    } finally {
      setSaving(false);
    }
  };
  const runPreview = async () => {
    setPreviewing(true);
    try {
      const res = await fetch("/api/admin/stars-rules", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rules: draft }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.message || "Couldn't preview");
      setPreview(d);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't preview");
    } finally {
      setPreviewing(false);
    }
  };

  if (denied) return <EmptyState icon={Star} title="Not available for your role" text="Only KiddiesCheck admins and platform staff can change the stars of the week rules." />;
  if (!saved) {
    return (
      <div className="flex items-center justify-center gap-2 py-24 text-sm text-slate-500">
        <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> Loading the rules…
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl pb-24">
      <PageHeader
        eyebrow="Platform"
        title="Stars of the week rules"
        subtitle="How the school, teacher and student of the week are picked. One set of rules for every school."
        actions={
          <button type="button" className={btn.secondary} onClick={() => setRules(DEFAULT_STARS_RULES)} disabled={isDefault}>
            <RotateCcw className="h-4 w-4" aria-hidden="true" /> Reset to defaults
          </button>
        }
      />
      <p className="mb-6 rounded-xl border border-kc-navy/15 bg-kc-sky/50 px-4 py-3 text-sm text-slate-700">
        Saved changes apply from <strong>this week&apos;s stars</strong> (the week starting {appliesFrom ? fmtDay(appliesFrom) : "this Monday"}), which are announced next Monday. Weeks already picked keep their winners.
      </p>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start">
        <div className="space-y-6">
          <Section icon={School} title="School of the week" tone="from-[#1e3a8a] to-[#2f5fb8]">
            <div className="space-y-3">
              <Sub>What counts, and how much</Sub>
              {SCHOOL_MEASURES.map((m) => (
                <Weight key={m.key} label={m.label} value={rules.school.weights[m.key]} onChange={(v) => set("school", { weights: { ...rules.school.weights, [m.key]: v } })} />
              ))}
            </div>
            <div className="space-y-4 border-t border-slate-100 pt-4">
              <Sub>Who can win</Sub>
              <Stepper label="Measures needed with data" hint={`Out of the ${schoolCounted} that count`} value={draft.school.minMeasures} min={1} max={Math.max(1, schoolCounted)} onChange={(v) => set("school", { minMeasures: v })} />
              <Percent label="Register marked at least" hint="Pupils × school days marked in the week" value={rules.school.minMarked} onChange={(v) => set("school", { minMarked: v })} />
            </div>
          </Section>

          <Section icon={User} title="Teacher of the week" tone="from-[#b7791f] to-[#f5b83d]">
            <div className="space-y-3">
              <Sub>What counts, and how much</Sub>
              {TEACHER_MEASURES.map((m) => (
                <Weight key={m.key} label={m.label} value={rules.teacher.weights[m.key]} onChange={(v) => set("teacher", { weights: { ...rules.teacher.weights, [m.key]: v } })} />
              ))}
              <p className="text-xs text-slate-500">Assessments are compared with the most active teacher, so the busiest teacher scores 100%.</p>
            </div>
            <div className="space-y-4 border-t border-slate-100 pt-4">
              <Sub>Who can win</Sub>
              <Stepper label="Measures needed with data" hint={`Out of the ${teacherCounted} that count`} value={draft.teacher.minMeasures} min={1} max={Math.max(1, teacherCounted)} onChange={(v) => set("teacher", { minMeasures: v })} />
              <Stepper label="Days signed in, at least" hint="0 = no minimum" value={rules.teacher.minSignInDays} min={0} max={5} onChange={(v) => set("teacher", { minSignInDays: v })} />
              <Stepper label="Assessments recorded, at least" hint="0 = no minimum" value={rules.teacher.minAssessments} min={0} max={50} onChange={(v) => set("teacher", { minAssessments: v })} />
              <Toggle
                label="Limit days away"
                hint="Leave out teachers recorded sick, on leave or on duty for too many days"
                value={rules.teacher.maxAwayDays !== null}
                onChange={(on) => set("teacher", { maxAwayDays: on ? 1 : null })}
              />
              {rules.teacher.maxAwayDays !== null && (
                <Stepper label="Days away, at most" value={rules.teacher.maxAwayDays} min={0} max={5} onChange={(v) => set("teacher", { maxAwayDays: v })} />
              )}
              <Toggle label="Class teachers only" hint="Only teachers who are the class teacher of an arm can win" value={rules.teacher.classTeachersOnly} onChange={(v) => set("teacher", { classTeachersOnly: v })} />
            </div>
          </Section>

          <Section icon={Users} title="Student of the week" tone="from-[#15803d] to-[#34a853]">
            <div className="space-y-3">
              <Sub>Assessments that count</Sub>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  aria-pressed={rules.student.types.length === 0}
                  onClick={() => set("student", { types: [] })}
                  className={`rounded-full px-3 py-1.5 text-sm font-medium ring-1 transition ${rules.student.types.length === 0 ? "bg-kc-navy text-white ring-kc-navy" : "bg-white text-slate-600 ring-slate-200 hover:ring-slate-300"}`}
                >
                  All types
                </button>
                {ASSESSMENT_TYPES.map((t) => {
                  const on = rules.student.types.includes(t.value);
                  return (
                    <button
                      key={t.value}
                      type="button"
                      aria-pressed={on}
                      onClick={() => set("student", { types: on ? rules.student.types.filter((x) => x !== t.value) : [...rules.student.types, t.value as AssessmentType] })}
                      className={`rounded-full px-3 py-1.5 text-sm font-medium ring-1 transition ${on ? "bg-emerald-600 text-white ring-emerald-600" : "bg-white text-slate-600 ring-slate-200 hover:ring-slate-300"}`}
                    >
                      {t.label}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="space-y-4 border-t border-slate-100 pt-4">
              <Sub>Who can win</Sub>
              <Stepper label="Assessments, at least" value={rules.student.minAssessments} min={1} max={20} onChange={(v) => set("student", { minAssessments: v })} />
              <Percent label="Attendance at least" hint="On the days marked. Pupils with no register marked still qualify." value={rules.student.minAttendance} onChange={(v) => set("student", { minAttendance: v })} />
            </div>
            <div className="space-y-2 border-t border-slate-100 pt-4">
              <Sub>Breaking a tie</Sub>
              <ol className="space-y-2">
                {rules.student.ties.map((t, i) => (
                  <li key={t} className="flex items-center gap-3 rounded-xl border border-slate-200 px-3 py-2 text-sm">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-600">{i + 1}</span>
                    <span className="flex-1 font-medium text-kc-ink">{t === "assessments" ? "More assessments" : "Better attendance"}</span>
                    <button
                      type="button"
                      disabled={i === 0}
                      onClick={() => set("student", { ties: [...rules.student.ties].reverse() })}
                      aria-label={`Move ${t} up`}
                      className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                    >
                      <ArrowUp className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={i === rules.student.ties.length - 1}
                      onClick={() => set("student", { ties: [...rules.student.ties].reverse() })}
                      aria-label={`Move ${t} down`}
                      className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                    >
                      <ArrowDown className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ol>
            </div>
          </Section>
        </div>

        <aside className="space-y-6 lg:sticky lg:top-4">
          <section className="rounded-2xl border border-slate-200/70 bg-white p-5 shadow-sm">
            <h2 className="flex items-center gap-2 font-semibold text-kc-ink">
              <Sparkles className="h-4 w-4 text-kc-navy" aria-hidden="true" /> How it&apos;s chosen
            </h2>
            <p className="mt-1 text-xs text-slate-500">What people see under &quot;How it&apos;s chosen&quot; in Spotlight.</p>
            <dl className="mt-3 space-y-3 text-sm">
              {(["school", "teacher", "student"] as const).map((k) => (
                <div key={k}>
                  <dt className="font-semibold text-kc-ink">{k === "school" ? "School" : k === "teacher" ? "Teacher" : "Student"} of the week</dt>
                  <dd className="mt-0.5 leading-relaxed text-slate-600">{text[k]}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="rounded-2xl border border-slate-200/70 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 font-semibold text-kc-ink">
                <Eye className="h-4 w-4 text-kc-navy" aria-hidden="true" /> Preview
              </h2>
              <button type="button" onClick={runPreview} disabled={previewing || problems.length > 0} className={`${btn.secondary} !px-3 !py-1.5 !text-xs`}>
                {previewing && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />} Try on last week
              </button>
            </div>
            {!preview ? (
              <p className="mt-2 text-sm text-slate-500">See who would have won last week across all schools with these rules, next to who actually won.</p>
            ) : (
              <div className="mt-3 space-y-3">
                <p className="text-xs text-slate-500">{preview.week.label.replace(/\s*\(Week \d+\)/, "")} · all schools</p>
                {(["school", "teacher", "student"] as const).map((k) => {
                  const now = preview.actual[k]?.winner;
                  const next = preview.preview[k]?.winner;
                  const changed = (now?.name ?? "") !== (next?.name ?? "");
                  return (
                    <div key={k} className={`rounded-xl border px-3 py-2 text-sm ${changed ? "border-amber-300 bg-amber-50" : "border-slate-200"}`}>
                      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{k} of the week</p>
                      <p className="mt-1 text-slate-600">
                        Actual: <span className="font-medium text-kc-ink">{now ? `${now.name} (${now.score})` : "nobody"}</span>
                      </p>
                      <p className="text-slate-600">
                        With these rules: <span className="font-semibold text-kc-ink">{next ? `${next.name} (${next.score})` : "nobody"}</span>
                        {changed && <span className="ml-1 text-xs font-semibold text-amber-700">· changes</span>}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-slate-200/70 bg-white p-5 shadow-sm">
            <h2 className="flex items-center gap-2 font-semibold text-kc-ink">
              <History className="h-4 w-4 text-kc-navy" aria-hidden="true" /> Changes
            </h2>
            {history.length === 0 ? (
              <p className="mt-2 text-sm text-slate-500">Using the default rules. No changes yet.</p>
            ) : (
              <ul className="mt-2 divide-y divide-slate-100 text-sm">
                {history.map((h, i) => (
                  <li key={i} className="py-2">
                    <span className="font-medium text-kc-ink">{h.by}</span>
                    <span className="text-slate-500">
                      {" "}
                      · {h.at ? new Date(h.at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : ""} · from week of {fmtDay(h.effectiveFrom)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>

      {/* Save bar */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur lg:left-72">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
          <p className={`text-sm ${problems.length ? "text-rose-700" : "text-slate-500"}`}>{problems[0] ?? (dirty ? "You have unsaved changes." : "All changes saved.")}</p>
          <div className="flex gap-2">
            {dirty && (
              <button type="button" className={btn.ghost} onClick={() => setRules(saved)}>
                Discard
              </button>
            )}
            <button type="button" className={btn.primary} onClick={save} disabled={!dirty || saving || problems.length > 0}>
              {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Save rules
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
