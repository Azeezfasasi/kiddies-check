"use client";

import { useState } from "react";
import { X } from "lucide-react";

export type Difficulty = "easy" | "medium" | "hard";
export const DIFFICULTY: Record<Difficulty, { label: string; className: string }> = {
  easy: { label: "Easy", className: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  medium: { label: "Medium", className: "bg-amber-50 text-amber-800 ring-amber-200" },
  hard: { label: "Hard", className: "bg-rose-50 text-rose-700 ring-rose-200" },
};

export type BankItem = {
  _id: string;
  text: string;
  imageUrl: string | null;
  imagePublicId: string | null;
  type: "single-choice" | "true-false" | "theory";
  options: { text: string; isCorrect: boolean }[];
  markingGuide?: string;
  marks: number;
  difficulty: Difficulty | null;
  topics: string[];
  subject: { _id: string; name: string } | null;
  class: { _id: string; name: string } | null;
  term: string;
  academicYear: string;
  createdAt: string;
  createdBy: { _id: string; name: string } | null;
  usedInCount: number;
  archived: boolean;
  stats: { answered: number; correct: number; rate: number | null };
  canEdit: boolean;
};

export function DifficultyPill({ value }: { value: Difficulty | null | undefined }) {
  if (!value) return null;
  return <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${DIFFICULTY[value].className}`}>{DIFFICULTY[value].label}</span>;
}

/** Type a topic and press Enter or comma; up to 8. */
export function TopicsInput({ value, onChange, id, suggestions = [] }: { value: string[]; onChange: (v: string[]) => void; id?: string; suggestions?: string[] }) {
  const [draft, setDraft] = useState("");
  const add = (raw: string) => {
    const t = raw.trim().replace(/\s+/g, " ").slice(0, 40);
    if (!t || value.some((v) => v.toLowerCase() === t.toLowerCase()) || value.length >= 8) return setDraft("");
    onChange([...value, t]);
    setDraft("");
  };
  const listId = id ? `${id}-suggestions` : undefined;
  return (
    <div className="flex min-h-[2.5rem] flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2 py-1.5 focus-within:border-kc-navy focus-within:ring-2 focus-within:ring-kc-navy/15">
      {value.map((t) => (
        <span key={t} className="inline-flex items-center gap-1 rounded-full bg-kc-sky px-2.5 py-0.5 text-xs font-medium text-kc-navy">
          {t}
          <button type="button" onClick={() => onChange(value.filter((v) => v !== t))} aria-label={`Remove topic ${t}`} className="rounded-full hover:bg-white/60">
            <X className="h-3 w-3" aria-hidden="true" />
          </button>
        </span>
      ))}
      <input
        id={id}
        list={listId}
        value={draft}
        onChange={(e) => (e.target.value.endsWith(",") ? add(e.target.value.slice(0, -1)) : setDraft(e.target.value))}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            add(draft);
          } else if (e.key === "Backspace" && !draft && value.length) onChange(value.slice(0, -1));
        }}
        onBlur={() => draft && add(draft)}
        placeholder={value.length ? "" : "e.g. Fractions (press Enter)"}
        className="min-w-[8rem] flex-1 border-0 bg-transparent px-1 py-0.5 text-sm text-kc-ink placeholder-slate-400 focus:outline-none focus:ring-0"
      />
      {listId && (
        <datalist id={listId}>
          {suggestions.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      )}
    </div>
  );
}

export const fmtDay = (d: string) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
