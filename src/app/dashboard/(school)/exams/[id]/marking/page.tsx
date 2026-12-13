"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { AlertCircle, ArrowLeft, BookOpenCheck, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Loader2, PenLine, Users } from "lucide-react";
import toast from "react-hot-toast";
import { btn, EmptyState, inputClass, LoadingBlock, PageHeader } from "@/components/dashboard-ui";

type Question = { _id: string; label: string; text: string; imageUrl: string | null; marks: number; markingGuide: string };
type Answer = { text: string; marksAwarded: number | null; feedback: string; markedBy: string | null };
type Attempt = {
  _id: string;
  student: { name: string; enrollmentNo: string };
  status: "submitted" | "graded";
  submittedAt?: string;
  autoSubmitted: boolean;
  score: number;
  maxScore: number;
  objectiveScore: number | null;
  objectiveMax: number | null;
  answers: Record<string, Answer>;
  pending: number;
};
type Data = { exam: { _id: string; title: string; class?: { name: string }; subject?: { name: string } }; questions: Question[]; attempts: Attempt[]; inProgress: number };
type Draft = { marks: string; feedback: string };

const key = (attemptId: string, questionId: string) => `${attemptId}:${questionId}`;

/** Mark boxes: whole or half marks from 0 to the question's marks. */
function MarkInput({ id, value, max, onChange, disabled }: { id: string; value: string; max: number; onChange: (v: string) => void; disabled?: boolean }) {
  const n = Number(value);
  const bad = value !== "" && (!Number.isFinite(n) || n < 0 || n > max);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label htmlFor={id} className="text-sm font-medium text-kc-ink">
        Marks
      </label>
      <input
        id={id}
        type="number"
        inputMode="decimal"
        min={0}
        max={max}
        step={0.5}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={bad}
        className={`w-20 rounded-lg border px-2.5 py-1.5 text-sm ${bad ? "border-rose-400 bg-rose-50" : "border-slate-200 bg-white"}`}
      />
      <span className="text-sm text-slate-500">/ {max}</span>
      {max <= 10 && (
        <div className="flex flex-wrap gap-1" role="group" aria-label="Quick marks">
          {Array.from({ length: max + 1 }, (_, i) => (
            <button
              key={i}
              type="button"
              disabled={disabled}
              onClick={() => onChange(String(i))}
              className={`h-7 min-w-7 rounded-md px-1.5 text-xs font-semibold ring-1 transition ${value !== "" && Number(value) === i ? "bg-kc-navy text-white ring-kc-navy" : "bg-white text-slate-600 ring-slate-200 hover:ring-kc-navy/40"}`}
            >
              {i}
            </button>
          ))}
        </div>
      )}
      {bad && <span className="w-full text-xs text-rose-600">Enter a mark from 0 to {max}</span>}
    </div>
  );
}

function Guide({ text }: { text: string }) {
  const [open, setOpen] = useState(true);
  if (!text) return <p className="text-xs italic text-slate-400">No marking guide for this question</p>;
  return (
    <div className="rounded-lg border border-violet-200 bg-violet-50/70">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-violet-800">
        <span className="inline-flex items-center gap-1.5">
          <BookOpenCheck className="h-3.5 w-3.5" aria-hidden="true" /> Marking guide
        </span>
        <ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      {open && <p className="whitespace-pre-wrap px-3 pb-3 text-sm text-violet-950">{text}</p>}
    </div>
  );
}

