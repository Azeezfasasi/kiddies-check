"use client";

import { useState } from "react";
import { CalendarCheck, CalendarPlus, Loader2, MapPin, Video, X } from "lucide-react";
import toast from "react-hot-toast";
import { btn, ConfirmDialog, inputClass } from "@/components/dashboard-ui";
import { api } from "@/components/payroll/PayrollUi";
import { clock12, type BookingFormat, type MeetingFormat } from "@/utils/meetings";
import { downloadIcs, icsFileName, parentEvent } from "@/utils/meetingCalendar";
import { NotesBlock, OutcomeBadge } from "./RecordMeeting";
import type { ChildView, SlotState } from "./types";

const SLOT_STYLE: Record<SlotState, string> = {
  free: "border-kc-navy/30 bg-white text-kc-navy hover:bg-kc-sky",
  yours: "border-emerald-600 bg-emerald-600 text-white",
  taken: "border-slate-200 bg-slate-100 text-slate-400 line-through",
  blocked: "border-slate-200 bg-slate-50 text-slate-300",
  busy: "border-amber-200 bg-amber-50 text-amber-700",
};
const SLOT_HINT: Record<SlotState, string> = {
  free: "Free",
  yours: "Booked",
  taken: "Taken",
  blocked: "Teacher not free",
  busy: "Another meeting then",
};

type Teacher = ChildView["teachers"][number];
type Pick = { teacher: Teacher; time: string; end: string; move: boolean };

/**
 * One child's teachers for a meeting day, with their times. Choose a free time to book, or, with
 * a booking, another time to move it. Used by parents, and by the school booking for a parent.
 */
