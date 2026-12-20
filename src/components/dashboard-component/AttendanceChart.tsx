"use client";

import { useEffect, useMemo, useState } from "react";
import { CalendarCheck, CheckCircle2, Clock, XCircle } from "lucide-react";
import { ChartCard, ChartEmpty, DataTable, Delta, Figure, Legend, SegmentedBar, STATUS, type Segment } from "./charts/kit";
import { cachedFetch } from "@/utils/clientCache";

type Rec = { status?: string; date?: string; student?: { class?: { name?: string } } | null; className?: string };
type Counts = { present: number; late: number; absent: number };

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + n);
  return ymd(d);
};
const daysBetween = (a: string, b: string) => Math.round((new Date(`${b}T00:00:00`).getTime() - new Date(`${a}T00:00:00`).getTime()) / 86400000) + 1;
const nice = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

const count = (records: Rec[]): Counts => ({
  present: records.filter((r) => r.status === "present").length,
  late: records.filter((r) => r.status === "late").length,
  absent: records.filter((r) => r.status === "absent").length,
});
const totalOf = (c: Counts) => c.present + c.late + c.absent;
// Late arrivals still attended
const rateOf = (c: Counts) => (totalOf(c) > 0 ? Math.round(((c.present + c.late) / totalOf(c)) * 100) : 0);

const PRESETS = [
  { key: "today", label: "Today", days: 1 },
  { key: "7", label: "Last 7 days", days: 7 },
  { key: "30", label: "Last 30 days", days: 30 },
  { key: "all", label: "All time", days: 0 },
] as const;

async function fetchRecords(sid: string, start?: string, end?: string): Promise<Rec[] | null> {
  const qs = new URLSearchParams({ schoolId: sid, ...(start && end ? { startDate: start, endDate: end } : {}) });
  const res = await cachedFetch(`/api/teacher/attendance?${qs}`);
  if (!res.ok) return null;
  const data = await res.json();
  return data.data || [];
}

