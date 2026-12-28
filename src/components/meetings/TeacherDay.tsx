"use client";

import { useState } from "react";
import { CalendarCheck, CalendarPlus, ClipboardCheck, Clock, FileDown, Loader2, Users } from "lucide-react";
import toast from "react-hot-toast";
import { btn, StatTile } from "@/components/dashboard-ui";
import { type Block, clock12, FORMAT_LABELS } from "@/utils/meetings";
import { downloadIcs, icsFileName, teacherEvent } from "@/utils/meetingCalendar";
import { downloadSchedulePdf, scheduleFileName } from "@/utils/meetingSchedule";
import AvailabilityEditor from "./AvailabilityEditor";
import RecordMeeting, { NotesBlock, OutcomeBadge } from "./RecordMeeting";
import type { BookingRow, DayInfo } from "./types";

export type TeacherData = {
  day: DayInfo;
  schoolName: string;
  canWrite: boolean;
  me: { id: string; name: string; roles: string[]; blocked: Block[]; onlineLink: string; away: boolean };
  slots: { time: string; end: string; blocked: boolean; booking: BookingRow | null }[];
};

/** A teacher's list for one meeting day, in time order, and their own times. */
export default function TeacherDay({ data, onChanged }: { data: TeacherData; onChanged: () => void }) {
  const booked = data.slots.filter((s) => s.booking);
  const free = data.slots.filter((s) => !s.blocked && !s.booking).length;
  const editable = data.canWrite && data.day.status === "published" && !data.day.over;
  const [printing, setPrinting] = useState(false);
  const [recording, setRecording] = useState<BookingRow | null>(null);
  const d = data.day;
  const recorded = (b: BookingRow) => !!b.outcome || !!b.teacherNotes;
  const toRecord = booked.filter((s) => s.booking!.canRecord && !recorded(s.booking!)).length;
  const started = booked.some((s) => s.booking!.canRecord || recorded(s.booking!));
  const print = async () => {
    setPrinting(true);
    try {
      await downloadSchedulePdf(
        {
          school: data.schoolName,
          title: d.title,
          dateLabel: d.dateLabel,
          hours: `${clock12(d.startTime)} to ${clock12(d.endTime)}`,
          where: `${FORMAT_LABELS[d.format]}${d.format !== "online" && d.location ? ` · ${d.location}` : ""}`,
          printedAt: new Date(),
          showFree: true,
          teachers: [
            {
              name: data.me.name || "Your meetings",
              roles: data.me.roles,
              away: data.me.away,
              rows: data.slots.map((s) => ({ time: s.time, end: s.end, status: s.booking ? "booked" : s.blocked ? "blocked" : "free", pupil: s.booking?.student, className: s.booking?.className, parent: s.booking?.parent, online: s.booking?.format === "online", note: s.booking?.note })),
            },
          ],
        },
        scheduleFileName(d.title, d.date, data.me.name || "my list")
      );
    } catch {
      toast.error("Couldn't make the PDF");
    } finally {
      setPrinting(false);
    }
  };
  const addToCalendar = () =>
    downloadIcs(
      booked.map((s) => teacherEvent({ id: s.booking!.id, startsAt: s.booking!.startsAt, endsAt: s.booking!.endsAt, dayTitle: d.title, child: s.booking!.student, className: s.booking!.className, parent: s.booking!.parent, where: s.booking!.where, note: s.booking!.note, online: s.booking!.format === "online", url: window.location.href })),
      icsFileName(d.title, d.date)
    );
  return (
    <div className="space-y-6">
      {d.status !== "cancelled" && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btn.secondary} onClick={print} disabled={printing}>
            {printing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <FileDown className="h-4 w-4" aria-hidden="true" />}
            Print my list
          </button>
          {booked.length > 0 && !d.over && (
            <button type="button" className={btn.secondary} onClick={addToCalendar}>
              <CalendarPlus className="h-4 w-4" aria-hidden="true" />
              Add to my calendar
            </button>
          )}
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <StatTile icon={CalendarCheck} label="Meetings booked" value={booked.length} tone="leaf" />
        {started ? (
          <StatTile icon={ClipboardCheck} label="Still to record" value={toRecord} tone="sun" index={1} />
        ) : (
          <StatTile icon={Clock} label="Times still free" value={free} tone="sun" index={1} />
        )}
        <StatTile icon={Users} label="Families" value={new Set(booked.map((s) => s.booking!.parent || s.booking!.studentId)).size} tone="violet" index={2} />
      </div>

      {toRecord > 0 && (
        <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
          After each meeting, choose <strong>Record</strong>: say whether the family came and write notes. The parent, school leaders and learning specialists see your notes.
        </p>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white">
        <h3 className="border-b border-slate-100 px-4 py-3 font-semibold text-kc-ink">Your list</h3>
        {data.me.away ? (
          <p className="px-4 py-6 text-sm text-slate-600">You&apos;ve said you&apos;re not taking part, so parents can&apos;t book you.</p>
        ) : (
          <ol className="divide-y divide-slate-100">
            {data.slots.map((s) => (
              <li key={s.time} className={`flex flex-wrap items-start gap-x-4 gap-y-1 px-4 py-2.5 text-sm ${s.blocked && !s.booking ? "bg-slate-50 text-slate-400" : ""}`}>
                <span className="w-32 shrink-0 font-semibold tabular-nums text-kc-ink">{clock12(s.time)} to {clock12(s.end)}</span>
                {s.booking ? (
                  <span className="min-w-0 flex-1">
                    <span className="font-medium text-kc-ink">{s.booking.student}</span>
                    {s.booking.className && <span className="text-slate-500"> · {s.booking.className}</span>}
                    {s.booking.parent && <span className="text-slate-500"> · with {s.booking.parent}</span>}
                    {s.booking.format === "online" && <span className="ml-2 rounded-full bg-sky-100 px-2 py-0.5 text-xs font-medium text-sky-800">Online</span>}
                    {s.booking.outcome && <span className="ml-2"><OutcomeBadge outcome={s.booking.outcome} /></span>}
                    {s.booking.note && <span className="mt-0.5 block text-slate-600">&ldquo;{s.booking.note}&rdquo;</span>}
                    <NotesBlock teacher={data.me.name} heading="Your notes" notes={s.booking.teacherNotes} notesAt={s.booking.notesAt} notesEditedAt={s.booking.notesEditedAt} />
                  </span>
                ) : (
                  <span className="text-slate-500">{s.blocked ? "Not free" : "Free"}</span>
                )}
                {s.booking?.canRecord && (
                  <button type="button" className={`${recorded(s.booking) ? btn.ghost : btn.secondary} shrink-0`} onClick={() => setRecording(s.booking)}>
                    <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
                    {recorded(s.booking) ? "Edit record" : "Record"}
                  </button>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4">
        <h3 className="mb-3 font-semibold text-kc-ink">Your times</h3>
        {!editable && <p className="mb-3 text-sm text-slate-500">{data.day.over ? "This meeting day is over." : data.day.status === "cancelled" ? "This meeting day was cancelled." : "Meetings are view-only right now."}</p>}
        <AvailabilityEditor dayId={data.day.id} slots={data.slots} format={data.day.format} initial={data.me} disabled={!editable} onSaved={onChanged} />
      </section>
      {recording && (
        <RecordMeeting
          booking={recording}
          withNotes
          onClose={() => setRecording(null)}
          onSaved={() => {
            setRecording(null);
            onChanged();
          }}
        />
      )}
    </div>
  );
}
