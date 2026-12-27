"use client";

import { CalendarCheck, Clock, Users } from "lucide-react";
import { StatTile } from "@/components/dashboard-ui";
import { type Block, clock12 } from "@/utils/meetings";
import AvailabilityEditor from "./AvailabilityEditor";
import type { BookingRow, DayInfo } from "./types";

export type TeacherData = {
  day: DayInfo;
  canWrite: boolean;
  me: { id: string; roles: string[]; blocked: Block[]; onlineLink: string; away: boolean };
  slots: { time: string; end: string; blocked: boolean; booking: BookingRow | null }[];
};

/** A teacher's list for one meeting day, in time order, and their own times. */
export default function TeacherDay({ data, onChanged }: { data: TeacherData; onChanged: () => void }) {
  const booked = data.slots.filter((s) => s.booking);
  const free = data.slots.filter((s) => !s.blocked && !s.booking).length;
  const editable = data.canWrite && data.day.status === "published" && !data.day.over;
  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-3">
        <StatTile icon={CalendarCheck} label="Meetings booked" value={booked.length} tone="leaf" />
        <StatTile icon={Clock} label="Times still free" value={free} tone="sun" index={1} />
        <StatTile icon={Users} label="Families" value={new Set(booked.map((s) => s.booking!.parent || s.booking!.studentId)).size} tone="violet" index={2} />
      </div>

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
                    {s.booking.note && <span className="mt-0.5 block text-slate-600">&ldquo;{s.booking.note}&rdquo;</span>}
                  </span>
                ) : (
                  <span className="text-slate-500">{s.blocked ? "Not free" : "Free"}</span>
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
    </div>
  );
}