export default function ExamMarkingPage() {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [view, setView] = useState<"student" | "question">("student");
  const [current, setCurrent] = useState(""); // attempt id (by student) or question id (by question)
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [saving, setSaving] = useState(false);
  const [onlyUnmarked, setOnlyUnmarked] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/exams/${id}/marking`);
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.success) throw new Error(d.message || "Couldn't load the answers to mark");
      setData(d);
      setDrafts({});
      return d as Data;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load the answers to mark");
      return null;
    }
  }, [id]);

  useEffect(() => {
    load().then((d) => {
      if (!d) return;
      const first = d.attempts.find((a) => a.pending > 0) || d.attempts[0];
      setCurrent(first?._id || "");
    });
  }, [load]);

  const draftFor = (attempt: Attempt, q: Question): Draft => {
    const k = key(attempt._id, q._id);
    if (drafts[k]) return drafts[k];
    const a = attempt.answers[q._id];
    return { marks: a?.marksAwarded == null ? "" : String(a.marksAwarded), feedback: a?.feedback || "" };
  };
  const setDraft = (attempt: Attempt, q: Question, patch: Partial<Draft>) =>
    setDrafts((prev) => ({ ...prev, [key(attempt._id, q._id)]: { ...draftFor(attempt, q), ...patch } }));

  const changed = useMemo(() => Object.keys(drafts).length, [drafts]);
  const attempts = data?.attempts ?? [];
  const questions = data?.questions ?? [];
  const markedCount = attempts.filter((a) => a.status === "graded").length;
  const visibleAttempts = onlyUnmarked ? attempts.filter((a) => a.pending > 0) : attempts;

  /** Saves the changed marks (one request per student). Returns true when everything saved. */
  const save = async (attemptIds?: string[]) => {
    if (!data) return false;
    const byAttempt = new Map<string, { questionId: string; marks: number | null; feedback: string }[]>();
    for (const [k, d] of Object.entries(drafts)) {
      const [attemptId, questionId] = k.split(":");
      if (attemptIds && !attemptIds.includes(attemptId)) continue;
      const q = questions.find((x) => x._id === questionId);
      const n = d.marks === "" ? null : Number(d.marks);
      if (q && n != null && (!Number.isFinite(n) || n < 0 || n > q.marks)) {
        toast.error(`${q.label}: enter a mark from 0 to ${q.marks}`);
        return false;
      }
      byAttempt.set(attemptId, [...(byAttempt.get(attemptId) ?? []), { questionId, marks: n, feedback: d.feedback }]);
    }
    if (!byAttempt.size) return true;
    setSaving(true);
    try {
      const results = await Promise.all(
        [...byAttempt].map(async ([attemptId, marks]) => {
          const res = await fetch(`/api/exam-attempts/${attemptId}/marks`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ marks }) });
          const d = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(d.message || "Couldn't save the marks");
          return d as { released: boolean };
        })
      );
      const released = results.filter((r) => r.released).length;
      toast.success(released ? `Marks saved. ${released} result${released === 1 ? "" : "s"} released to parents and report cards.` : "Marks saved");
      const keepView = current;
      await load();
      setCurrent(keepView);
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save the marks");
      return false;
    } finally {
      setSaving(false);
    }
  };

  if (error) {
    return (
      <div className="mx-auto max-w-xl">
        <EmptyState
          icon={AlertCircle}
          title="Marking unavailable"
          text={error}
          action={
            <Link href={`/dashboard/exams/${id}/results`} className={btn.secondary}>
              Back to results
            </Link>
          }
        />
      </div>
    );
  }
  if (!data) return <LoadingBlock label="Loading answers…" />;

  const subtitle = [data.exam.class?.name, data.exam.subject?.name].filter(Boolean).join(" · ");
  const header = (
    <>
      <Link href={`/dashboard/exams/${id}/results`} className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-kc-navy">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Results
      </Link>
      <PageHeader eyebrow="Mark theory answers" title={data.exam.title} subtitle={subtitle} />
    </>
  );

  if (!questions.length || !attempts.length) {
    return (
      <div className="mx-auto max-w-5xl">
        {header}
        <EmptyState
          icon={questions.length ? Users : PenLine}
          title={questions.length ? "Nothing to mark yet" : "No theory questions"}
          text={
            questions.length
              ? data.inProgress
                ? `${data.inProgress} student${data.inProgress === 1 ? " is" : "s are"} still writing. Their answers appear here once they submit.`
                : "Answers appear here once students submit the exam."
              : "This exam only has objective questions, which are marked automatically."
          }
        />
      </div>
    );
  }

  const attempt = attempts.find((a) => a._id === current) || attempts[0];
  const question = questions.find((q) => q._id === current) || questions[0];
  const idx = visibleAttempts.findIndex((a) => a._id === attempt._id);
  const go = async (step: number) => {
    if (changed && !(await save([attempt._id]))) return;
    const list = visibleAttempts.length ? visibleAttempts : attempts;
    const next = list[(Math.max(0, idx) + step + list.length) % list.length];
    if (next) setCurrent(next._id);
  };

  return (
    <div className="mx-auto max-w-5xl">
      {header}

      <div className="mb-5 flex flex-col gap-3 rounded-2xl border border-slate-200/70 bg-white p-3 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-4">
        <div>
          <p className="text-sm font-semibold text-kc-ink">
            {markedCount} of {attempts.length} student{attempts.length === 1 ? "" : "s"} fully marked
          </p>
          <div className="mt-1.5 h-1.5 w-56 max-w-full overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
            <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${(markedCount / attempts.length) * 100}%` }} />
          </div>
          {data.inProgress > 0 && <p className="mt-1 text-xs text-slate-500">{data.inProgress} still writing</p>}
        </div>
        <div className="inline-flex rounded-full bg-slate-100 p-1" role="tablist" aria-label="Mark by">
          {(
            [
              ["student", "By student"],
              ["question", "By question"],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              onClick={async () => {
                if (changed && !(await save())) return;
                setView(v);
                setCurrent(v === "student" ? (attempts.find((a) => a.pending > 0) || attempts[0])._id : questions[0]._id);
              }}
              className={`rounded-full px-4 py-1.5 text-sm font-semibold transition ${view === v ? "bg-white text-kc-navy shadow-sm" : "text-slate-500 hover:text-kc-ink"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {view === "student" ? (
        <div className="grid gap-4 lg:grid-cols-[16rem,1fr]">
          <aside className="rounded-2xl border border-slate-200/70 bg-white p-2 shadow-sm lg:max-h-[70vh] lg:overflow-y-auto">
            <label className="flex items-center gap-2 px-2 py-1.5 text-xs font-medium text-slate-600">
              <input type="checkbox" checked={onlyUnmarked} onChange={(e) => setOnlyUnmarked(e.target.checked)} className="h-4 w-4 accent-kc-navy" />
              Only students still to mark
            </label>
            <label htmlFor="mk-student" className="sr-only">
              Student
            </label>
            <select
              id="mk-student"
              value={attempt._id}
              onChange={async (e) => {
                if (changed && !(await save([attempt._id]))) return;
                setCurrent(e.target.value);
              }}
              className={`${inputClass} lg:hidden`}
            >
              {visibleAttempts.map((a) => (
                <option key={a._id} value={a._id}>
                  {a.student.name} {a.pending ? `(${a.pending} to mark)` : "(marked)"}
                </option>
              ))}
            </select>
            <ul className="hidden lg:block">
              {visibleAttempts.map((a) => (
                <li key={a._id}>
                  <button
                    type="button"
                    onClick={async () => {
                      if (a._id === attempt._id) return;
                      if (changed && !(await save([attempt._id]))) return;
                      setCurrent(a._id);
                    }}
                    aria-current={a._id === attempt._id}
                    className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-sm transition ${a._id === attempt._id ? "bg-kc-sky font-semibold text-kc-navy" : "text-slate-700 hover:bg-slate-50"}`}
                  >
                    {a.pending ? <span className="h-2 w-2 shrink-0 rounded-full bg-amber-400" aria-hidden="true" /> : <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />}
                    <span className="min-w-0 flex-1 truncate">{a.student.name}</span>
                    <span className="shrink-0 text-xs text-slate-500">{a.pending ? `${a.pending} left` : `${a.score}/${a.maxScore}`}</span>
                  </button>
                </li>
              ))}
            </ul>
          </aside>

          <section className="space-y-4" aria-label={`Answers from ${attempt.student.name}`}>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200/70 bg-white px-4 py-3 shadow-sm">
              <div>
                <p className="font-display text-lg font-semibold text-kc-ink">{attempt.student.name}</p>
                <p className="text-xs text-slate-500">
                  Objective {attempt.objectiveScore ?? 0} / {attempt.objectiveMax ?? 0}
                  {attempt.autoSubmitted ? " · time ran out" : ""}
                  {attempt.status === "graded" ? ` · Final ${attempt.score} / ${attempt.maxScore}` : ""}
                </p>
              </div>
              <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${attempt.status === "graded" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>
                {attempt.status === "graded" ? "Marked · result released" : `${attempt.pending} answer${attempt.pending === 1 ? "" : "s"} to mark`}
              </span>
            </div>

            {questions.map((q) => {
              const ans = attempt.answers[q._id];
              const blank = !ans?.text?.trim();
              const d = draftFor(attempt, q);
              return (
                <article key={q._id} className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm sm:p-5">
                  <div className="mb-2 flex items-start gap-3">
                    <span className="flex h-8 shrink-0 items-center justify-center rounded-lg bg-violet-100 px-2 text-sm font-bold text-violet-800">{q.label}</span>
                    <p className="flex-1 whitespace-pre-line font-medium text-kc-ink">{q.text}</p>
                    <span className="shrink-0 text-xs text-slate-500">{q.marks} marks</span>
                  </div>
                  {q.imageUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={q.imageUrl} alt={`Diagram for ${q.label}`} className="mb-3 max-h-56 rounded-lg border border-slate-200" />
                  )}
                  <div className="grid gap-3 md:grid-cols-2">
                    <div>
                      <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Student&apos;s answer</p>
                      {blank ? (
                        <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm italic text-slate-400">No answer given: scored 0 automatically</p>
                      ) : (
                        <p className="max-h-80 overflow-y-auto whitespace-pre-wrap rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-800">{ans.text}</p>
                      )}
                    </div>
                    <Guide text={q.markingGuide} />
                  </div>
                  {!blank && (
                    <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">
                      <MarkInput id={`m-${attempt._id}-${q._id}`} value={d.marks} max={q.marks} onChange={(v) => setDraft(attempt, q, { marks: v })} disabled={saving} />
                      <label className="block text-sm">
                        <span className="text-slate-600">Comment for the student and parent (optional)</span>
                        <textarea value={d.feedback} onChange={(e) => setDraft(attempt, q, { feedback: e.target.value })} rows={2} maxLength={1000} disabled={saving} className={`${inputClass} mt-1`} />
                      </label>
                      {ans?.markedBy && !drafts[key(attempt._id, q._id)] && <p className="text-xs text-slate-400">Marked by {ans.markedBy}</p>}
                    </div>
                  )}
                </article>
              );
            })}
          </section>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Theory question">
            {questions.map((q) => {
              const left = attempts.filter((a) => a.answers[q._id]?.text?.trim() && a.answers[q._id]?.marksAwarded == null).length;
              return (
                <button
                  key={q._id}
                  type="button"
                  role="tab"
                  aria-selected={q._id === question._id}
                  onClick={async () => {
                    if (changed && !(await save())) return;
                    setCurrent(q._id);
                  }}
                  className={`rounded-full px-3.5 py-1.5 text-sm font-semibold ring-1 transition ${q._id === question._id ? "bg-kc-navy text-white ring-kc-navy" : "bg-white text-slate-600 ring-slate-200 hover:ring-kc-navy/40"}`}
                >
                  {q.label}
                  <span className={`ml-1.5 text-xs ${q._id === question._id ? "text-white/80" : left ? "text-amber-700" : "text-emerald-700"}`}>{left ? `${left} left` : "done"}</span>
                </button>
              );
            })}
          </div>

          <div className="rounded-2xl border border-violet-200 bg-white p-4 shadow-sm sm:p-5">
            <div className="mb-2 flex items-start gap-3">
              <span className="flex h-8 shrink-0 items-center justify-center rounded-lg bg-violet-100 px-2 text-sm font-bold text-violet-800">{question.label}</span>
              <p className="flex-1 whitespace-pre-line font-medium text-kc-ink">{question.text}</p>
              <span className="shrink-0 text-xs text-slate-500">{question.marks} marks</span>
            </div>
            {question.imageUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={question.imageUrl} alt={`Diagram for ${question.label}`} className="mb-3 max-h-56 rounded-lg border border-slate-200" />
            )}
            <Guide text={question.markingGuide} />
          </div>

          <ul className="space-y-3">
            {attempts.map((a) => {
              const ans = a.answers[question._id];
              const blank = !ans?.text?.trim();
              const d = draftFor(a, question);
              return (
                <li key={a._id} className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p className="font-semibold text-kc-ink">{a.student.name}</p>
                    {!blank && ans?.marksAwarded != null && !drafts[key(a._id, question._id)] && <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-label="Marked" />}
                  </div>
                  {blank ? (
                    <p className="text-sm italic text-slate-400">No answer given: scored 0 automatically</p>
                  ) : (
                    <>
                      <p className="max-h-60 overflow-y-auto whitespace-pre-wrap rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-800">{ans.text}</p>
                      <div className="mt-3 grid gap-2 md:grid-cols-[auto,1fr] md:items-start">
                        <MarkInput id={`q-${a._id}-${question._id}`} value={d.marks} max={question.marks} onChange={(v) => setDraft(a, question, { marks: v })} disabled={saving} />
                        <label className="block text-sm">
                          <span className="sr-only">Comment for {a.student.name}</span>
                          <input value={d.feedback} onChange={(e) => setDraft(a, question, { feedback: e.target.value })} maxLength={1000} placeholder="Comment (optional)" disabled={saving} className={inputClass} />
                        </label>
                      </div>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div className="sticky bottom-0 z-30 -mx-3 mt-6 border-t border-slate-200 bg-white/95 px-3 py-3 backdrop-blur md:-mx-6 md:px-6">
        <div className="flex items-center justify-between gap-2">
          <p className="hidden text-xs text-slate-500 sm:block">{changed ? `${changed} unsaved change${changed === 1 ? "" : "s"}` : "All changes saved"}</p>
          <div className="ml-auto flex gap-2">
            {view === "student" && (
              <button type="button" onClick={() => go(-1)} disabled={saving || attempts.length < 2} className={btn.secondary} aria-label="Previous student">
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
            <button type="button" onClick={() => save()} disabled={saving || !changed} className={btn.secondary}>
              {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Save
            </button>
            {view === "student" && (
              <button type="button" onClick={() => go(1)} disabled={saving || attempts.length < 2} className={btn.primary}>
                Save and next <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
