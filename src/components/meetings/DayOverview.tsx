"use client";

import { useEffect, useMemo, useState } from "react";
import { BellRing, CalendarCheck, ClipboardCheck, Clock, FileDown, Loader2, Pencil, Send, Trash2, UserCog, Users, XCircle } from "lucide-react";
import toast from "react-hot-toast";
import { btn, ConfirmDialog, EmptyState, inputClass, LoadingBlock, SearchInput, StatTile } from "@/components/dashboard-ui";
import { api, Modal } from "@/components/payroll/PayrollUi";
import { type Block, clock12, daySlots, FORMAT_LABELS, isBlocked, NUDGE_GAP_HOURS } from "@/utils/meetings";
import { downloadSchedulePdf, scheduleFileName, type ScheduleTeacher } from "@/utils/meetingSchedule";
import AvailabilityEditor from "./AvailabilityEditor";
import ChildBooking from "./ChildBooking";
import RecordMeeting, { OutcomeBadge } from "./RecordMeeting";
import type { BookingRow, ChildView, DayInfo } from "./types";

export type OverviewData = {
  day: DayInfo;
  schoolName: string;
  nudgedAt: string | null;
  canWrite: boolean;
  locked: boolean;
  teachers: { id: string; name: string; roles: string[]; away: boolean; blocked: Block[]; onlineLink: string; booked: number; free: number }[];
  bookings: BookingRow[];
  pupils: { id: string; name: string; className: string; hasParent: boolean }[];
  families: { pupils: number; booked: number; notBooked: number };
};

type Tab = "bookings" | "teachers" | "book";

