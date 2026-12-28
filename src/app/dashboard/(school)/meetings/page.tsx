"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Building2, CalendarClock, CalendarPlus, Clock, Lock, MapPin, Users } from "lucide-react";
import { downloadIcs, icsFileName, parentEvent } from "@/utils/meetingCalendar";
import { btn, EmptyState, LoadingBlock, PageHeader } from "@/components/dashboard-ui";
import { api } from "@/components/payroll/PayrollUi";
import ChildBooking from "@/components/meetings/ChildBooking";
import DayOverview, { type OverviewData } from "@/components/meetings/DayOverview";
import MeetingDayModal from "@/components/meetings/MeetingDayModal";
import TeacherDay, { type TeacherData } from "@/components/meetings/TeacherDay";
import type { ChildView, DayInfo, Option } from "@/components/meetings/types";
import { clock12, FORMAT_LABELS } from "@/utils/meetings";

type ListDay = DayInfo & { booked: number; notes?: number; toRecord?: number; teacherCount?: number; children?: { id: string; name: string; className: string }[] };
type ListData = { who: string; manages?: boolean; canWrite?: boolean; today?: string; days: ListDay[]; classes?: Option[]; teachers?: Option[] };
type ParentData = { who: "parent"; canWrite: boolean; schoolName: string; day: DayInfo; children: ChildView[] };
type Detail = ParentData | (OverviewData & { who: string; manages: true }) | (TeacherData & { who: "teacher" });

const isId = (v: string | null) => !!v && /^[a-f\d]{24}$/i.test(v);