export default function ChildBooking({ dayId, dayTitle = "", date = "", child, format, canBook, forParent, past = false, onChanged }: { dayId: string; dayTitle?: string; date?: string; child: ChildView; format: MeetingFormat; canBook: boolean; forParent: boolean; past?: boolean; onChanged: () => void }) {
  const [pick, setPick] = useState<Pick | null>(null);
  const [choice, setChoice] = useState<BookingFormat>("in-person");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [cancel, setCancel] = useState<Teacher | null>(null);

  const choose = (teacher: Teacher, time: string, end: string) => {
    setPick({ teacher, time, end, move: !!teacher.booking });
    setChoice(teacher.booking?.format || (format === "online" ? "online" : "in-person"));
    setNote(teacher.booking?.note || "");
  };

  const confirm = async () => {
    if (!pick) return;
    setBusy(true);
    try {
      if (pick.move && pick.teacher.booking) {
        await api(`/api/meetings/bookings/${pick.teacher.booking.id}`, "PATCH", { time: pick.time, format: choice, note });
        toast.success(`Moved to ${clock12(pick.time)}`);
      } else {
        await api(`/api/meetings/${dayId}/bookings`, "POST", { studentId: child.id, teacherId: pick.teacher.id, time: pick.time, format: choice, note });
        toast.success(`Booked ${clock12(pick.time)} with ${pick.teacher.name}`);
      }
      setPick(null);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
      onChanged();
    }
  };

  const doCancel = async () => {
    if (!cancel?.booking) return;
    setBusy(true);
    try {
      await api(`/api/meetings/bookings/${cancel.booking.id}`, "DELETE");
      toast.success("Booking cancelled");
      setCancel(null);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
      onChanged();
    }
  };

  if (!child.teachers.length)
    return <p className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600">No teachers of {child.name.split(" ")[0]}&apos;s class are taking part in this meeting day.</p>;

  return (
    <div className="space-y-3">
      {child.teachers.map((t) => {
        const free = t.slots.filter((s) => s.state === "free").length;
        return (
          <div key={t.id} className="rounded-2xl border border-slate-200 bg-white p-4" data-teacher={t.name}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h4 className="font-semibold text-kc-ink">{t.name}</h4>
                <p className="text-xs text-slate-500">{t.roles.join(", ")}</p>
              </div>
              {t.booking ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-1 text-sm font-semibold text-emerald-800">
                    <CalendarCheck className="h-4 w-4" aria-hidden="true" />
                    {clock12(t.booking.time)} to {clock12(t.booking.end)}
                  </span>
                  <OutcomeBadge outcome={t.booking.outcome} />
                  {forParent && !past && (
                    <button
                      type="button"
                      className={btn.ghost}
                      onClick={() => downloadIcs([parentEvent({ id: t.booking!.id, startsAt: t.booking!.startsAt, endsAt: t.booking!.endsAt, dayTitle, teacher: t.name, child: child.name, where: t.booking!.where, note: t.booking!.note, url: window.location.href })], icsFileName(`Meeting ${t.name}`, date))}
                    >
                      <CalendarPlus className="h-4 w-4" aria-hidden="true" />
                      Add to calendar
                    </button>
                  )}
                  {canBook && !t.booking.outcome && !t.booking.teacherNotes && (
                    <button type="button" className={btn.danger} onClick={() => setCancel(t)}>
                      Cancel booking
                    </button>
                  )}
                </div>
              ) : t.away ? (
                <span className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-600">Not taking part</span>
              ) : (
                <span className="text-xs text-slate-500">{free ? `${free} time${free === 1 ? "" : "s"} free` : "Fully booked"}</span>
              )}
            </div>
            {t.booking && (
              <p className="mt-2 flex items-start gap-1.5 text-sm text-slate-600">
                {t.booking.format === "online" ? <Video className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> : <MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {t.booking.where}
                  {t.booking.note && <span className="block text-slate-500">{forParent ? "Your note" : "Parent's note"}: {t.booking.note}</span>}
                </span>
              </p>
            )}
            {t.booking && <NotesBlock teacher={t.name} notes={t.booking.teacherNotes} notesAt={t.booking.notesAt} notesEditedAt={t.booking.notesEditedAt} />}
            {!t.away && canBook && !t.booking?.outcome && !t.booking?.teacherNotes && (
              <>
                {t.booking && <p className="mt-3 text-xs text-slate-500">To move the meeting, choose another time.</p>}
                <ul className="mt-3 flex flex-wrap gap-1.5" aria-label={`Times with ${t.name}`}>
                  {t.slots.map((s) => {
                    const can = s.state === "free";
                    return (
                      <li key={s.time}>
                        <button
                          type="button"
                          disabled={!can}
                          onClick={() => choose(t, s.time, s.end)}
                          title={SLOT_HINT[s.state]}
                          aria-label={`${clock12(s.time)}, ${SLOT_HINT[s.state]}`}
                          className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold tabular-nums transition disabled:cursor-not-allowed ${SLOT_STYLE[s.state]}`}
                        >
                          {clock12(s.time)}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </div>
        );
      })}

      {pick && (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="mt-pick-title">
          <div className="absolute inset-0 bg-kc-ink/50" onClick={() => !busy && setPick(null)} aria-hidden="true" />
          <div className="relative w-full max-w-md space-y-4 rounded-t-2xl bg-white p-5 shadow-2xl sm:rounded-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 id="mt-pick-title" className="font-display text-lg font-semibold text-kc-ink">{pick.move ? "Move the meeting" : "Book this time"}</h3>
                <p className="text-sm text-slate-600">
                  {pick.teacher.name} about {child.name.split(" ")[0]}, {clock12(pick.time)} to {clock12(pick.end)}
                </p>
              </div>
              <button type="button" className={btn.icon} onClick={() => setPick(null)} aria-label="Close"><X className="h-5 w-5" aria-hidden="true" /></button>
            </div>
            {format === "both" && (
              <fieldset>
                <legend className="mb-1 text-sm font-medium text-kc-ink">How will you meet?</legend>
                <div className="flex gap-2">
                  {(["in-person", "online"] as const).map((k) => (
                    <label key={k} className={`cursor-pointer rounded-full border px-4 py-2 text-sm font-medium ${choice === k ? "border-kc-navy bg-kc-navy text-white" : "border-slate-200 text-slate-700"}`}>
                      <input type="radio" className="sr-only" name="choice" checked={choice === k} onChange={() => setChoice(k)} />
                      {k === "online" ? "Online" : "In person"}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <label className="block">
              <span className="mb-1 block text-sm font-medium text-kc-ink">Anything you&apos;d like to talk about? (optional)</span>
              <textarea className={inputClass} rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="The teacher sees this" />
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" className={btn.secondary} onClick={() => setPick(null)} disabled={busy}>Back</button>
              <button type="button" className={btn.primary} onClick={confirm} disabled={busy}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                {pick.move ? "Move meeting" : "Book meeting"}
              </button>
            </div>
          </div>
        </div>
      )}

      {cancel?.booking && (
        <ConfirmDialog
          title="Cancel this meeting?"
          message={`${cancel.name} at ${clock12(cancel.booking.time)} about ${child.name.split(" ")[0]}.${forParent ? "" : " The parent will be told."}`}
          confirmLabel="Cancel meeting"
          busy={busy}
          onConfirm={doCancel}
          onCancel={() => setCancel(null)}
        />
      )}
    </div>
  );
}
