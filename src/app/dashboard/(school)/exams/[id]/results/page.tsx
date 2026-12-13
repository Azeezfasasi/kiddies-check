"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { AlertCircle, ArrowLeft, BarChart3, Check, ChevronDown, Download, Hourglass, PenLine, Trophy, Users, X as XIcon } from "lucide-react";
import { btn, EmptyState, LoadingBlock, PageHeader, StatTile } from "@/components/dashboard-ui";

const STATUS_STYLE: Record<string, string> = {
  "in-progress": "bg-kc-sky text-kc-navy",
  submitted: "bg-amber-50 text-amber-700",
  graded: "bg-emerald-50 text-emerald-700",
};
const STATUS_LABEL: Record<string, string> = { "in-progress": "In progress", submitted: "Awaiting marking", graded: "Marked" };

const pct = (score: number, max: number) => (max ? Math.round((score / max) * 1000) / 10 : 0);
const band = (p: number) => (p >= 70 ? "text-emerald-700" : p >= 50 ? "text-amber-700" : "text-rose-700");
const barTone = (p: number) => (p >= 70 ? "bg-emerald-500" : p >= 50 ? "bg-amber-400" : "bg-rose-500");
const studentName = (a) => [a.student?.firstName, a.student?.lastName].filter(Boolean).join(" ") || "Unknown student";