function StateBadge({ d }: { d: DayInfo }) {
  const [text, tone] =
    d.status === "cancelled"
      ? ["Cancelled", "bg-red-100 text-red-800"]
      : d.status === "draft"
        ? ["Draft: parents can't see it yet", "bg-slate-100 text-slate-700"]
        : d.over
          ? ["Over", "bg-slate-100 text-slate-600"]
          : d.state === "not-open"
            ? [`Booking opens ${d.opensLabel}`, "bg-amber-100 text-amber-900"]
            : d.state === "open"
              ? [`Booking open until ${d.closesLabel}`, "bg-emerald-100 text-emerald-800"]
              : ["Booking closed", "bg-sky-100 text-sky-800"];
  return <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${tone}`}>{text}</span>;
}

const whereOf = (d: DayInfo) => `${FORMAT_LABELS[d.format]}${d.format !== "online" && d.location ? ` · ${d.location}` : ""}`;

export default function MeetingsPage() {
  const [schoolId, setSchoolId] = useState<string | null | undefined>(undefined);
  const [role, setRole] = useState("");
  const [list, setList] = useState<ListData | null>(null);
  const [error, setError] = useState("");
  const [dayId, setDayId] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [detailError, setDetailError] = useState("");
  const [form, setForm] = useState<"new" | "edit" | null>(null);

  useEffect(() => {
    setSchoolId(localStorage.getItem("activeSchoolId") || localStorage.getItem("schoolId"));
    setRole(localStorage.getItem("userRole") || "");
    const day = new URLSearchParams(window.location.search).get("day");
    if (isId(day)) setDayId(day);
  }, []);

  const parent = role === "parent";
  const loadList = useCallback(async () => {
    try {
      setList((await api(parent ? "/api/meetings" : `/api/meetings?schoolId=${encodeURIComponent(schoolId || "")}`, "GET")) as ListData);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, [schoolId, parent]);
  const loadDetail = useCallback(async () => {
    if (!dayId) return;
    try {
      setDetail((await api(`/api/meetings/${dayId}`, "GET")) as Detail);
      setDetailError("");
    } catch (e) {
      setDetailError((e as Error).message);
    }
  }, [dayId]);

  useEffect(() => {
    if (schoolId !== undefined && (schoolId || parent)) loadList();
  }, [schoolId, parent, loadList]);
  useEffect(() => {
    setDetail(null);
    setDetailError("");
    if (dayId) loadDetail();
  }, [dayId, loadDetail]);

  const open = (id: string | null) => {
    setDayId(id);
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("day", id);
    else url.searchParams.delete("day");
    window.history.replaceState(null, "", url.toString());
  };
  const refresh = () => {
    loadDetail();
    loadList();
  };

  if (schoolId === undefined || !role) return <LoadingBlock label="Loading meetings…" />;
  if (!schoolId && !parent) return <EmptyState icon={Building2} title="Choose a school first" text="Pick a school from the school switcher at the top of the page." />;
  if (error) return <EmptyState icon={Lock} title="Meetings aren't available" text={error} />;
  if (!list) return <LoadingBlock label="Loading meetings…" />;

  const canCreate = !!list.manages && !!list.canWrite;
  const modal = form && schoolId !== null && (
    <MeetingDayModal
      schoolId={schoolId || ""}
      day={form === "edit" && detail ? detail.day : null}
      locked={form === "edit" && !!detail && "locked" in detail && detail.locked}
      classes={list.classes || []}
      teachers={list.teachers || []}
      today={list.today || ""}
      onClose={() => setForm(null)}
      onSaved={(id) => {
        setForm(null);
        if (id === dayId) refresh();
        else {
          loadList();
          open(id);
        }
      }}
    />
  );

  // ---- One meeting day ----
  if (dayId) {
    const back = (
      <button type="button" className={btn.ghost} onClick={() => open(null)}>
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        All meeting days
      </button>
    );
    if (detailError) return <div className="space-y-4">{back}<EmptyState icon={Lock} title="This meeting day isn't available" text={detailError} /></div>;
    if (!detail) return <div className="space-y-4">{back}<LoadingBlock label="Loading the meeting day…" /></div>;
    const d = detail.day;
    return (
      <div className="space-y-6">
        {back}
        <PageHeader
          eyebrow="Parent–teacher meetings"
          title={d.title}
          subtitle={
            <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="inline-flex items-center gap-1"><CalendarClock className="h-4 w-4" aria-hidden="true" />{d.dateLabel}</span>
              <span className="inline-flex items-center gap-1"><Clock className="h-4 w-4" aria-hidden="true" />{clock12(d.startTime)} to {clock12(d.endTime)} · {d.slotMinutes}-minute meetings</span>
              <span className="inline-flex items-center gap-1"><MapPin className="h-4 w-4" aria-hidden="true" />{whereOf(d)}</span>
            </span>
          }
          actions={<StateBadge d={d} />}
        />
        {d.description && <p className="whitespace-pre-line rounded-2xl bg-kc-sky/40 px-4 py-3 text-sm text-kc-ink">{d.description}</p>}

        {detail.who === "parent" ? (
          <ParentDay data={detail as ParentData} onChanged={refresh} />
        ) : "manages" in detail ? (
          <DayOverview data={detail as OverviewData} onEdit={() => setForm("edit")} onChanged={refresh} onDeleted={() => { open(null); loadList(); }} />
        ) : (
          <TeacherDay data={detail as TeacherData} onChanged={refresh} />
        )}
        {modal}
      </div>
    );
  }

  // ---- The list ----
  const upcoming = list.days.filter((d) => !d.over);
  const past = list.days.filter((d) => d.over);
  const subtitle = parent
    ? "Book a time to meet your child's class teacher and subject teachers. You can change or cancel until booking closes."
    : list.manages
      ? "Set up PTA meetings and open days. Parents book a time with each teacher, and teachers see their list."
      : "Meeting days you're taking part in: see who has booked, and block out times you're not free.";
  const card = (d: ListDay) => (
    <li key={d.id}>
      <button type="button" onClick={() => open(d.id)} className="w-full rounded-2xl border border-slate-200 bg-white p-4 text-left transition hover:-translate-y-0.5 hover:border-kc-navy/30 hover:shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="font-semibold text-kc-ink">{d.title}</h3>
            <p className="text-sm text-slate-600">{d.dateLabel} · {clock12(d.startTime)} to {clock12(d.endTime)} · {whereOf(d)}</p>
          </div>
          <StateBadge d={d} />
        </div>
        <p className="mt-2 flex flex-wrap gap-x-4 text-xs text-slate-500">
          {d.children && <span className="inline-flex items-center gap-1"><Users className="h-3.5 w-3.5" aria-hidden="true" />{d.children.map((c) => c.name.split(" ")[0]).join(", ")}</span>}
          <span>{d.booked} meeting{d.booked === 1 ? "" : "s"} booked{parent ? "" : list.manages ? "" : " with you"}</span>
          {d.teacherCount !== undefined && list.manages && <span>{d.teacherCount} teacher{d.teacherCount === 1 ? "" : "s"}</span>}
          {!!d.notes && <span className="font-semibold text-kc-navy">{d.notes} note{d.notes === 1 ? "" : "s"} from teachers</span>}
          {!parent && d.over && d.status === "published" && !!d.toRecord && <span className="font-semibold text-amber-800">{d.toRecord} meeting{d.toRecord === 1 ? "" : "s"} still to record</span>}
        </p>
      </button>
    </li>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Families"
        title="Parent–teacher meetings"
        subtitle={subtitle}
        actions={canCreate ? <button type="button" className={btn.primary} onClick={() => setForm("new")}><CalendarPlus className="h-4 w-4" aria-hidden="true" />New meeting day</button> : undefined}
      />
      {!list.days.length ? (
        <EmptyState
          icon={CalendarClock}
          title="No meeting days yet"
          text={parent ? "When the school sets up a PTA meeting or open day, you'll be told and can book here." : list.manages ? "Set up a meeting day: choose the date, times and classes, then publish it to tell parents." : "Meeting days you take part in show here."}
        />
      ) : (
        <>
          {!!upcoming.length && <ul className="space-y-3">{upcoming.map(card)}</ul>}
          {!!past.length && (
            <section className="space-y-3">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Past</h2>
              <ul className="space-y-3 opacity-80">{past.map(card)}</ul>
            </section>
          )}
        </>
      )}
      {modal}
    </div>
  );
}

function ParentDay({ data, onChanged }: { data: ParentData; onChanged: () => void }) {
  const d = data.day;
  const canBook = data.canWrite && d.status === "published" && d.state === "open" && !d.over;
  const note =
    d.status === "cancelled"
      ? "This meeting day has been cancelled."
      : d.over
        ? "This meeting day is over. Teachers' notes from your meetings show below once they've written them."
        : d.state === "not-open"
          ? `Booking opens ${d.opensLabel}. You'll be able to choose times then.`
          : d.state === "closed"
            ? "Booking has closed. To change a meeting, please contact the school."
            : `Choose a time with each teacher you'd like to see. You can change or cancel until ${d.closesLabel}.`;
  const mine = data.children.flatMap((c) => c.teachers.filter((t) => t.booking).map((t) => ({ c, t, b: t.booking! })));
  const addAll = () =>
    downloadIcs(
      mine.map(({ c, t, b }) => parentEvent({ id: b.id, startsAt: b.startsAt, endsAt: b.endsAt, dayTitle: d.title, teacher: t.name, child: c.name, where: b.where, note: b.note, url: window.location.href })),
      icsFileName(d.title, d.date)
    );
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600">{note}</p>
        {mine.length > 1 && d.status === "published" && !d.over && (
          <button type="button" className={btn.secondary} onClick={addAll}>
            <CalendarPlus className="h-4 w-4" aria-hidden="true" />
            Add all {mine.length} meetings to my calendar
          </button>
        )}
      </div>
      {data.children.map((c) => (
        <section key={c.id} className="space-y-3">
          <h2 className="font-display text-lg font-semibold text-kc-ink">
            {c.name}
            {c.className && <span className="ml-2 text-sm font-normal text-slate-500">{c.className}</span>}
          </h2>
          <ChildBooking dayId={d.id} dayTitle={d.title} date={d.date} child={c} format={d.format} canBook={canBook} forParent past={d.over} onChanged={onChanged} />
        </section>
      ))}
    </div>
  );
}
