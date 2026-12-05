"use client";

import { useEffect, useMemo, useState } from "react";
import { Award, ClipboardList, FileText, GraduationCap, Hand, Loader2, NotebookPen, Plus, Settings2, Sparkles, Trash2, TriangleAlert, X } from "lucide-react";
import { toast } from "react-hot-toast";
import { btn } from "@/components/dashboard-ui";
import {
  ASSESSMENT_TYPES,
  DEFAULT_MAX_SCORES,
  GRADE_PRESETS,
  MAX_BANDS,
  bandRanges,
  resolveGradeScale,
  resolveMaxScores,
  validateGradeScale,
  WAEC_SCALE,
  type MaxScores,
} from "@/utils/assessmentScoring";

const ICONS = { classwork: NotebookPen, assignment: ClipboardList, test: FileText, exam: GraduationCap, project: Sparkles, participation: Hand };
const HINTS = {
  classwork: "Quick work done in class",
  assignment: "Homework and take-home tasks",
  test: "Class tests and continuous assessment",
  exam: "End-of-term examinations",
  project: "Longer pieces of work",
  participation: "Contribution in class",
};

type Row = { key: number; grade: string; min: string; remark: string };
let rowKey = 0;
const toRows = (bands: { grade: string; min: number; remark: string }[]): Row[] => bands.map((b) => ({ key: ++rowKey, grade: b.grade, min: String(b.min), remark: b.remark }));

const field = "rounded-xl border border-slate-200 px-3 py-2 text-sm text-kc-ink focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15";

