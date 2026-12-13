"use client";

import { useEffect } from "react";
import { BookMarked, X } from "lucide-react";
import QuestionBankBrowser from "./QuestionBankBrowser";
import type { BankItem } from "./bankUi";

/** Pop-up in the exam builder: search the school's bank and add questions to the exam. */
export default function QuestionBankPicker({
  schoolId,
  subjectId,
  exclude,
  kind,
  onClose,
  onAdd,
}: {
  schoolId: string;
  subjectId?: string;
  exclude: string[];
  /** "objective": an objective-only exam, so theory questions aren't offered */
  kind?: "objective";
  onClose: () => void;
  onAdd: (items: BankItem[]) => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="qbp-title">
      <div className="absolute inset-0 bg-kc-ink/50 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <div className="kc-anim-drop relative flex h-[94vh] w-full max-w-4xl flex-col overflow-hidden rounded-t-2xl bg-slate-50 shadow-2xl sm:h-[90vh] sm:rounded-2xl">
        <div className="flex items-start gap-3 border-b border-slate-100 bg-gradient-to-br from-kc-sky/70 via-white to-kc-cream/60 px-5 py-4">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-kc-navy text-white">
            <BookMarked className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="qbp-title" className="font-display text-lg font-semibold text-kc-ink">
              Add from the question bank
            </h2>
            <p className="text-sm text-slate-500">Questions from every exam at your school. The exam gets its own copy, so you can change it freely.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 pt-4">
          <QuestionBankBrowser schoolId={schoolId} mode="pick" initial={{ subjectId: subjectId || "" }} exclude={exclude} onPick={onAdd} fixedKind={kind} />
        </div>
      </div>
    </div>
  );
}
