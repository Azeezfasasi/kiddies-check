"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { LoadingBlock, PageHeader } from "@/components/dashboard-ui";
import toast from "react-hot-toast";
import ExamForm, { bankSnapshotOf, type ExamFormValues } from "../../components/ExamForm";

export default function EditExamPage() {
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  const [initialValues, setInitialValues] = useState<ExamFormValues | null>(null);
  const [status, setStatus] = useState("");
  const [attemptCount, setAttemptCount] = useState(0);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!localStorage.getItem("token")) {
      router.push("/login");
      return;
    }

    const loadExam = async () => {
      try {
        const res = await fetch(`/api/exams/${id}`);
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.message || "Failed to load exam");

        const { exam, questions } = data;
        setStatus(exam.status);
        setAttemptCount(data.attemptCount || 0);
        setInitialValues({
          classId: exam.class?._id || "",
          subjectId: exam.subject?._id || "",
          title: exam.title || "",
          term: exam.term || "",
          academicYear: exam.academicYear || "",
          durationMinutes: exam.durationMinutes ?? 30,
          instructions: exam.instructions || "",
          shuffleQuestions: exam.shuffleQuestions ?? true,
          shuffleOptions: exam.shuffleOptions ?? true,
          format: exam.format === "mixed" ? "mixed" : "objective",
          questions: questions.map((q) => ({
            _id: q._id,
            text: q.text,
            imageUrl: q.imageUrl || null,
            imagePublicId: q.imagePublicId || null,
            type: q.type,
            marks: q.marks,
            options: q.options.map((o) => ({ _id: o._id, text: o.text, isCorrect: o.isCorrect })),
            markingGuide: q.markingGuide || "",
            difficulty: q.difficulty || null,
            topics: q.topics || [],
            bankItemId: q.bankItem || null,
            bankSnapshot: q.bankItem ? bankSnapshotOf(q) : undefined,
            bankCanEdit: q.bankCanEdit,
            updateBank: q.bankCanEdit === true,
          })),
        });
      } catch (err) {
        setError(err.message);
      }
    };

    loadExam();
  }, [id, router]);

  const handleUpdate = async (payload, userId) => {
    const response = await fetch(`/api/exams/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...(userId ? { "x-user-id": userId } : {}) },
      body: JSON.stringify(payload),
    });
    const data = await response.json();
    if (!response.ok || !data.success) throw new Error(data.message || "Failed to update exam");
    toast.success(
      data.regradedCount > 0
        ? `Exam updated. ${data.regradedCount} submitted attempt${data.regradedCount === 1 ? " was" : "s were"} re-graded.`
        : "Exam updated"
    );
    router.push("/dashboard/exams");
  };

  const renderBody = () => {
    if (error) return <p className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>;
    if (!initialValues) return <LoadingBlock label="Loading exam…" />;
    const lockStructure = attemptCount > 0;
    return (
      <>
        {lockStructure ? (
          <div className="mb-5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
            <p className="font-medium">
              {attemptCount} student{attemptCount === 1 ? " has" : "s have"} already attempted this exam, so you can only make corrections.
            </p>
            <p className="mt-1">
              You can fix question and option wording, diagrams, marks and the correct answer. Questions and options
              can&apos;t be added, removed or reordered, and the class and subject are fixed. If you change a correct
              answer or marks, submitted attempts and their report-card scores are re-graded when you save. For bigger
              changes, close this exam and{" "}
              <Link href="/dashboard/exams/create" className="font-medium underline">create a new one</Link>.
            </p>
          </div>
        ) : (
          status !== "draft" && (
            <div className="mb-5 rounded-2xl border border-kc-navy/15 bg-kc-sky/60 p-4 text-sm text-kc-navy">
              This exam is <strong>{status}</strong> but no student has started it yet, so you can still edit everything.
            </div>
          )
        )}
        <ExamForm initialValues={initialValues} submitLabel="Save changes" lockStructure={lockStructure} onSubmit={handleUpdate} />
      </>
    );
  };

  return (
    <div className="mx-auto max-w-4xl">
      <Link href="/dashboard/exams" className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-kc-navy">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> All exams
      </Link>
      <PageHeader eyebrow="CBT exams" title="Edit exam" subtitle="Drafts are hidden from students until published. Changes to a live exam apply straight away." />
      {renderBody()}
    </div>
  );
}
