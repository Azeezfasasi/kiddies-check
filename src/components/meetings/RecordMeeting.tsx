"use client";

import { useState } from "react";
import { ClipboardCheck, Loader2 } from "lucide-react";
import toast from "react-hot-toast";
import { btn, inputClass } from "@/components/dashboard-ui";
import { api, Modal } from "@/components/payroll/PayrollUi";
import { clock12, type MeetingOutcome, NOTES_MAX, OUTCOME_LABELS, OUTCOMES } from "@/utils/meetings";
import type { BookingRow } from "./types";

/**
 * After a meeting: whether the family came and, for the teacher who held it, notes. The notes
 * are seen by the parent, school leaders and learning specialists.
 */
export default function RecordMeeting({ booking, withNotes, onClose, onSaved }: { booking: BookingRow; withNotes: boolean; onClose: () => void; onSaved: () => void }) {
  const [outcome, setOutcome] = useState<MeetingOutcome | "">(booking.outcome || (withNotes ? "attended" : ""));
  const [notes, setNotes] = useState(booking.teacherNotes || "");
  const [busy, setBusy] = useState(false);
  const firstNotes = withNotes && !booking.teacherNotes && notes.trim().length > 0;

  const save = async () => {
    setBusy(true);
    try {
      await api(`/api/meetings/bookings/${booking.id}/record`, "PUT", withNotes ? { outcome, notes } : { outcome });
      toast.success(firstNotes ? "Saved: the parent is being told about your notes" : "Saved");
      onSaved();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Record the meeting"
      subtitle={`${booking.student} · ${clock12(booking.time)}${booking.parent ? ` · with ${booking.parent}` : ""}`}
      icon={ClipboardCheck}
      onClose={() => !busy && onClose()}
      footer={
        <>
          <button type="button" className={btn.secondary} onClick={onClose} disabled={busy}>Back</button>
          <button type="button" className={btn.primary} onClick={save} disabled={busy || !outcome}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            Save
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-kc-ink">Did the family come?</legend>
          <div className="flex flex-wrap gap-2">
            {OUTCOMES.map((k) => (
              <label key={k} className={`cursor-pointer rounded-full border px-4 py-2 text-sm font-medium ${outcome === k ? "border-kc-navy bg-kc-navy text-white" : "border-slate-200 text-slate-700 hover:bg-slate-50"}`}>
                <input type="radio" className="sr-only" name="outcome" checked={outcome === k} onChange={() => setOutcome(k)} />
                {OUTCOME_LABELS[k]}
              </label>
            ))}
          </div>
        </fieldset>
        {withNotes ? (
          <label className="block">
            <span className="mb-1 block text-sm font-medium text-kc-ink">Notes from the meeting (optional)</span>
            <textarea
              className={inputClass}
              rows={6}
              maxLength={NOTES_MAX}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="What you talked about, and anything agreed: next steps, help at home, a follow-up meeting"
            />
            <span className="mt-1 flex justify-between gap-3 text-xs text-slate-500">
              <span>The parent, school leaders and learning specialists will see these notes.{!booking.teacherNotes && " The parent is told when you first save them."}</span>
              <span className="shrink-0 tabular-nums">{notes.length}/{NOTES_MAX}</span>
            </span>
          </label>
        ) : (
          booking.teacherNotes && (
            <div className="rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-700">
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{booking.teacher}&apos;s notes</p>
              <p className="whitespace-pre-line [overflow-wrap:anywhere]">{booking.teacherNotes}</p>
            </div>
          )
        )}
      </div>
    </Modal>
  );
}

export function OutcomeBadge({ outcome }: { outcome: MeetingOutcome | "" }) {
  if (!outcome) return null;
  return (
    <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${outcome === "attended" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-900"}`}>
      {OUTCOME_LABELS[outcome]}
    </span>
  );
}

const noteDate = (at: string) => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** The teacher's notes, as the parent and school leaders see them. */
export function NotesBlock({ teacher, notes, notesAt, notesEditedAt, heading }: { teacher: string; notes: string; notesAt: string | null; notesEditedAt: string | null; heading?: string }) {
  if (!notes) return null;
  return (
    <div className="mt-3 rounded-xl border border-kc-navy/10 bg-kc-sky/40 px-3 py-2.5 text-sm text-kc-ink">
      <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-kc-navy">
        {heading || `Notes from ${teacher}`}
        {notesAt && <span className="ml-2 font-normal normal-case tracking-normal text-slate-500">{noteDate(notesAt)}{notesEditedAt ? `, changed ${noteDate(notesEditedAt)}` : ""}</span>}
      </p>
      <p className="whitespace-pre-line [overflow-wrap:anywhere]">{notes}</p>
    </div>
  );
}
