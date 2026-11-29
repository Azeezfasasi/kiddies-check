"use client";

import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/dashboard-ui";
import ExamForm from "../components/ExamForm";

export default function CreateExamPage() {
  const router = useRouter();

  const handleCreate = async (payload, userId) => {
    const response = await fetch("/api/exams", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(userId ? { "x-user-id": userId } : {}) },
      body: JSON.stringify(payload),
    });
    const data = await response.json();
    if (!response.ok || !data.success) throw new Error(data.message || "Failed to create exam");
    toast.success("Exam saved as draft");
    router.push("/dashboard/exams");
  };

  return (
    <div className="mx-auto max-w-4xl">
      <Link href="/dashboard/exams" className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-kc-navy">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> All exams
      </Link>
      <PageHeader eyebrow="CBT exams" title="Create an exam" subtitle="Build an objective test. It stays a draft, invisible to students, until you publish it." />
      <ExamForm submitLabel="Save as draft" onSubmit={handleCreate} />
    </div>
  );
}
