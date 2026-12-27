"use client";

import { useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import toast from "react-hot-toast";
import { btn, inputClass } from "@/components/dashboard-ui";
import { api, Field, Toggle } from "@/components/payroll/PayrollUi";
import { type Block, clock12, type MeetingFormat, toMin } from "@/utils/meetings";

type Props = {
  dayId: string;
  /** Leave out for the signed-in teacher's own times */
  teacherId?: string;
  teacherName?: string;
  slots: { time: string; end: string }[];
  format: MeetingFormat;
  initial: { blocked: Block[]; onlineLink: string; away: boolean };
  disabled?: boolean;
  onSaved: () => void;
};

/** A teacher's times for one meeting day: blocked-out times, their online link, or not taking part. */
export default function AvailabilityEditor({ dayId, teacherId, teacherName, slots, format, initial, disabled = false, onSaved }: Props) {
  const [blocked, setBlocked] = useState<Block[]>(initial.blocked);
  const [link, setLink] = useState(initial.onlineLink);
  const [away, setAway] = useState(initial.away);
  const [saving, setSaving] = useState(false);
  const starts = slots.map((s) => s.time);
  const ends = slots.map((s) => s.end);
  const own = !teacherId;

  const add = () => {
    const free = slots.find((s) => !blocked.some((b) => toMin(s.time) < toMin(b.end) && toMin(s.end) > toMin(b.start)));
    if (free) setBlocked([...blocked, { start: free.time, end: free.end }]);
  };
  const change = (i: number, k: keyof Block, v: string) => setBlocked(blocked.map((b, j) => (j === i ? { ...b, [k]: v } : b)));

  const save = async () => {
    setSaving(true);
    try {
      await api(`/api/meetings/${dayId}/availability`, "PUT", { teacherId, blocked, onlineLink: link, away });
      toast.success(own ? "Your times are saved" : `${teacherName || "The teacher"}'s times are saved`);
      onSaved();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <Toggle checked={away} onChange={setAway} label={own ? "I'm not taking part this time" : "Not taking part this time"} hint="Parents won't be able to book. Any bookings must be moved or cancelled first" />
      {!away && (
        <div className="space-y-2">
          <p className="text-sm font-medium text-kc-ink">Times {own ? "you're" : "they're"} not free</p>
          {!blocked.length && <p className="text-sm text-slate-500">None: every time can be booked.</p>}
          {blocked.map((b, i) => (
            <div key={i} className="flex items-center gap-2">
              <select className={`${inputClass} max-w-[9rem]`} aria-label="Not free from" value={b.start} onChange={(e) => change(i, "start", e.target.value)} disabled={disabled}>
                {starts.map((t) => <option key={t} value={t}>{clock12(t)}</option>)}
              </select>
              <span className="text-sm text-slate-500">to</span>
              <select className={`${inputClass} max-w-[9rem]`} aria-label="Not free until" value={b.end} onChange={(e) => change(i, "end", e.target.value)} disabled={disabled}>
                {ends.filter((t) => toMin(t) > toMin(b.start)).map((t) => <option key={t} value={t}>{clock12(t)}</option>)}
              </select>
              <button type="button" className={btn.icon} onClick={() => setBlocked(blocked.filter((_, j) => j !== i))} aria-label={`Remove ${clock12(b.start)} to ${clock12(b.end)}`} disabled={disabled}>
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          ))}
          <button type="button" className={btn.ghost} onClick={add} disabled={disabled || blocked.length >= 20}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Block out a time
          </button>
        </div>
      )}
      {format !== "in-person" && !away && (
        <Field label={own ? "Your online meeting link (optional)" : "Online meeting link (optional)"} hint="Used instead of the day's link for online meetings">
          <input className={inputClass} placeholder="https://" maxLength={300} value={link} onChange={(e) => setLink(e.target.value)} disabled={disabled} />
        </Field>
      )}
      <button type="button" className={btn.primary} onClick={save} disabled={saving || disabled}>
        {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        Save times
      </button>
    </div>
  );
}
