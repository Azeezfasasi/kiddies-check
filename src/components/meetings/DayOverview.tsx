"use client";

import { useEffect, useMemo, useState } from "react";
import { CalendarCheck, Clock, Pencil, Send, Trash2, UserCog, Users, XCircle } from "lucide-react";
import toast from "react-hot-toast";
import { btn, ConfirmDialog, EmptyState, inputClass, LoadingBlock, SearchInput, StatTile } from "@/components/dashboard-ui";
import { api, Modal } from "@/components/payroll/PayrollUi";
import { type Block, clock12, daySlots } from "@/utils/meetings";
import AvailabilityEditor from "./AvailabilityEditor";
import ChildBooking from "./ChildBooking";
import type { BookingRow, ChildView, DayInfo } from "./types";

export type OverviewData = {
  day: DayInfo;
  canWrite: boolean;
  locked: boolean;
  teachers: { id: string; name: string; roles: string[]; away: boolean; blocked: Block[]; onlineLink: string; booked: number; free: number }[];
  bookings: BookingRow[];
  pupils: { id: string; name: string; className: string; hasParent: boolean }[];
  families: { pupils: number; booked: number };
};

type Tab = "bookings" | "teachers" | "book";

/** A meeting day for school leaders and learning specialists. */
export default function DayOverview({ data, onEdit, onChanged, onDeleted }: { data: OverviewData; onEdit: () => void; onChanged: () => void; onDeleted: () => void }) {
  const d = data.day;
  const [tab, setTab] = useState<Tab>("bookings");
  const [teacher, setTeacher] = useState("");
  const [confirm, setConfirm] = useState<"publish" | "cancel" | "delete" | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [cancelRow, setCancelRow] = useState<BookingRow | null>(null);
  const [editTeacher, setEditTeacher] = useState<OverviewData["teachers"][number] | null>(null);
  const [pupilQuery, setPupilQuery] = useState("");
  const [pupil, setPupil] = useState<string | null>(null);
  const [child, setChild] = useState<ChildView | null>(null);

  const live = d.status === "published" && !d.over;
  const can = data.canWrite && d.status !== "cancelled" && !d.over;
  const slots = useMemo(() => daySlots(d), [d]);
  const shown = data.bookings.filter((b) => !teacher || b.teacherId === teacher);
  const free = data.teachers.filter((t) => !t.away).reduce((n, t) => n + Math.max(0, t.free), 0);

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

  const act = async () => {
    setBusy(true);
    try {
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

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile icon={CalendarCheck} label="Meetings booked" value={data.bookings.length} tone="leaf" />
        <StatTile icon={Users} label="Pupils with a meeting" value={data.families.booked} note={`of ${data.families.pupils} pupils`} tone="navy" index={1} />
        <StatTile icon={UserCog} label="Teachers taking part" value={data.teachers.filter((t) => !t.away).length} tone="violet" index={2} />
        <StatTile icon={Clock} label="Times still free" value={free} tone="sun" index={3} />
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
                  <tr><th className="px-4 py-2">Time</th><th className="px-4 py-2">Teacher</th><th className="px-4 py-2">Pupil</th><th className="px-4 py-2">Parent</th><th className="px-4 py-2">Note</th><th className="px-4 py-2"><span className="sr-only">Actions</span></th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {shown.map((b) => (
                    <tr key={b.id}>
                      <td className="whitespace-nowrap px-4 py-2 font-semibold tabular-nums">{clock12(b.time)}</td>
                      <td className="px-4 py-2">{b.teacher}</td>
                      <td className="px-4 py-2">{b.student}<span className="block text-xs text-slate-500">{b.className}</span></td>
                      <td className="px-4 py-2">{b.parent || "—"}{b.format === "online" && <span className="ml-1 rounded-full bg-sky-100 px-2 py-0.5 text-xs text-sky-800">Online</span>}{b.byStaff && <span className="block text-xs text-slate-500">Booked by the school</span>}</td>
                      <td className="max-w-xs px-4 py-2 text-slate-600">{b.note}</td>
                      <td className="whitespace-nowrap px-4 py-2 text-right">
                        {can && live && (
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
          title={confirm === "publish" ? "Publish this meeting day?" : confirm === "cancel" ? "Cancel this meeting day?" : "Delete this draft?"}
          message={
            confirm === "publish" ? (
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
          confirmLabel={confirm === "publish" ? "Publish" : confirm === "cancel" ? "Cancel meeting day" : "Delete draft"}
          tone={confirm === "publish" ? "primary" : "danger"}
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
