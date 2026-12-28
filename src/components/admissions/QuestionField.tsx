"use client";

import { Paperclip, X } from "lucide-react";
import { inputClass } from "@/components/dashboard-ui";
import type { ClassOption, FileKey, Question } from "@/utils/admissions";
import { ACCEPT } from "./documentUpload";

export type AnswerValue = string | string[] | boolean | undefined;

const kb = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** One question on the application form. */
export function QuestionField({
  q,
  value,
  onChange,
  classes,
  file,
  onFile,
}: {
  q: Question;
  value: AnswerValue;
  onChange: (v: AnswerValue) => void;
  classes: ClassOption[];
  file?: File | null;
  onFile?: (f: File | null) => void;
}) {
  const id = `q-${q.id}`;
  const helpId = q.help ? `${id}-help` : undefined;
  const label = (
    <span className="mb-1.5 block text-sm font-medium text-kc-ink">
      {q.label}
      {q.required ? <span className="text-red-600"> *</span> : <span className="font-normal text-slate-400"> (optional)</span>}
    </span>
  );
  const help = q.help ? (
    <span id={helpId} className="mt-1 block text-xs text-slate-500">
      {q.help}
    </span>
  ) : null;
  const common = { id, "aria-describedby": helpId, required: q.required };

  if (q.type === "choice" || q.type === "checkboxes" || q.type === "yesno") {
    const options = q.type === "yesno" ? ["Yes", "No"] : q.options || [];
    const multi = q.type === "checkboxes";
    const picked = (o: string) =>
      multi ? Array.isArray(value) && value.includes(o) : q.type === "yesno" ? (o === "Yes" ? value === true : value === false) : value === o;
    const pick = (o: string, on: boolean) => {
      if (multi) {
        const list = Array.isArray(value) ? value : [];
        onChange(on ? [...list, o] : list.filter((x) => x !== o));
      } else onChange(q.type === "yesno" ? o === "Yes" : o);
    };
    // A long list reads better as a dropdown
    if (q.type === "choice" && options.length > 6) {
      return (
        <label className="block" htmlFor={id}>
          {label}
          <select {...common} className={inputClass} value={typeof value === "string" ? value : ""} onChange={(e) => onChange(e.target.value || undefined)}>
            <option value="">Choose…</option>
            {options.map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
          {help}
        </label>
      );
    }
    return (
      <fieldset aria-describedby={helpId}>
        <legend className="mb-1.5 block text-sm font-medium text-kc-ink">
          {q.label}
          {q.required ? <span className="text-red-600"> *</span> : <span className="font-normal text-slate-400"> (optional)</span>}
        </legend>
        <div className="flex flex-wrap gap-2">
          {options.map((o) => (
            <label key={o} className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3.5 py-2 text-sm transition ${picked(o) ? "border-kc-navy bg-kc-sky/60 text-kc-navy" : "border-slate-200 bg-white text-slate-700 hover:border-kc-navy/40"}`}>
              <input
                type={multi ? "checkbox" : "radio"}
                name={id}
                className="accent-kc-navy"
                checked={picked(o)}
                required={!multi && q.required}
                onChange={(e) => pick(o, e.target.checked)}
              />
              {o}
            </label>
          ))}
        </div>
        {help}
      </fieldset>
    );
  }

  if (q.type === "file") {
    const kind = q.builtIn as FileKey;
    return (
      <div>
        {label}
        {file ? (
          <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm">
            <Paperclip className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate text-kc-ink">{file.name}</span>
            <span className="shrink-0 text-xs text-slate-500">{kb(file.size)}</span>
            <button type="button" onClick={() => onFile?.(null)} className="rounded-lg p-1 text-slate-500 hover:bg-slate-200" aria-label={`Remove ${q.label}`}>
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        ) : (
          <input
            id={id}
            type="file"
            accept={ACCEPT[kind]}
            aria-describedby={helpId}
            onChange={(e) => onFile?.(e.target.files?.[0] || null)}
            className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-full file:border-0 file:bg-kc-sky file:px-4 file:py-2 file:text-sm file:font-semibold file:text-kc-navy hover:file:bg-kc-sky/70"
          />
        )}
        {help}
      </div>
    );
  }

  const str = typeof value === "string" ? value : "";
  return (
    <label className="block" htmlFor={id}>
      {label}
      {q.type === "long" ? (
        <textarea {...common} rows={3} maxLength={2000} className={inputClass} value={str} onChange={(e) => onChange(e.target.value)} />
      ) : q.type === "class" ? (
        <select {...common} className={inputClass} value={str} onChange={(e) => onChange(e.target.value || undefined)}>
          <option value="">Choose a class…</option>
          {classes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      ) : (
        <input
          {...common}
          type={q.type === "date" ? "date" : q.type === "email" ? "email" : q.type === "phone" ? "tel" : "text"}
          autoComplete={q.builtIn === "parentEmail" ? "email" : q.builtIn === "parentPhone" ? "tel" : q.builtIn === "parentName" ? "name" : q.builtIn === "homeAddress" ? "street-address" : "off"}
          maxLength={q.type === "email" ? 200 : q.type === "phone" ? 30 : 200}
          max={q.builtIn === "dateOfBirth" ? new Date().toISOString().slice(0, 10) : undefined}
          className={inputClass}
          value={str}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
      {help}
    </label>
  );
}
