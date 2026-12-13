"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { AlertCircle, ArrowLeft, BarChart3, CheckCircle2, Clock, Copy, Pencil } from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "@/context/AuthContext";
import { can } from "@/utils/roles";
import { btn, EmptyState, LoadingBlock, PageHeader } from "@/components/dashboard-ui";

const STATUS_STYLE: Record<string, string> = {
  draft: "bg-slate-100 text-slate-600",
  published: "bg-emerald-50 text-emerald-700",
  closed: "bg-amber-50 text-amber-700",
};
const STATUS_LABEL: Record<string, string> = { draft: "Draft", published: "Live", closed: "Closed" };
const LETTERS = "ABCDEFGH";

export default function ExamPreviewPage() {
  const { id } = useParams();
  const router = useRouter();
  const { user, isAdmin, isSchoolLeader, isLearningSpecialist, isTeacher } = useAuth();
  const canEdit = isAdmin || isSchoolLeader || isLearningSpecialist || isTeacher || can(user?.role, "cbt", "edit");
  const [exam, setExam] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!localStorage.getItem("token")) {
      router.push("/login");
      return;
    }
    (async () => {
      try {
        const res = await fetch(`/api/exams/${id}`);
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.message || (res.status === 404 ? "This exam doesn't exist any more." : "We couldn't load this exam."));
        setExam(data.exam);
        setQuestions(data.questions || []);
      } catch (err) {
        setError(err instanceof Error ? err.message : "We couldn't load this exam.");
      } finally {
        setLoading(false);
      }
    })();
  }, [id, router]);

  if (loading) return <LoadingBlock label="Loading exam…" />;

  if (error || !exam) {
    return (
      <div className="mx-auto max-w-xl">
        <EmptyState icon={AlertCircle} title="Exam unavailable" text={error || "This exam doesn't exist any more."} action={<Link href="/dashboard/exams" className={btn.secondary}>Back to exams</Link>} />
      </div>
    );
  }

  const totalMarks = questions.reduce((n, q) => n + (Number(q.marks) || 0), 0) || exam.totalMarks;

  return (
    <div className="mx-auto max-w-3xl">
      <Link href="/dashboard/exams" className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-kc-navy">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> All exams
      </Link>
      <PageHeader
        eyebrow="Exam preview"
        title={exam.title}
        subtitle={[exam.class?.name, exam.subject?.name, [exam.term, exam.academicYear].filter(Boolean).join(" ")].filter(Boolean).join(" · ")}
        actions={
          <>
            {exam.status !== "draft" && (
              <Link href={`/dashboard/exams/${exam._id}/results`} className={btn.secondary}>
                <BarChart3 className="h-4 w-4" aria-hidden="true" /> Results
              </Link>
            )}
            {canEdit && (
              <Link href={`/dashboard/exams/${exam._id}/edit`} className={btn.primary}>
                <Pencil className="h-4 w-4" aria-hidden="true" /> Edit
              </Link>
            )}
          </>
        }
      />

      <div className="mb-5 flex flex-wrap items-center gap-2 text-sm">
        <span className={`rounded-full px-3 py-1 font-semibold ${STATUS_STYLE[exam.status] || STATUS_STYLE.draft}`}>{STATUS_LABEL[exam.status] || exam.status}</span>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-slate-600 ring-1 ring-slate-200">
          <Clock className="h-3.5 w-3.5" aria-hidden="true" /> {exam.durationMinutes} minutes
        </span>
        <span className="rounded-full bg-white px-3 py-1 text-slate-600 ring-1 ring-slate-200">
          {questions.length} question{questions.length === 1 ? "" : "s"} · {totalMarks} marks
        </span>
        {exam.status === "published" && exam.accessCode && (
          <button
            type="button"
            onClick={() => navigator.clipboard.writeText(exam.accessCode).then(() => toast.success("Access code copied"), () => toast.error("Couldn't copy"))}
            className="inline-flex items-center gap-2 rounded-full border border-dashed border-kc-navy/30 bg-kc-sky/50 px-3 py-1 text-kc-navy hover:bg-kc-sky"
          >
            Code <span className="font-mono font-bold tracking-[0.2em]">{exam.accessCode}</span> <Copy className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {exam.instructions && (
        <div className="mb-5 rounded-2xl border-l-4 border-kc-sun bg-white p-4 text-sm text-slate-700 shadow-sm">
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Instructions for students</p>
          {exam.instructions}
        </div>
      )}

      <ol className="space-y-4">
        {questions.map((q, index) => (
          <li key={q._id} className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm sm:p-5">
            <div className="mb-3 flex items-start gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-kc-sky text-sm font-bold text-kc-navy">{index + 1}</span>
              <p className="flex-1 pt-1 font-medium text-kc-ink">
                {q.text}
                <span className="ml-2 text-xs font-normal text-slate-400">
                  {q.marks} mark{q.marks === 1 ? "" : "s"}
                  {q.type === "theory" ? " · Theory" : ""}
                </span>
              </p>
            </div>
            {q.imageUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={q.imageUrl} alt={`Diagram for question ${index + 1}`} className="mb-3 ml-11 max-h-80 max-w-[calc(100%-2.75rem)] rounded-xl border border-slate-200" />
            )}
            {q.type === "theory" && (
              <div className="ml-11 space-y-2">
                <div className="h-20 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-400">Students type their answer here (marked by a teacher)</div>
                <div className="rounded-xl border border-violet-200 bg-violet-50/70 px-3 py-2 text-sm text-violet-950">
                  <p className="text-xs font-semibold uppercase tracking-wide text-violet-800">Marking guide · only staff see this</p>
                  <p className="mt-1 whitespace-pre-wrap">{q.markingGuide || "No marking guide"}</p>
                </div>
              </div>
            )}
            <ul className="ml-11 space-y-2">
              {q.options.map((option, oi) => (
                <li
                  key={option._id}
                  className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-sm ${
                    option.isCorrect ? "border-emerald-300 bg-emerald-50 font-medium text-emerald-800" : "border-slate-200 text-slate-700"
                  }`}
                >
                  <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${option.isCorrect ? "bg-emerald-600 text-white" : "bg-slate-100 text-slate-500"}`}>
                    {q.type === "true-false" ? (option.isCorrect ? <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> : "") : LETTERS[oi]}
                  </span>
                  <span className="flex-1">{option.text}</span>
                  {option.isCorrect && <span className="text-xs font-semibold text-emerald-700">Correct</span>}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </div>
  );
}