export default function AttendanceChart({ schoolId = null, title = "Attendance" }: { schoolId?: string | null; title?: string }) {
  const today = ymd(new Date());
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [records, setRecords] = useState<Rec[]>([]);
  const [previous, setPrevious] = useState<Counts | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [showAllClasses, setShowAllClasses] = useState(false);

  const allTime = !startDate || !endDate;
  const span = allTime ? 0 : Math.max(1, daysBetween(startDate, endDate));

  useEffect(() => {
    const sid = schoolId || localStorage.getItem("activeSchoolId") || localStorage.getItem("schoolId");
    if (!sid) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      // Keep the last chart on screen while refreshing instead of flashing a skeleton
      setRefreshing(true);
      try {
        const prevStart = allTime ? "" : addDays(startDate, -span);
        const prevEnd = allTime ? "" : addDays(startDate, -1);
        const [now, before] = await Promise.all([
          fetchRecords(sid, allTime ? undefined : startDate, allTime ? undefined : endDate),
          allTime ? Promise.resolve(null) : fetchRecords(sid, prevStart, prevEnd),
        ]);
        if (cancelled) return;
        if (now) setRecords(now);
        setPrevious(before ? count(before) : null);
      } catch (error) {
        console.error("Fetch attendance error:", error);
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
  }, [schoolId, startDate, endDate, allTime, span]);

  const totals = useMemo(() => count(records), [records]);
  const total = totalOf(totals);
  const rate = rateOf(totals);
  const prevTotal = previous ? totalOf(previous) : 0;
  const delta = previous && prevTotal > 0 ? rate - rateOf(previous) : null;

  const classes = useMemo(() => {
    const map = new Map<string, Counts>();
    for (const r of records) {
      const name = r.student?.class?.name || r.className || "No class";
      const c = map.get(name) || { present: 0, late: 0, absent: 0 };
      if (r.status === "present") c.present++;
      else if (r.status === "late") c.late++;
      else if (r.status === "absent") c.absent++;
      map.set(name, c);
    }
    return [...map.entries()]
      .map(([name, c]) => ({ name, ...c, total: totalOf(c), rate: rateOf(c) }))
      .sort((a, b) => a.rate - b.rate || b.total - a.total || a.name.localeCompare(b.name));
  }, [records]);

  const segments: Segment[] = [
    { key: "present", label: "Present", value: totals.present, color: STATUS.good },
    { key: "late", label: "Late", value: totals.late, color: STATUS.warning, textColor: "#0b0b0b" },
    { key: "absent", label: "Absent", value: totals.absent, color: STATUS.critical },
  ];
  const share = (n: number) => (total > 0 ? `${Math.round((n / total) * 100)}% of records` : "No records");

  const presetActive = (days: number) =>
    days === 0 ? allTime : !allTime && endDate === today && startDate === addDays(today, -(days - 1));
  const choosePreset = (days: number) => {
    if (days === 0) {
      setStartDate("");
      setEndDate("");
    } else {
      setStartDate(addDays(today, -(days - 1)));
      setEndDate(today);
    }
  };

  const rangeLabel = allTime ? "All time" : startDate === endDate ? nice(startDate) : `${nice(startDate)} – ${nice(endDate)}`;
  const compareLabel = span === 1 ? "vs previous day" : `vs previous ${span} days`;
  const visibleClasses = showAllClasses ? classes : classes.slice(0, 8);

  const filters = (
    <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Date range">
        {PRESETS.map((p) => (
          <button
            key={p.key}
            type="button"
            onClick={() => choosePreset(p.days)}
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
        <label className="sr-only" htmlFor="att-start">
          Start date
        </label>
        <input
          id="att-start"
          type="date"
          value={startDate}
          max={endDate || today}
          onChange={(e) => {
            setStartDate(e.target.value);
            if (!endDate) setEndDate(e.target.value);
          }}
          className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-slate-700 focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15"
        />
        <span className="text-slate-400" aria-hidden="true">
          to
        </span>
        <label className="sr-only" htmlFor="att-end">
          End date
        </label>
        <input
          id="att-end"
          type="date"
          value={endDate}
          min={startDate || undefined}
          max={today}
          onChange={(e) => {
            setEndDate(e.target.value);
            if (!startDate) setStartDate(e.target.value);
          }}
          className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-slate-700 focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15"
        />
      </div>
    </div>
  );

  const table = (
    <DataTable
      columns={["Class", "Present", "Late", "Absent", "Attendance"]}
      rows={classes.map((c) => [c.name, c.present, c.late, c.absent, `${c.rate}%`])}
    />
  );

  return (
    <ChartCard title={title} subtitle={`Attendance marked across your classes · ${rangeLabel}`} table={total > 0 ? table : undefined}>
      {filters}
      {loading ? (
        <div className="h-64 animate-pulse rounded-xl bg-slate-50" aria-label="Loading attendance" />
      ) : total === 0 ? (
        <ChartEmpty>No attendance has been marked for {allTime ? "this school yet" : rangeLabel.toLowerCase() === "today" ? "today" : "this period"}.</ChartEmpty>
      ) : (
        <div className={`transition-opacity ${refreshing ? "opacity-60" : "opacity-100"}`}>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Figure
              emphasis
              icon={CalendarCheck}
              label="Attendance rate"
              value={rate}
              suffix="%"
              delta={delta !== null ? <Delta value={delta} suffix=" pts" label={compareLabel} /> : undefined}
              note={allTime ? "Present and late, all time" : delta === null ? "No earlier records to compare with" : "Present and late"}
            />
            <Figure icon={CheckCircle2} label="Present" value={totals.present.toLocaleString()} note={share(totals.present)} />
            <Figure icon={Clock} label="Late" value={totals.late.toLocaleString()} note={share(totals.late)} />
            <Figure icon={XCircle} label="Absent" value={totals.absent.toLocaleString()} note={share(totals.absent)} />
          </div>

          <div className="mt-6">
            <h4 className="mb-3 text-sm font-semibold text-slate-700">
              {total.toLocaleString()} attendance record{total === 1 ? "" : "s"}
            </h4>
            <SegmentedBar label="Attendance split" segments={segments} />
            <Legend items={segments} />
          </div>

          <div className="mt-7">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h4 className="text-sm font-semibold text-slate-700">By class</h4>
              <p className="text-xs text-slate-500">Lowest attendance first</p>
            </div>
            <ul className="divide-y divide-slate-100">
              {visibleClasses.map((c) => (
                <li
                  key={c.name}
                  className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1.5 py-2.5 sm:grid-cols-[minmax(8rem,12rem)_1fr_auto] [grid-template-areas:'name_value'_'bar_bar'] sm:[grid-template-areas:'name_bar_value']"
                >
                  <span className="truncate text-sm font-medium text-kc-ink [grid-area:name]" title={c.name}>
                    {c.name}
                  </span>
                  <div className="[grid-area:bar]">
                  <SegmentedBar
                    variant="thin"
                    label={`${c.name} attendance`}
                    segments={[
                      { key: "present", label: "Present", value: c.present, color: STATUS.good },
                      { key: "late", label: "Late", value: c.late, color: STATUS.warning },
                      { key: "absent", label: "Absent", value: c.absent, color: STATUS.critical },
                    ]}
                  />
                  </div>
                  <span className="min-w-[7.5rem] text-right text-sm tabular-nums [grid-area:value]">
                    <span className="font-semibold text-kc-ink">{c.rate}%</span>
                    <span className="ml-1.5 text-xs text-slate-500">
                      {c.present + c.late}/{c.total}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
            {classes.length > 8 && (
              <button type="button" onClick={() => setShowAllClasses((v) => !v)} className="mt-2 text-sm font-semibold text-kc-navy hover:underline">
                {showAllClasses ? "Show fewer classes" : `Show all ${classes.length} classes`}
              </button>
            )}
          </div>
        </div>
      )}
    </ChartCard>
  );
}