/** A meeting day for school leaders and learning specialists. */
export default function DayOverview({ data, onEdit, onChanged, onDeleted }: { data: OverviewData; onEdit: () => void; onChanged: () => void; onDeleted: () => void }) {
  const d = data.day;
  const [tab, setTab] = useState<Tab>("bookings");
  const [teacher, setTeacher] = useState("");
  const [confirm, setConfirm] = useState<"publish" | "cancel" | "delete" | "nudge" | null>(null);
  const [printing, setPrinting] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [cancelRow, setCancelRow] = useState<BookingRow | null>(null);
  const [recordRow, setRecordRow] = useState<BookingRow | null>(null);
  const [openNotes, setOpenNotes] = useState<string | null>(null);
  const [editTeacher, setEditTeacher] = useState<OverviewData["teachers"][number] | null>(null);
  const [pupilQuery, setPupilQuery] = useState("");
  const [pupil, setPupil] = useState<string | null>(null);
  const [child, setChild] = useState<ChildView | null>(null);

  const live = d.status === "published" && !d.over;
  const can = data.canWrite && d.status !== "cancelled" && !d.over;
  const slots = useMemo(() => daySlots(d), [d]);
  const shown = data.bookings.filter((b) => !teacher || b.teacherId === teacher);
  const free = data.teachers.filter((t) => !t.away).reduce((n, t) => n + Math.max(0, t.free), 0);
  const recorded = (b: BookingRow) => !!b.outcome || !!b.teacherNotes;
  // Once meetings have started: who came, and what's still to record
  const started = data.bookings.some((b) => b.canRecord || recorded(b)) || (d.over && data.bookings.length > 0);
  const attended = data.bookings.filter((b) => b.outcome === "attended").length;
  const noShow = data.bookings.filter((b) => b.outcome === "no-show").length;
  const toRecord = data.bookings.filter((b) => !recorded(b)).length;
  const withNotes = data.bookings.filter((b) => b.teacherNotes).length;

  const loadChild = async (id: string) => {
    try {
      const r = (await api(`/api/meetings/${d.id}?studentId=${id}`, "GET")) as { child: ChildView };
      setChild(r.child);
    } catch (e) {
      toast.error((e as Error).message);
      setPupil(null);
    }
  };
  useEffect(() => {
    if (pupil) loadChild(pupil);
    else setChild(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pupil]);
  const refresh = () => {
    onChanged();
    if (pupil) loadChild(pupil);
  };

  const nudgedRecently = !!data.nudgedAt && Date.now() - new Date(data.nudgedAt).getTime() < NUDGE_GAP_HOURS * 3_600_000;
  const canNudge = can && d.state === "open" && data.families.notBooked > 0 && !nudgedRecently;

  /** Everyone's schedule (or the chosen teacher's), meetings only, for the front desk. */
  const print = async () => {
    setPrinting(true);
    try {
      const chosen = data.teachers.filter((t) => !teacher || t.id === teacher);
      const teachers: ScheduleTeacher[] = chosen.map((t) => ({
        name: t.name,
        roles: t.roles,
        away: t.away,
        rows: slots.map((s) => {
          const b = data.bookings.find((x) => x.teacherId === t.id && x.time === s.time);
          return b
            ? { time: s.time, end: s.end, status: "booked" as const, pupil: b.student, className: b.className, parent: b.parent, online: b.format === "online", note: b.note }
            : { time: s.time, end: s.end, status: isBlocked(s, t.blocked) ? ("blocked" as const) : ("free" as const) };
        }),
      }));
      await downloadSchedulePdf(
        { school: data.schoolName, title: d.title, dateLabel: d.dateLabel, hours: `${clock12(d.startTime)} to ${clock12(d.endTime)}`, where: `${FORMAT_LABELS[d.format]}${d.format !== "online" && d.location ? ` · ${d.location}` : ""}`, printedAt: new Date(), teachers, showFree: chosen.length === 1 },
        scheduleFileName(d.title, d.date, chosen.length === 1 ? chosen[0].name : "")
      );
    } catch {
      toast.error("Couldn't make the PDF");
    } finally {
      setPrinting(false);
    }
  };

  const act = async () => {
    setBusy(true);
    try {
      if (confirm === "nudge") {
        const r = (await api(`/api/meetings/${d.id}/nudge`, "POST")) as { parents: number };
        toast.success(`Reminding ${r.parents} famil${r.parents === 1 ? "y" : "ies"} by email, the bell and phone alerts`);
        setConfirm(null);
        onChanged();
        return;
      }
      if (confirm === "delete") {
        await api(`/api/meetings/${d.id}`, "DELETE");
        toast.success("Draft deleted");
        setConfirm(null);
        onDeleted();
        return;
      }
      const r = (await api(`/api/meetings/${d.id}`, "PATCH", { action: confirm, reason })) as { message?: string; cancelledBookings?: number };
      toast.success(confirm === "publish" ? r.message || "Published" : `Meeting day cancelled${r.cancelledBookings ? `: ${r.cancelledBookings} booking${r.cancelledBookings === 1 ? "" : "s"} cancelled and parents told` : ""}`);
      setConfirm(null);
      onChanged();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const cancelBooking = async () => {
    if (!cancelRow) return;
    setBusy(true);
    try {
      await api(`/api/meetings/bookings/${cancelRow.id}`, "DELETE");
      toast.success("Booking cancelled: the parent is being told");
      setCancelRow(null);
      refresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const pupils = useMemo(() => {
    const q = pupilQuery.trim().toLowerCase();
    return q ? data.pupils.filter((p) => p.name.toLowerCase().includes(q) || p.className.toLowerCase().includes(q)).slice(0, 30) : [];
  }, [pupilQuery, data.pupils]);

  return (
    <div className="space-y-6">
      {can && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btn.secondary} onClick={onEdit}><Pencil className="h-4 w-4" aria-hidden="true" />Edit</button>
          {d.status === "draft" && <button type="button" className={btn.primary} onClick={() => setConfirm("publish")}><Send className="h-4 w-4" aria-hidden="true" />Publish and tell parents</button>}
          {d.status === "draft" ? (
            <button type="button" className={btn.danger} onClick={() => setConfirm("delete")}><Trash2 className="h-4 w-4" aria-hidden="true" />Delete draft</button>
          ) : (
            <button type="button" className={btn.danger} onClick={() => setConfirm("cancel")}><XCircle className="h-4 w-4" aria-hidden="true" />Cancel meeting day</button>
          )}
        </div>
      )}

      {d.status !== "draft" && d.status !== "cancelled" && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={btn.secondary} onClick={print} disabled={printing || !data.teachers.length}>
            {printing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <FileDown className="h-4 w-4" aria-hidden="true" />}
            {teacher ? `Print ${data.teachers.find((t) => t.id === teacher)?.name || "teacher"}'s list` : "Print the schedule"}
          </button>
          {can && d.state === "open" && (
            <button type="button" className={btn.secondary} onClick={() => setConfirm("nudge")} disabled={!canNudge} title={nudgedRecently ? `Families were reminded in the last ${NUDGE_GAP_HOURS} hours` : undefined}>
              <BellRing className="h-4 w-4" aria-hidden="true" />
              {data.families.notBooked ? data.families.notBooked === 1 ? "Remind 1 family who hasn't booked" : `Remind ${data.families.notBooked} families who haven't booked` : "Every family has booked"}
            </button>
          )}
          {nudgedRecently && <span className="text-xs text-slate-500">Last reminded {new Date(data.nudgedAt!).toLocaleString("en-GB", { weekday: "short", hour: "numeric", minute: "2-digit" })}</span>}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile icon={CalendarCheck} label="Meetings booked" value={data.bookings.length} tone="leaf" />
        <StatTile icon={Users} label="Pupils with a meeting" value={data.families.booked} note={`of ${data.families.pupils} pupils`} tone="navy" index={1} />
        {started ? (
          <>
            <StatTile icon={ClipboardCheck} label="Attended" value={attended} note={noShow ? `${noShow} didn't come` : undefined} tone="violet" index={2} />
            <StatTile icon={Clock} label="Still to record" value={toRecord} note={`${withNotes} with teachers' notes`} tone="sun" index={3} />
          </>
        ) : (
          <>
            <StatTile icon={UserCog} label="Teachers taking part" value={data.teachers.filter((t) => !t.away).length} tone="violet" index={2} />
            <StatTile icon={Clock} label="Times still free" value={free} tone="sun" index={3} />
          </>
        )}
      </div>

      <div className="flex gap-1 border-b border-slate-200" role="tablist">
        {([
          ["bookings", "Bookings"],
          ["teachers", "Teachers"],
          ["book", "Book for a parent"],
        ] as const).map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`-mb-px border-b-2 px-4 py-2 text-sm font-semibold ${tab === k ? "border-kc-navy text-kc-navy" : "border-transparent text-slate-500 hover:text-kc-ink"}`}>
            {label}
          </button>
        ))}
      </div>

      {tab === "bookings" && (
        <section className="space-y-3">
          <select className={`${inputClass} max-w-xs`} aria-label="Teacher" value={teacher} onChange={(e) => setTeacher(e.target.value)}>
            <option value="">All teachers</option>
            {data.teachers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          {!shown.length ? (
            <EmptyState icon={CalendarCheck} title="No bookings yet" text={d.status === "draft" ? "Publish the day so parents can book." : "Bookings show here as parents make them."} />
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr><th className="px-4 py-2">Time</th><th className="px-4 py-2">Teacher</th><th className="px-4 py-2">Pupil</th><th className="px-4 py-2">Parent</th><th className="px-4 py-2">Parent&apos;s note</th>{started && <th className="px-4 py-2">After the meeting</th>}<th className="px-4 py-2"><span className="sr-only">Actions</span></th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {shown.map((b) => (
                    <tr key={b.id}>
                      <td className="whitespace-nowrap px-4 py-2 font-semibold tabular-nums">{clock12(b.time)}</td>
                      <td className="px-4 py-2">{b.teacher}</td>
                      <td className="px-4 py-2">{b.student}<span className="block text-xs text-slate-500">{b.className}</span></td>
                      <td className="px-4 py-2">{b.parent || "—"}{b.format === "online" && <span className="ml-1 rounded-full bg-sky-100 px-2 py-0.5 text-xs text-sky-800">Online</span>}{b.byStaff && <span className="block text-xs text-slate-500">Booked by the school</span>}</td>
                      <td className="max-w-xs px-4 py-2 text-slate-600">{b.note}</td>
                      {started && (
                        <td className="min-w-[12rem] max-w-sm px-4 py-2 align-top">
                          {recorded(b) ? <OutcomeBadge outcome={b.outcome} /> : <span className="text-xs text-slate-400">Not recorded yet</span>}
                          {b.teacherNotes && (
                            <span className="mt-1 block">
                              <span className={`block whitespace-pre-line text-slate-700 [overflow-wrap:anywhere] ${openNotes === b.id ? "" : "line-clamp-3"}`}>{b.teacherNotes}</span>
                              {b.teacherNotes.length > 160 && (
                                <button type="button" className="text-xs font-semibold text-kc-navy hover:underline" onClick={() => setOpenNotes(openNotes === b.id ? null : b.id)} aria-expanded={openNotes === b.id}>
                                  {openNotes === b.id ? "Show less" : "Read all"}
                                </button>
                              )}
                            </span>
                          )}
                        </td>
                      )}
                      <td className="whitespace-nowrap px-4 py-2 text-right">
                        {b.canRecord && (
                          <button type="button" className={btn.ghost} onClick={() => setRecordRow(b)}>{b.outcome ? "Change" : "Record"}</button>
                        )}
                        {can && live && !recorded(b) && (
                          <>
                            <button type="button" className={btn.ghost} onClick={() => { setTab("book"); setPupil(b.studentId); setPupilQuery(""); }}>Move</button>
                            <button type="button" className={btn.danger} onClick={() => setCancelRow(b)}>Cancel</button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {tab === "teachers" && (
        <section className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          {!data.teachers.length ? (
            <EmptyState icon={UserCog} title="No teachers taking part" text="Give the classes a class teacher or subject teachers, or choose the teachers in Edit." />
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr><th className="px-4 py-2">Teacher</th><th className="px-4 py-2">Booked</th><th className="px-4 py-2">Free</th><th className="px-4 py-2">Not free</th><th className="px-4 py-2"><span className="sr-only">Actions</span></th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.teachers.map((t) => (
                  <tr key={t.id}>
                    <td className="px-4 py-2 font-medium">{t.name}<span className="block text-xs font-normal text-slate-500">{t.roles.join(", ")}</span></td>
                    <td className="px-4 py-2 tabular-nums">{t.booked}</td>
                    <td className="px-4 py-2 tabular-nums">{t.away ? "—" : Math.max(0, t.free)}</td>
                    <td className="px-4 py-2 text-slate-600">{t.away ? "Not taking part" : t.blocked.map((b) => `${clock12(b.start)} to ${clock12(b.end)}`).join(", ") || "—"}</td>
                    <td className="px-4 py-2 text-right">{can && <button type="button" className={btn.ghost} onClick={() => setEditTeacher(t)}>Change times</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      {tab === "book" && (
        <section className="space-y-4">
          {!live ? (
            <p className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600">{d.status === "draft" ? "Publish the day first." : "This meeting day can't be booked any more."}</p>
          ) : (
            <>
              <p className="text-sm text-slate-600">Book, move or cancel a meeting for a family, for example one that phoned the school. The parent is told by email, the bell and phone alerts. You can book after booking has closed.</p>
              {child ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-semibold text-kc-ink">{child.name}<span className="ml-2 text-sm font-normal text-slate-500">{child.className}</span></h3>
                    <button type="button" className={btn.ghost} onClick={() => setPupil(null)}>Choose another pupil</button>
                  </div>
                  {!child.hasParent && <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">No parent account is linked to this pupil: the guardian email on their profile gets the confirmation, if there is one.</p>}
                  <ChildBooking dayId={d.id} child={child} format={d.format} canBook={can} forParent={false} onChanged={refresh} />
                </div>
              ) : pupil ? (
                <LoadingBlock label="Loading the pupil's teachers…" />
              ) : (
                <div className="space-y-2">
                  <SearchInput value={pupilQuery} onChange={setPupilQuery} placeholder="Search for a pupil by name or class" label="Search pupils" />
                  <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white">
                    {pupils.map((p) => (
                      <li key={p.id}>
                        <button type="button" className="flex w-full items-center justify-between px-4 py-2 text-left text-sm hover:bg-slate-50" onClick={() => setPupil(p.id)}>
                          <span className="font-medium">{p.name}</span>
                          <span className="text-slate-500">{p.className}</span>
                        </button>
                      </li>
                    ))}
                    {pupilQuery.trim() && !pupils.length && <li className="px-4 py-3 text-sm text-slate-500">No pupils found in the classes taking part.</li>}
                  </ul>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {confirm && (
        <ConfirmDialog
          title={confirm === "nudge" ? "Remind families who haven't booked?" : confirm === "publish" ? "Publish this meeting day?" : confirm === "cancel" ? "Cancel this meeting day?" : "Delete this draft?"}
          message={
            confirm === "nudge" ? (
              `${data.families.notBooked} famil${data.families.notBooked === 1 ? "y has" : "ies have"} a child with no meeting booked. They'll get an email, a bell alert and a phone alert asking them to book before ${d.closesLabel}. You can do this once every ${NUDGE_GAP_HOURS} hours.`
            ) : confirm === "publish" ? (
              `Parents of pupils in the classes taking part will be told by email, the bell and phone alerts. ${new Date(d.bookingOpensAt) > new Date() ? `They can book from ${d.opensLabel}.` : "They can book straight away."}`
            ) : confirm === "cancel" ? (
              <span className="block space-y-2">
                <span className="block">
                  {data.bookings.length
                    ? `${data.bookings.length === 1 ? "The 1 booking" : `All ${data.bookings.length} bookings`} will be cancelled, and each parent with a booking will be told.`
                    : "Nobody has booked yet, so no parent will be told."}{" "}
                  This can&apos;t be undone.
                </span>
                <textarea className={inputClass} rows={2} maxLength={300} placeholder="Reason, for parents (optional)" value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Reason" />
              </span>
            ) : (
              "Nobody has been told about it yet."
            )
          }
          confirmLabel={confirm === "nudge" ? "Send reminders" : confirm === "publish" ? "Publish" : confirm === "cancel" ? "Cancel meeting day" : "Delete draft"}
          tone={confirm === "publish" || confirm === "nudge" ? "primary" : "danger"}
          busy={busy}
          onConfirm={act}
          onCancel={() => setConfirm(null)}
        />
      )}
      {cancelRow && (
        <ConfirmDialog
          title="Cancel this booking?"
          message={`${cancelRow.student} with ${cancelRow.teacher} at ${clock12(cancelRow.time)}. The parent will be told.`}
          confirmLabel="Cancel booking"
          busy={busy}
          onConfirm={cancelBooking}
          onCancel={() => setCancelRow(null)}
        />
      )}
      {recordRow && (
        <RecordMeeting
          booking={recordRow}
          withNotes={false}
          onClose={() => setRecordRow(null)}
          onSaved={() => {
            setRecordRow(null);
            onChanged();
          }}
        />
      )}
      {editTeacher && (
        <Modal title={`${editTeacher.name}'s times`} subtitle={d.title} icon={Clock} onClose={() => setEditTeacher(null)} footer={<button type="button" className={btn.secondary} onClick={() => setEditTeacher(null)}>Close</button>}>
          <AvailabilityEditor
            dayId={d.id}
            teacherId={editTeacher.id}
            teacherName={editTeacher.name}
            slots={slots}
            format={d.format}
            initial={editTeacher}
            onSaved={() => {
              setEditTeacher(null);
              onChanged();
            }}
          />
        </Modal>
      )}
    </div>
  );
}
