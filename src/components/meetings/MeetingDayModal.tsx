"use client";

import { useMemo, useState } from "react";
import { CalendarPlus, Loader2 } from "lucide-react";
import toast from "react-hot-toast";
import { btn, inputClass } from "@/components/dashboard-ui";
import { api, Field, Modal, Section } from "@/components/payroll/PayrollUi";
import { daySlots, FORMAT_LABELS, FORMATS, isTime, toMin, type MeetingFormat } from "@/utils/meetings";
import type { DayInfo, Option } from "./types";

/** "2026-01-09T08:00" for a datetime-local input, in the browser's time zone. */
const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

type Props = {
  schoolId: string;
  day: DayInfo | null;
  /** Parents have booked: the date, times and meeting length are fixed */
  locked?: boolean;
  classes: Option[];
  teachers: Option[];
  today: string;
  onClose: () => void;
  onSaved: (id: string) => void;
};

export default function MeetingDayModal({ schoolId, day, locked = false, classes, teachers, today, onClose, onSaved }: Props) {
  const [f, setF] = useState(() => ({
    title: day?.title || "",
    description: day?.description || "",
    date: day?.date || "",
    startTime: day?.startTime || "09:00",
    endTime: day?.endTime || "13:00",
    slotMinutes: day?.slotMinutes || 10,
    gapMinutes: day?.gapMinutes || 0,
    format: (day?.format || "in-person") as MeetingFormat,
    location: day?.location || "",
    onlineLink: day?.onlineLink || "",
    allClasses: !day || !day.classes.length,
    classes: day?.classes || [],
    teacherMode: day?.teacherMode || "all",
    teachers: day?.teachers || [],
    opens: day ? localInput(new Date(day.bookingOpensAt)) : "",
    closes: day ? localInput(new Date(day.bookingClosesAt)) : "",
  }));
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));
  const toggle = (k: "classes" | "teachers", id: string) => setF((p) => ({ ...p, [k]: p[k].includes(id) ? p[k].filter((x) => x !== id) : [...p[k], id] }));

  const count = useMemo(() => {
    if (!isTime(f.startTime) || !isTime(f.endTime) || toMin(f.endTime) <= toMin(f.startTime)) return 0;
    return daySlots({ startTime: f.startTime, endTime: f.endTime, slotMinutes: Number(f.slotMinutes), gapMinutes: Number(f.gapMinutes) }).length;
  }, [f.startTime, f.endTime, f.slotMinutes, f.gapMinutes]);

  const save = async () => {
    setSaving(true);
    try {
      const body = {
        schoolId,
        title: f.title,
        description: f.description,
        date: f.date,
        startTime: f.startTime,
        endTime: f.endTime,
        slotMinutes: Number(f.slotMinutes),
        gapMinutes: Number(f.gapMinutes),
        format: f.format,
        location: f.format === "online" ? "" : f.location,
        onlineLink: f.format === "in-person" ? "" : f.onlineLink,
        classes: f.allClasses ? [] : f.classes,
        teacherMode: f.teacherMode,
        teachers: f.teacherMode === "chosen" ? f.teachers : [],
        bookingOpensAt: f.opens ? new Date(f.opens).toISOString() : undefined,
        bookingClosesAt: f.closes ? new Date(f.closes).toISOString() : undefined,
      };
      if (!f.allClasses && !f.classes.length) throw new Error("Choose the classes taking part, or all classes");
      const d = day ? await api(`/api/meetings/${day.id}`, "PATCH", { action: "save", ...body }) : await api("/api/meetings", "POST", body);
      toast.success(day ? "Meeting day saved" : "Meeting day saved as a draft");
      onSaved(day?.id || (d as { id: string }).id);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={day ? "Edit meeting day" : "New meeting day"}
      subtitle={day ? day.title : "PTA meeting, open day or consultation evening"}
      icon={CalendarPlus}
      wide
      onClose={onClose}
      footer={
        <>
          <button type="button" className={btn.secondary} onClick={onClose}>Cancel</button>
          <button type="button" className={btn.primary} onClick={save} disabled={saving}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {day ? "Save changes" : "Save as draft"}
          </button>
        </>
      }
    >
      <Section title="The day">
        <Field label="Name">
          <input className={inputClass} value={f.title} maxLength={100} placeholder="First term PTA meeting" onChange={(e) => set("title", e.target.value)} />
        </Field>
        <Field label="Details for parents (optional)" hint="Shown on the parents' page and in the email">
          <textarea className={inputClass} rows={2} maxLength={1000} value={f.description} onChange={(e) => set("description", e.target.value)} />
        </Field>
        {locked && <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">Parents have booked, so the date, times and meeting length can&apos;t change.</p>}
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Date">
            <input type="date" className={inputClass} min={today} value={f.date} disabled={locked} onChange={(e) => set("date", e.target.value)} />
          </Field>
          <Field label="Starts">
            <input type="time" className={inputClass} value={f.startTime} disabled={locked} onChange={(e) => set("startTime", e.target.value)} />
          </Field>
          <Field label="Ends">
            <input type="time" className={inputClass} value={f.endTime} disabled={locked} onChange={(e) => set("endTime", e.target.value)} />
          </Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Each meeting">
            <select className={inputClass} value={f.slotMinutes} disabled={locked} onChange={(e) => set("slotMinutes", Number(e.target.value))}>
              {[5, 10, 15, 20, 30, 45, 60].map((m) => <option key={m} value={m}>{m} minutes</option>)}
            </select>
          </Field>
          <Field label="Gap between meetings">
            <select className={inputClass} value={f.gapMinutes} disabled={locked} onChange={(e) => set("gapMinutes", Number(e.target.value))}>
              {[0, 2, 5, 10, 15].map((m) => <option key={m} value={m}>{m ? `${m} minutes` : "No gap"}</option>)}
            </select>
          </Field>
        </div>
        <p className="text-sm text-slate-600" aria-live="polite">
          {count ? `Up to ${count} meeting${count === 1 ? "" : "s"} per teacher.` : "Choose a start and a later end time."}
        </p>
      </Section>

      <Section title="Where">
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Meeting format">
          {FORMATS.map((k) => (
            <label key={k} className={`cursor-pointer rounded-full border px-4 py-2 text-sm font-medium ${f.format === k ? "border-kc-navy bg-kc-navy text-white" : "border-slate-200 text-slate-700 hover:border-kc-navy/40"}`}>
              <input type="radio" className="sr-only" name="format" checked={f.format === k} onChange={() => set("format", k)} />
              {FORMAT_LABELS[k]}
            </label>
          ))}
        </div>
        {f.format === "both" && <p className="text-sm text-slate-600">Parents choose in person or online when they book.</p>}
        {f.format !== "online" && (
          <Field label="Place (optional)">
            <input className={inputClass} maxLength={200} placeholder="School hall" value={f.location} onChange={(e) => set("location", e.target.value)} />
          </Field>
        )}
        {f.format !== "in-person" && (
          <Field label="Online meeting link (optional)" hint="Zoom, Google Meet or Teams. Teachers can add their own link instead">
            <input className={inputClass} maxLength={300} placeholder="https://" value={f.onlineLink} onChange={(e) => set("onlineLink", e.target.value)} />
          </Field>
        )}
      </Section>

      <Section title="Who takes part">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={f.allClasses} onChange={(e) => set("allClasses", e.target.checked)} />
          All classes
        </label>
        {!f.allClasses && (
          <div className="grid max-h-40 gap-1 overflow-y-auto rounded-xl border border-slate-200 p-2 sm:grid-cols-3">
            {classes.map((c) => (
              <label key={c.id} className="flex items-center gap-2 rounded-lg px-2 py-1 text-sm hover:bg-slate-50">
                <input type="checkbox" checked={f.classes.includes(c.id)} onChange={() => toggle("classes", c.id)} />
                {c.name}
              </label>
            ))}
          </div>
        )}
        <div className="space-y-1 text-sm">
          <label className="flex items-center gap-2">
            <input type="radio" name="teacherMode" checked={f.teacherMode === "all"} onChange={() => set("teacherMode", "all")} />
            Every class teacher and subject teacher of these classes
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name="teacherMode" checked={f.teacherMode === "chosen"} onChange={() => set("teacherMode", "chosen")} />
            Only the teachers I choose
          </label>
        </div>
        {f.teacherMode === "chosen" && (
          <div className="grid max-h-40 gap-1 overflow-y-auto rounded-xl border border-slate-200 p-2 sm:grid-cols-2">
            {teachers.map((t) => (
              <label key={t.id} className="flex items-center gap-2 rounded-lg px-2 py-1 text-sm hover:bg-slate-50">
                <input type="checkbox" checked={f.teachers.includes(t.id)} onChange={() => toggle("teachers", t.id)} />
                {t.name}
              </label>
            ))}
          </div>
        )}
      </Section>

      <Section title="Booking">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Booking opens" hint="Leave empty to open as soon as you publish">
            <input type="datetime-local" className={inputClass} value={f.opens} onChange={(e) => set("opens", e.target.value)} />
          </Field>
          <Field label="Booking closes" hint="Leave empty to close when the meetings start">
            <input type="datetime-local" className={inputClass} value={f.closes} onChange={(e) => set("closes", e.target.value)} />
          </Field>
        </div>
        <p className="text-xs text-slate-500">Parents can change or cancel their bookings until booking closes. After that, you can still book, move or cancel for them.</p>
      </Section>
    </Modal>
  );
}