/** School leaders set the usual "scored out of" for each type, and the school's grading scale. */
export default function ScoringSettings({ schoolId, onClose, onSaved }: { schoolId: string; onClose: () => void; onSaved?: (m: MaxScores) => void }) {
  const [tab, setTab] = useState<"totals" | "scale">("totals");
  const [values, setValues] = useState<Record<string, string>>(Object.fromEntries(Object.entries(DEFAULT_MAX_SCORES).map(([k, v]) => [k, String(v)])));
  const [rows, setRows] = useState<Row[]>(toRows(WAEC_SCALE));
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch(`/api/teacher/assessments/settings?schoolId=${schoolId}`)
      .then((r) => r.json())
      .then((d) => {
        if (!d.success) return;
        setValues(Object.fromEntries(Object.entries(resolveMaxScores(d.maxScores)).map(([k, v]) => [k, String(v)])));
        setRows(toRows(resolveGradeScale(d.gradeScale)));
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [schoolId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !saving && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [saving, onClose]);

  const invalidTotals = ASSESSMENT_TYPES.filter((t) => {
    const n = Number(values[t.value]);
    return !(Number.isFinite(n) && n > 0 && n <= 1000);
  });
  const scaleCheck = useMemo(() => validateGradeScale(rows.map((r) => ({ grade: r.grade, min: r.min === "" ? NaN : Number(r.min), remark: r.remark }))), [rows]);
  const preview = scaleCheck.problems.length ? [] : bandRanges(scaleCheck.bands);

  const setRow = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const save = async () => {
    if (invalidTotals.length) {
      setTab("totals");
      return toast.error(`Enter a number from 1 to 1000 for ${invalidTotals.map((t) => t.label).join(", ")}`);
    }
    if (scaleCheck.problems.length) {
      setTab("scale");
      return toast.error(scaleCheck.problems[0]);
    }
    setSaving(true);
    try {
      const res = await fetch("/api/teacher/assessments/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          schoolId,
          maxScores: Object.fromEntries(ASSESSMENT_TYPES.map((t) => [t.value, Number(values[t.value])])),
          gradeScale: scaleCheck.bands,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.message || "Couldn't save");
      toast.success("Scoring saved. New assessments will use it.");
      onSaved?.(resolveMaxScores(data.maxScores));
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save");
    } finally {
      setSaving(false);
    }
  };

  const tabBtn = (key: "totals" | "scale", label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={tab === key}
      onClick={() => setTab(key)}
      className={`-mb-px border-b-2 px-3 py-2 text-sm font-semibold transition ${tab === key ? "border-kc-navy text-kc-navy" : "border-transparent text-slate-500 hover:text-kc-ink"}`}
    >
      {label}
    </button>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="scoring-title">
      <div className="kc-anim-fade absolute inset-0 bg-kc-ink/50 backdrop-blur-[2px]" onClick={() => !saving && onClose()} />
      <div className="kc-anim-drop relative flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl">
        <div className="border-b border-slate-100 bg-gradient-to-br from-kc-sky/70 via-white to-kc-cream/60 px-5 pt-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-kc-navy text-white shadow-md shadow-kc-navy/20">
                <Settings2 className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <h2 id="scoring-title" className="font-display text-xl font-semibold text-kc-ink">
                  Scoring and grades
                </h2>
                <p className="text-sm text-slate-500">How your school scores assessments and turns percentages into grades.</p>
              </div>
            </div>
            <button type="button" onClick={onClose} disabled={saving} className={btn.icon} aria-label="Close">
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          <div className="mt-3 flex gap-1" role="tablist" aria-label="Scoring settings">
            {tabBtn("totals", "Scored out of")}
            {tabBtn("scale", "Grading scale")}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {loading ? (
            <p className="flex items-center gap-2 py-8 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading…
            </p>
          ) : tab === "totals" ? (
            <>
              <p className="mb-2 text-sm text-slate-600">What each type is usually scored out of. Teachers can still change it for a single assessment.</p>
              <ul className="divide-y divide-slate-100">
                {ASSESSMENT_TYPES.map((t) => {
                  const Icon = ICONS[t.value];
                  const bad = invalidTotals.some((x) => x.value === t.value);
                  return (
                    <li key={t.value} className="flex items-center gap-3 py-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-kc-sky text-kc-navy">
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <label htmlFor={`max-${t.value}`} className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-kc-ink">{t.label}</span>
                        <span className="block text-xs text-slate-500">{HINTS[t.value]}</span>
                      </label>
                      <span className="text-sm text-slate-400" aria-hidden="true">
                        out of
                      </span>
                      <input
                        id={`max-${t.value}`}
                        type="number"
                        inputMode="decimal"
                        min={1}
                        max={1000}
                        value={values[t.value]}
                        onChange={(e) => setValues((v) => ({ ...v, [t.value]: e.target.value }))}
                        aria-invalid={bad}
                        className={`w-20 rounded-xl border px-3 py-2 text-center text-base font-semibold text-kc-ink focus:outline-none focus:ring-2 ${
                          bad ? "border-red-300 focus:ring-red-200" : "border-slate-200 focus:border-kc-navy focus:ring-kc-navy/15"
                        }`}
                      />
                    </li>
                  );
                })}
              </ul>
              <button
                type="button"
                onClick={() => setValues(Object.fromEntries(ASSESSMENT_TYPES.map((t) => [t.value, "100"])))}
                className={`${btn.ghost} mt-2`}
              >
                Set all to 100
              </button>
            </>
          ) : (
            <>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-slate-600">Each grade starts at a percentage. Scores from that percentage up to the next grade get it.</p>
                <div className="flex flex-wrap gap-1.5" aria-label="Start from a preset">
                  {GRADE_PRESETS.map((p) => (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => setRows(toRows(p.bands))}
                      className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-kc-navy transition hover:border-kc-navy/30"
                    >
                      Use {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="overflow-hidden rounded-xl border border-slate-200">
                <div className="grid grid-cols-[4.5rem_6rem_1fr_2.5rem] gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <span>Grade</span>
                  <span>From %</span>
                  <span>Remark</span>
                  <span className="sr-only">Remove</span>
                </div>
                <ul className="divide-y divide-slate-100">
                  {rows.map((r, i) => (
                    <li key={r.key} className="grid grid-cols-[4.5rem_6rem_1fr_2.5rem] items-center gap-2 px-3 py-2">
                      <input aria-label={`Grade ${i + 1} name`} value={r.grade} maxLength={6} onChange={(e) => setRow(r.key, { grade: e.target.value })} className={`${field} text-center font-semibold`} placeholder="A" />
                      <input
                        aria-label={`Grade ${i + 1} starts at percent`}
                        type="number"
                        inputMode="decimal"
                        min={0}
                        max={100}
                        value={r.min}
                        onChange={(e) => setRow(r.key, { min: e.target.value })}
                        className={`${field} text-center`}
                        placeholder="70"
                      />
                      <input aria-label={`Grade ${i + 1} remark`} value={r.remark} maxLength={30} onChange={(e) => setRow(r.key, { remark: e.target.value })} className={field} placeholder="e.g. Excellent" />
                      <button
                        type="button"
                        onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                        disabled={rows.length <= 1}
                        className={btn.icon}
                        aria-label={`Remove grade ${r.grade || i + 1}`}
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
              {rows.length < MAX_BANDS && (
                <button type="button" onClick={() => setRows((rs) => [...rs, { key: ++rowKey, grade: "", min: "", remark: "" }])} className={`${btn.ghost} mt-2`}>
                  <Plus className="h-4 w-4" aria-hidden="true" /> Add grade
                </button>
              )}

              {scaleCheck.problems.length > 0 ? (
                <ul className="mt-3 space-y-1 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" role="status">
                  {scaleCheck.problems.map((p) => (
                    <li key={p} className="flex items-start gap-2">
                      <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> {p}
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="mt-4">
                  <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    <Award className="h-3.5 w-3.5" aria-hidden="true" /> How it reads
                  </p>
                  <ul className="flex flex-wrap gap-2">
                    {preview.map((b) => (
                      <li key={b.grade} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm">
                        <span className="font-semibold text-kc-ink">{b.grade}</span>
                        <span className="ml-1.5 tabular-nums text-slate-500">{b.range}</span>
                        {b.remark && <span className="block text-xs text-slate-500">{b.remark}</span>}
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 text-xs text-slate-500">Applies to new and edited assessments. Grades already recorded keep the grade they were given.</p>
                </div>
              )}
            </>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3">
          <button type="button" onClick={onClose} disabled={saving} className={btn.secondary}>
            Cancel
          </button>
          <button type="button" onClick={save} disabled={saving || loading} className={btn.primary}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Save
          </button>
        </div>
      </div>
    </div>
  );
}
