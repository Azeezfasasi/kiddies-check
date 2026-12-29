"use client";

import { inputClass } from "@/components/dashboard-ui";
import { INTERVIEW_MINUTES, STATUS_LABELS, type AdmissionStatus, type StepAction, STEP_LIMITS } from "@/utils/admissions";

export type StepDraft = { tell: boolean; note: string; date: string; time: string; minutes: number; place: string; replyBy: string };

export const emptyDraft = (interview?: { date: string; time: string; minutes: number; place: string; note: string } | null): StepDraft => ({
  tell: true,
  note: "",
  date: interview?.date || "",
  time: interview?.time || "",
  minutes: interview?.minutes || 30,
  place: interview?.place || "",
  replyBy: "",
});

/** What each step says before it's taken. */
const INTRO: Record<StepAction, string> = {
  interview: "The family gets the date, time and place by email, with a calendar file.",
  interviewed: "Record that the interview took place. Your note is private: the family never sees it.",
  waiting: "The family is told their child is on the waiting list.",
  admit: "The family is told the school is offering their child a place.",
  "not-admitted": "The family is told the school can't offer a place this time.",
  withdrawn: "Use this when the family no longer wants a place, or stopped replying.",
  reopen: "Undo the decision, and move the application back.",
};

const NOTE_LABEL: Partial<Record<StepAction, { label: string; placeholder: string }>> = {
  interview: { label: "Message to the family (optional)", placeholder: "For example: please bring the child's last report card" },
  interviewed: { label: "Private note (optional)", placeholder: "How the interview went" },
  waiting: { label: "Message to the family (optional)", placeholder: "For example: we'll know about places by 15 January" },
  admit: { label: "Message to the family (optional)", placeholder: "For example: what to bring, fees, and the first day" },
  "not-admitted": { label: "Message to the family (optional)", placeholder: "For example: our Primary 3 class is full this session" },
  withdrawn: { label: "Message to the family (optional)", placeholder: "" },
};

export function StepForm({ action, status, reopenTo, timezone, today, draft, onChange }: { action: StepAction; status: AdmissionStatus; reopenTo: AdmissionStatus; timezone: string; today: string; draft: StepDraft; onChange: (d: StepDraft) => void }) {
  const set = (patch: Partial<StepDraft>) => onChange({ ...draft, ...patch });
  const note = NOTE_LABEL[action];
  const moving = action === "interview" && status === "interview";
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600">{action === "reopen" ? `Undo the decision, and move the application back to ${STATUS_LABELS[reopenTo]}.` : moving ? "Change the interview. The family gets the new details by email." : INTRO[action]}</p>
      {action === "interview" && (
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block">
            <span className="mb-1 block text-sm font-medium text-kc-ink">Date</span>
            <input type="date" className={inputClass} min={today} value={draft.date} onChange={(e) => set({ date: e.target.value })} required />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-medium text-kc-ink">Time</span>
            <input type="time" className={inputClass} value={draft.time} onChange={(e) => set({ time: e.target.value })} required />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-medium text-kc-ink">How long</span>
            <select className={inputClass} value={draft.minutes} onChange={(e) => set({ minutes: Number(e.target.value) })}>
              {INTERVIEW_MINUTES.map((m) => (
                <option key={m} value={m}>
                  {m < 60 ? `${m} minutes` : m === 60 ? "1 hour" : `${m / 60} hours`}
                </option>
              ))}
            </select>
          </label>
          <p className="-mt-1 text-xs text-slate-500 sm:col-span-3">School time ({timezone.replace(/_/g, " ")})</p>
          <label className="block sm:col-span-3">
            <span className="mb-1 block text-sm font-medium text-kc-ink">Where (optional)</span>
            <input className={inputClass} maxLength={STEP_LIMITS.place} value={draft.place} onChange={(e) => set({ place: e.target.value })} placeholder="For example: the head teacher's office, or a video call link" />
          </label>
        </div>
      )}
      {action === "admit" && (
        <label className="block">
          <span className="mb-1 block text-sm font-medium text-kc-ink">Reply by (optional)</span>
          <input type="date" className={`${inputClass} sm:max-w-xs`} min={today} value={draft.replyBy} onChange={(e) => set({ replyBy: e.target.value })} />
        </label>
      )}
      {note && (
        <label className="block">
          <span className="mb-1 block text-sm font-medium text-kc-ink">{note.label}</span>
          <textarea className={inputClass} rows={3} maxLength={STEP_LIMITS.note} value={draft.note} onChange={(e) => set({ note: e.target.value })} placeholder={note.placeholder} />
        </label>
      )}
      {action !== "reopen" && (
        <label className="flex items-start gap-2 text-sm text-slate-700">
          <input type="checkbox" className="mt-0.5 accent-kc-navy" checked={draft.tell} onChange={(e) => set({ tell: e.target.checked })} />
          <span>
            Email the family about this
            <span className="block text-xs text-slate-500">Their application&apos;s page shows the new step either way.</span>
          </span>
        </label>
      )}
    </div>
  );
}