export default function ExamResultsPage() {
  const { id } = useParams();
  const router = useRouter();
  const [exam, setExam] = useState(null);
  const [attempts, setAttempts] = useState([]);
  const [questions, setQuestions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [expandedId, setExpandedId] = useState("");

  useEffect(() => {
    if (!localStorage.getItem("token")) {
      router.push("/login");
      return;
    }
    (async () => {
      try {
        const res = await fetch(`/api/exams/${id}/results`);
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.message || (res.status === 404 ? "This exam doesn't exist any more." : "We couldn't load the results."));
        setExam(data.exam);
        setAttempts(data.attempts || []);
        setQuestions(data.questions || []);
      } catch (err) {
        setError(err instanceof Error ? err.message : "We couldn't load the results.");
      } finally {
        setLoading(false);
      }
    })();
  }, [id, router]);

  // Only fully marked attempts count towards the score figures
  const finished = useMemo(() => attempts.filter((a) => a.status === "graded" && typeof a.score === "number"), [attempts]);
  const awaiting = attempts.filter((a) => a.status === "submitted").length;
  const theoryQuestions = questions.filter((q) => q.type === "theory");
  const hasTheory = theoryQuestions.length > 0;
  const stats = useMemo(() => {
    const percents = finished.map((a) => pct(a.score, a.maxScore || exam?.totalMarks || 0));
    return {
      finished: finished.length,
      inProgress: attempts.filter((a) => a.status === "in-progress").length,
      average: percents.length ? percents.reduce((s, n) => s + n, 0) / percents.length : 0,
      best: percents.length ? Math.max(...percents) : 0,
    };
  }, [finished, attempts.length, exam]);

  // Sort finished attempts by score, best first, with anyone still writing at the end
  const sorted = useMemo(
    () => {
      const rank = (a) => (a.status === "graded" ? 0 : a.status === "submitted" ? 1 : 2);
      return [...attempts].sort((a, b) => rank(a) - rank(b) || (b.score ?? -1) - (a.score ?? -1));
    },
    [attempts]
  );

  const answerRecord = (attempt, questionId) => attempt.answers?.find((ans) => ans.question === questionId || ans.question?.toString?.() === questionId);
  const answerFor = (attempt, questionId) => answerRecord(attempt, questionId)?.selectedOptionId || null;

  const exportCsv = () => {
    const rows = [["Student", ...(hasTheory ? ["Objective", "Theory"] : []), "Score", "Out of", "Percent", "Status", "Submitted"]];
    sorted.forEach((a) => {
      const max = a.maxScore || exam?.totalMarks || 0;
      const marked = a.status === "graded";
      rows.push([
        studentName(a),
        ...(hasTheory ? [a.objectiveScore ?? "", marked ? a.theoryScore ?? "" : ""] : []),
        marked ? a.score ?? "" : "",
        max,
        marked && typeof a.score === "number" ? String(pct(a.score, max)) : "",
        (STATUS_LABEL[a.status] || a.status) + (a.autoSubmitted ? " (time ran out)" : ""),
        a.submittedAt ? new Date(a.submittedAt).toLocaleString() : "",
      ]);
    });
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${(exam?.title || "exam").replace(/[^a-z0-9-_ ]/gi, "").trim() || "exam"}-results.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  if (loading) return <LoadingBlock label="Loading results…" />;

  if (error || !exam) {
    return (
      <div className="mx-auto max-w-xl">
        <EmptyState
          icon={AlertCircle}
          title="Results unavailable"
          text={error || "This exam doesn't exist any more."}
          action={
            <Link href="/dashboard/exams" className={btn.secondary}>
              Back to exams
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl">
      <Link href="/dashboard/exams" className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-kc-navy">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> All exams
      </Link>
      <PageHeader
        eyebrow="Exam results"
        title={exam.title}
        subtitle={[exam.class?.name, exam.subject?.name, [exam.term, exam.academicYear].filter(Boolean).join(" "), `${exam.totalMarks} marks`].filter(Boolean).join(" · ")}
        actions={
          attempts.length > 0 || hasTheory ? (
            <>
              {hasTheory && (
                <Link href={`/dashboard/exams/${id}/marking`} className={btn.primary}>
                  <PenLine className="h-4 w-4" aria-hidden="true" /> Mark theory{awaiting ? ` (${awaiting})` : ""}
                </Link>
              )}
              {attempts.length > 0 && (
                <button type="button" onClick={exportCsv} className={btn.secondary}>
                  <Download className="h-4 w-4" aria-hidden="true" /> Export CSV
                </button>
              )}
            </>
          ) : null
        }
      />

      {awaiting > 0 && (
        <div className="mb-6 flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-amber-900 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm">
            <strong className="font-semibold">
              {awaiting} student{awaiting === 1 ? "'s" : "s'"} theory answers need marking.
            </strong>{" "}
            Their results reach parents and report cards once marked.
          </p>
          <Link href={`/dashboard/exams/${id}/marking`} className={`${btn.primary} shrink-0`}>
            <PenLine className="h-4 w-4" aria-hidden="true" /> Start marking
          </Link>
        </div>
      )}

      <div className="mb-6 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatTile icon={Users} label={hasTheory ? "Marked" : "Finished"} value={stats.finished} tone="navy" index={0} />
        <StatTile icon={BarChart3} label="Average score" value={stats.average} decimals={1} suffix="%" tone={stats.average >= 70 ? "leaf" : stats.average >= 50 ? "sun" : "coral"} index={1} />
        <StatTile icon={Trophy} label="Top score" value={stats.best} decimals={1} suffix="%" tone="violet" index={2} />
        <StatTile icon={Hourglass} label="Still writing" value={stats.inProgress} tone={stats.inProgress ? "teal" : "slate"} index={3} />
      </div>

      {attempts.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No attempts yet"
          text={exam.accessCode ? `Students join at /cbt with the access code ${exam.accessCode}. Results appear here as they finish.` : "Results appear here as students finish the exam."}
        />
      ) : (
        <ul className="overflow-hidden rounded-2xl border border-slate-200/70 bg-white shadow-sm">
          {sorted.map((a, rank) => {
            const max = a.maxScore || exam.totalMarks || 0;
            const done = a.status === "graded" && typeof a.score === "number";
            const waiting = a.status === "submitted";
            const p = done ? pct(a.score, max) : 0;
            const open = expandedId === a._id;
            return (
              <li key={a._id} className="border-b border-slate-100 last:border-b-0">
                <div className="flex flex-wrap items-center gap-3 px-4 py-3 sm:flex-nowrap sm:gap-4 sm:px-5">
                  <span className="w-6 shrink-0 text-center text-sm font-semibold text-slate-400" aria-hidden="true">
                    {done ? rank + 1 : "–"}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-kc-ink">{studentName(a)}</p>
                    <p className="text-xs text-slate-500">
                      <span className={`mr-1.5 rounded-full px-2 py-0.5 font-medium ${STATUS_STYLE[a.status] || STATUS_STYLE.submitted}`}>
                        {STATUS_LABEL[a.status] || a.status}
                        {a.autoSubmitted ? " · time ran out" : ""}
                      </span>
                      {a.submittedAt && new Date(a.submittedAt).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
                    </p>
                  </div>
                  {done ? (
                    <>
                      <span className="hidden w-28 shrink-0 sm:block" aria-hidden="true">
                        <span className="block h-1.5 overflow-hidden rounded-full bg-slate-100">
                          <span className={`block h-full rounded-full ${barTone(p)}`} style={{ width: `${Math.min(100, p)}%` }} />
                        </span>
                      </span>
                      <span className="w-24 shrink-0 text-right">
                        <span className={`font-display text-lg font-semibold tabular-nums ${band(p)}`}>{a.score}</span>
                        <span className="text-sm text-slate-400"> / {max}</span>
                        <span className="block text-xs text-slate-500">{p}%</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setExpandedId(open ? "" : a._id)}
                        aria-expanded={open}
                        className={`${btn.ghost} shrink-0`}
                      >
                        Answers <ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
                      </button>
                    </>
                  ) : waiting ? (
                    <>
                      <span className="shrink-0 text-right text-sm text-slate-600">
                        Objective {a.objectiveScore ?? 0} / {a.objectiveMax ?? 0}
                        <span className="block text-xs text-amber-700">Theory not marked yet</span>
                      </span>
                      <button type="button" onClick={() => setExpandedId(open ? "" : a._id)} aria-expanded={open} className={`${btn.ghost} shrink-0`}>
                        Answers <ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
                      </button>
                    </>
                  ) : (
                    <span className="text-sm text-slate-500">Still writing…</span>
                  )}
                </div>

                {open && (
                  <div className="kc-anim-drop space-y-3 border-t border-slate-100 bg-kc-cream/40 px-4 py-4 sm:px-5">
                    {questions.map((q, index) => {
                      if (q.type === "theory") {
                        const rec = answerRecord(a, q._id);
                        const text = (rec?.text || "").trim();
                        const markedQ = rec?.marksAwarded != null || !text;
                        return (
                          <div key={q._id} className="rounded-xl border border-violet-200 bg-white p-3 sm:p-4">
                            <p className="mb-2 flex items-start gap-2 text-sm font-medium text-kc-ink">
                              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-violet-100 text-violet-700">
                                <PenLine className="h-3 w-3" aria-hidden="true" />
                              </span>
                              <span className="flex-1">
                                {index + 1}. {q.text}
                              </span>
                              <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${markedQ ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>
                                {markedQ ? `${text ? rec?.marksAwarded : 0} / ${q.marks}` : `Not marked · ${q.marks}`}
                              </span>
                            </p>
                            <div className="ml-7">
                              {text ? <p className="whitespace-pre-wrap rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-800">{rec.text}</p> : <p className="text-xs italic text-slate-400">No answer given</p>}
                              {rec?.feedback && <p className="mt-2 text-sm text-violet-900">Teacher&apos;s comment: {rec.feedback}</p>}
                            </div>
                          </div>
                        );
                      }
                      const selected = answerFor(a, q._id);
                      const correct = q.options.find((o) => o.isCorrect);
                      const right = selected && correct && selected === correct._id;
                      return (
                        <div key={q._id} className="rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
                          <p className="mb-2 flex items-start gap-2 text-sm font-medium text-kc-ink">
                            <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${right ? "bg-emerald-100 text-emerald-700" : "bg-rose-100 text-rose-600"}`}>
                              {right ? <Check className="h-3.5 w-3.5" aria-label="Correct" /> : <XIcon className="h-3.5 w-3.5" aria-label="Incorrect" />}
                            </span>
                            <span>
                              {index + 1}. {q.text}
                            </span>
                          </p>
                          {q.imageUrl && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={q.imageUrl} alt={`Diagram for question ${index + 1}`} className="mb-2 ml-7 max-h-48 max-w-[calc(100%-1.75rem)] rounded-lg border border-slate-200" />
                          )}
                          <div className="ml-7 space-y-1">
                            {q.options.map((option) => {
                              const isSelected = option._id === selected;
                              return (
                                <div
                                  key={option._id}
                                  className={`rounded-lg px-2.5 py-1.5 text-sm ${
                                    option.isCorrect ? "bg-emerald-50 font-medium text-emerald-800" : isSelected ? "bg-rose-50 font-medium text-rose-800" : "text-slate-600"
                                  }`}
                                >
                                  {option.text}
                                  {isSelected && <span className="ml-2 text-xs italic">(their answer)</span>}
                                  {option.isCorrect && !isSelected && <span className="ml-2 text-xs italic">(correct answer)</span>}
                                </div>
                              );
                            })}
                            {!selected && <p className="text-xs italic text-slate-400">No answer given</p>}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
