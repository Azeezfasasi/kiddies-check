"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { BookMarked, Plus } from "lucide-react";
import { EmptyState, PageHeader, btn } from "@/components/dashboard-ui";
import { useSchoolFeatures } from "@/context/SchoolFeaturesContext";
import QuestionBankBrowser from "../components/QuestionBankBrowser";
import BankQuestionEditor from "../components/BankQuestionEditor";
import type { BankItem } from "../components/bankUi";

export default function QuestionBankPage() {
  const [schoolId, setSchoolId] = useState<string | null | undefined>(undefined);
  const [editing, setEditing] = useState<BankItem | "new" | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [topics, setTopics] = useState<string[]>([]);
  const { canChange } = useSchoolFeatures();
  const canWrite = canChange("cbt");

  useEffect(() => {
    setSchoolId(localStorage.getItem("activeSchoolId") || localStorage.getItem("schoolId"));
  }, []);
  useEffect(() => {
    if (!schoolId) return;
    fetch(`/api/question-bank?schoolId=${schoolId}&limit=1`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setTopics((d?.facets?.topics || []).map((t: { name: string }) => t.name)))
      .catch(() => {});
  }, [schoolId, refreshKey]);

  if (schoolId === null) {
    return <EmptyState icon={BookMarked} title="Choose a school first" text="Pick a school from the school switcher to see its question bank." />;
  }

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        eyebrow="CBT exams"
        title="Question bank"
        subtitle="Every question from your school's exams, ready to reuse. Search by subject, topic, difficulty or date."
        actions={
          <>
            <Link href="/dashboard/exams/create" className={btn.secondary}>
              New exam
            </Link>
            {canWrite && (
              <button type="button" onClick={() => setEditing("new")} className={btn.primary}>
                <Plus className="h-4 w-4" aria-hidden="true" /> New question
              </button>
            )}
          </>
        }
      />
      <div className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm sm:p-5">
        {schoolId && <QuestionBankBrowser schoolId={schoolId} mode="manage" onEdit={(i) => setEditing(i)} refreshKey={refreshKey} />}
      </div>
      <p className="mt-3 text-xs text-slate-500">
        Questions are added automatically when an exam is saved, and identical questions are only kept once. The teacher who wrote a question and school leaders can edit or archive it.
      </p>

      {editing && schoolId && (
        <BankQuestionEditor
          schoolId={schoolId}
          item={editing === "new" ? null : editing}
          topicSuggestions={topics}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            setRefreshKey((k) => k + 1);
          }}
        />
      )}
    </div>
  );
}
