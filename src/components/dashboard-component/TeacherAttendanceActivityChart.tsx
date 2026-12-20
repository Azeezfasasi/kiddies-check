"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ClipboardCheck, School, UserCheck } from "lucide-react";
import { ChartCard, ChartEmpty, DataTable, Figure, Meter, STATUS, StatusChip } from "./charts/kit";
import { cachedFetch } from "@/utils/clientCache";

type Rec = { date: string; status?: string; student?: { class?: { name?: string } } | null; markedBy?: { firstName?: string; lastName?: string } | null };
type ClassDay = { className: string; marked: boolean; teachers: string[]; present: number; late: number; absent: number };
type Day = { date: string; classes: ClassDay[] };

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + n);
  return ymd(d);
};
const dayLabel = (iso: string, today: string) =>
  iso === today
    ? "Today"
    : iso === addDays(today, -1)
      ? "Yesterday"
      : new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" });

const PRESETS = [
  { key: "today", label: "Today", days: 1 },
  { key: "7", label: "Last 7 days", days: 7 },
  { key: "14", label: "Last 14 days", days: 14 },
] as const;

export default function TeacherAttendanceActivityChart({ schoolId = null, title = "Attendance marking" }: { schoolId?: string | null; title?: string }) {
  const today = ymd(new Date());
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [days, setDays] = useState<Day[]>([]);
  const [classCount, setClassCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [open, setOpen] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const sid = schoolId || localStorage.getItem("activeSchoolId") || localStorage.getItem("schoolId");
    if (!sid || !startDate || !endDate) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      setRefreshing(true);
      try {
        const [classesRes, attendanceRes] = await Promise.all([
          cachedFetch(`/api/teacher/classes?schoolId=${sid}`),
          cachedFetch(`/api/teacher/attendance?schoolId=${sid}&startDate=${startDate}&endDate=${endDate}`),
        ]);
        if (!classesRes.ok || !attendanceRes.ok || cancelled) return;
        const classList: string[] = ((await classesRes.json()).classes || []).map((c) => c.name);
        const records: Rec[] = (await attendanceRes.json()).data || [];

        const grouped = new Map<string, Map<string, { teachers: Set<string>; present: number; late: number; absent: number }>>();
        for (const r of records) {
          const key = ymd(new Date(r.date));
          const cls = r.student?.class?.name || "No class";
          const teacher = r.markedBy ? `${r.markedBy.firstName || ""} ${r.markedBy.lastName || ""}`.trim() || "Unknown" : "Unknown";
          if (!grouped.has(key)) grouped.set(key, new Map());
          const day = grouped.get(key);
          if (!day.has(cls)) day.set(cls, { teachers: new Set(), present: 0, late: 0, absent: 0 });
          const e = day.get(cls);
          e.teachers.add(teacher);
          if (r.status === "present") e.present++;
          else if (r.status === "late") e.late++;
          else if (r.status === "absent") e.absent++;
        }

        // Newest first. Weekends only count when attendance was actually taken that day, so a
        // quiet Saturday doesn't show as 16 "not marked" classes.
        const keys: string[] = [];
        for (let d = endDate; d >= startDate; d = addDays(d, -1)) {
          const weekday = new Date(`${d}T00:00:00`).getDay();
          if ((weekday === 0 || weekday === 6) && !grouped.has(d) && d !== today) continue;
          keys.push(d);
        }
        const built: Day[] = keys.map((date) => ({
          date,
          classes: classList
            .map((className) => {
              const e = grouped.get(date)?.get(className);
              return { className, marked: !!e, teachers: e ? [...e.teachers] : [], present: e?.present || 0, late: e?.late || 0, absent: e?.absent || 0 };
            })
            // Not marked first: that's what needs attention
            .sort((a, b) => Number(a.marked) - Number(b.marked) || a.className.localeCompare(b.className, undefined, { numeric: true })),
        }));
        if (cancelled) return;
        setDays(built);
        setClassCount(classList.length);
        setOpen(built.length ? { [built[0].date]: true } : {});
      } catch (error) {
        console.error("Fetch attendance activity error:", error);
      } finally {
        if (!cancelled) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [schoolId, startDate, endDate, today]);

  const stats = useMemo(() => {
    const slots = days.length * classCount;
    const marked = days.reduce((s, d) => s + d.classes.filter((c) => c.marked).length, 0);
    const teachers = new Set(days.flatMap((d) => d.classes.flatMap((c) => c.teachers)));
    const latest = days[0];
    return {
      slots,
      marked,
      teachers: teachers.size,
      latestMarked: latest ? latest.classes.filter((c) => c.marked).length : 0,
      latestMissing: latest ? latest.classes.filter((c) => !c.marked).length : 0,
    };
  }, [days, classCount]);

  const single = days.length === 1;
  const presetActive = (n: number) => endDate === today && startDate === addDays(today, -(n - 1));
  const latestLabel = days[0] ? dayLabel(days[0].date, today) : "";

  const filters = (
    <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Date range">
        {PRESETS.map((p) => (
          <button
            key={p.key}
            type="button"
            onClick={() => {
              setStartDate(addDays(today, -(p.days - 1)));
              setEndDate(today);
            }}
            aria-pressed={presetActive(p.days)}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
              presetActive(p.days) ? "bg-kc-navy text-white" : "border border-slate-200 bg-white text-slate-600 hover:border-kc-navy/30 hover:text-kc-navy"
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <label className="sr-only" htmlFor="act-start">
          Start date
        </label>
        <input
          id="act-start"
          type="date"
          value={startDate}
          max={endDate}
          onChange={(e) => e.target.value && setStartDate(e.target.value)}
          className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-slate-700 focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15"
        />
        <span className="text-slate-400" aria-hidden="true">
          to
        </span>
        <label className="sr-only" htmlFor="act-end">
          End date
        </label>
        <input
          id="act-end"
          type="date"
          value={endDate}
          min={startDate}
          max={today}
          onChange={(e) => e.target.value && setEndDate(e.target.value)}
          className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-slate-700 focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15"
        />
      </div>
    </div>
  );

  const table = (
    <DataTable
      columns={["Date · class", "Status", "Present", "Late", "Absent"]}
      rows={days.flatMap((d) =>
        d.classes.map((c) => [
          `${dayLabel(d.date, today)} · ${c.className}${c.teachers.length ? ` (${c.teachers.join(", ")})` : ""}`,
          c.marked ? "Marked" : "Not marked",
          c.marked ? c.present : "—",
          c.marked ? c.late : "—",
          c.marked ? c.absent : "—",
        ])
      )}
    />
  );

  return (
    <ChartCard title={title} subtitle="Which classes have marked attendance, and which teacher marked it" table={classCount > 0 && days.length ? table : undefined}>
      {filters}
      {loading ? (
        <div className="h-56 animate-pulse rounded-xl bg-slate-50" aria-label="Loading attendance activity" />
      ) : classCount === 0 ? (
        <ChartEmpty>No classes set up for this school yet.</ChartEmpty>
      ) : (
        <div className={`transition-opacity ${refreshing ? "opacity-60" : "opacity-100"}`}>
          <div className="grid gap-3 sm:grid-cols-3">
            <Figure
              emphasis
              icon={ClipboardCheck}
              label={single ? `Classes marked ${latestLabel.toLowerCase() === "today" ? "today" : `on ${latestLabel}`}` : "Class-days marked"}
              value={single ? stats.latestMarked : stats.marked}
              suffix={`/ ${single ? classCount : stats.slots}`}
              note={
                stats.slots > 0
                  ? single
                    ? `${Math.round((stats.latestMarked / classCount) * 100)}% of classes`
                    : `${Math.round((stats.marked / stats.slots) * 100)}% of ${classCount} classes × ${days.length} school days`
                  : undefined
              }
            />
            <Figure icon={UserCheck} label="Teachers who marked" value={stats.teachers} note={single ? latestLabel : `Across ${days.length} school days`} />
            <Figure icon={School} label={`Not marked ${latestLabel.toLowerCase() === "today" ? "today" : `· ${latestLabel}`}`} value={stats.latestMissing} note={`of ${classCount} classes`} />
          </div>

          <div className="mt-6 space-y-3">
            {days.map((d) => {
              const markedCount = d.classes.filter((c) => c.marked).length;
              const isOpen = !!open[d.date];
              return (
                <div key={d.date} className="overflow-hidden rounded-xl border border-slate-200/80">
                  <button
                    type="button"
                    onClick={() => setOpen((o) => ({ ...o, [d.date]: !isOpen }))}
                    aria-expanded={isOpen}
                    className="flex w-full flex-col gap-2 bg-slate-50/70 px-4 py-3 text-left transition hover:bg-slate-50 sm:flex-row sm:items-center sm:gap-4"
                  >
                    <span className="flex min-w-[10rem] items-center gap-2 text-sm font-semibold text-kc-ink">
                      <ChevronDown className={`h-4 w-4 text-slate-400 transition-transform ${isOpen ? "" : "-rotate-90"}`} aria-hidden="true" />
                      {dayLabel(d.date, today)}
                    </span>
                    <span className="flex-1">
                      <Meter value={markedCount} max={classCount} color={STATUS.good} label={`${dayLabel(d.date, today)} classes marked`} />
                    </span>
                  </button>
                  {isOpen && (
                    <div>
                      {/* Classes still to mark: a compact group, since there's nothing else to show for them */}
                      {d.classes.some((c) => !c.marked) && (
                        <div className="border-b border-slate-100 px-4 py-3">
                          <p className="mb-2 flex items-center gap-2 text-xs font-semibold text-slate-600">
                            <StatusChip status="critical">Not marked</StatusChip>
                            {d.classes.filter((c) => !c.marked).length} class{d.classes.filter((c) => !c.marked).length === 1 ? "" : "es"}
                          </p>
                          <ul className="flex flex-wrap gap-1.5">
                            {d.classes
                              .filter((c) => !c.marked)
                              .map((c) => (
                                <li key={c.className} className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-xs font-medium text-slate-700">
                                  {c.className}
                                </li>
                              ))}
                          </ul>
                        </div>
                      )}
                      {d.classes.some((c) => c.marked) && (
                        <ul className="divide-y divide-slate-100">
                          {d.classes
                            .filter((c) => c.marked)
                            .map((c) => (
                              <li key={c.className} className="grid grid-cols-1 gap-1 px-4 py-2.5 text-sm sm:grid-cols-[minmax(7rem,1fr)_7rem_minmax(8rem,1.4fr)_12.5rem] sm:items-center sm:gap-3">
                                <span className="font-medium text-kc-ink">{c.className}</span>
                                <span>
                                  <StatusChip status="good">Marked</StatusChip>
                                </span>
                                <span className="truncate text-slate-600" title={c.teachers.join(", ")}>
                                  {c.teachers.join(", ")}
                                </span>
                                <span className="text-xs tabular-nums text-slate-500 sm:text-right">
                                  <span className="font-semibold text-slate-700">{c.present}</span> present · {c.late} late · {c.absent} absent
                                </span>
                              </li>
                            ))}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </ChartCard>
  );
}
