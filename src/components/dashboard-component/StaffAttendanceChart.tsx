"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, Clock3, LogIn, LogOut, UserCheck } from "lucide-react";
import { ACCENT, ChartCard, ChartEmpty, DataTable, Figure, Legend, SegmentedBar, STATUS, type Segment } from "./charts/kit";
import { cachedFetch } from "@/utils/clientCache";

/**
 * Staff sign-in and sign-out for school leaders and admins, from the staff register.
 * A school day that is over with no record counts as absent (the same rule as the register);
 * today only counts staff who haven't signed in yet as "not in yet".
 */

type Staff = { id: string; name: string; role: string };
type Rec = { user: string; day: string; status: "present" | "late" | "away"; signInAt: string | null; signOutAt: string | null; minutes: number | null };
type Register = {
  settings: { timezone: string; startTime: string; graceMinutes: number };
  today: string;
  trackingFrom: string;
  from: string;
  to: string;
  schoolDays: string[];
  staff: Staff[];
  records: Rec[];
};
type DayState = "onTime" | "late" | "away" | "absent" | "notYet";
type Tally = Record<DayState, number>;

const STATES: { key: DayState; label: string; color: string; textColor?: string }[] = [
  { key: "onTime", label: "On time", color: STATUS.good },
  { key: "late", label: "Late", color: STATUS.warning, textColor: "#0b0b0b" },
  { key: "away", label: "Away (excused)", color: ACCENT },
  { key: "absent", label: "Absent", color: STATUS.critical },
  { key: "notYet", label: "Not in yet", color: "#cbd5e1", textColor: "#0b0b0b" },
];
const empty = (): Tally => ({ onTime: 0, late: 0, away: 0, absent: 0, notYet: 0 });
const segmentsOf = (t: Tally): Segment[] => STATES.map((s) => ({ ...s, value: t[s.key] }));

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + n);
  return ymd(d);
};
const nice = (iso: string, withYear = true) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { weekday: withYear ? undefined : "short", day: "numeric", month: "short", year: withYear ? "numeric" : undefined });
const roleName = (role: string) => role.charAt(0).toUpperCase() + role.slice(1).replace(/-/g, " ");
const hours = (mins: number) => {
  const h = Math.floor(mins / 60);
  const m = Math.round(mins % 60);
  return h ? `${h}h ${String(m).padStart(2, "0")}m` : `${m}m`;
};

const PRESETS = [
  { key: "today", label: "Today", days: 1 },
  { key: "7", label: "Last 7 days", days: 7 },
  { key: "30", label: "Last 30 days", days: 30 },
] as const;

export default function StaffAttendanceChart({ schoolId = null }: { schoolId?: string | null }) {
  const localToday = ymd(new Date());
  const [days, setDays] = useState<number>(1);
  const [data, setData] = useState<Register | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [showAll, setShowAll] = useState(false);
  // Opens on today, or on the last week when today isn't a school day (weekends, holidays)
  const chosen = useRef(false);

  useEffect(() => {
    const sid = schoolId || localStorage.getItem("activeSchoolId") || localStorage.getItem("schoolId");
    if (!sid) {
      setHidden(true);
      return;
    }
    let cancelled = false;
    (async () => {
      setRefreshing(true);
      try {
        const qs = new URLSearchParams({ schoolId: sid, from: addDays(localToday, -(days - 1)), to: localToday });
        const res = await cachedFetch(`/api/staff-attendance?${qs}`);
        // Not a leader here, or staff attendance is switched off for the school: show nothing
        if (res.status === 401 || res.status === 403) {
          if (!cancelled) setHidden(true);
          return;
        }
        const d = await res.json().catch(() => null);
        if (cancelled || !res.ok || !d?.success) return;
        if (!chosen.current && days === 1 && d.schoolDays.length === 0) {
          chosen.current = true;
          setDays(7);
          return;
        }
        chosen.current = true;
        setData(d);
      } catch (error) {
        console.error("Fetch staff attendance error:", error);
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
  }, [schoolId, days, localToday]);

  const view = useMemo(() => {
    if (!data) return null;
    const tz = data.settings.timezone;
    const timeOf = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", timeZone: tz });
    // Minutes after local midnight in the school's time zone, for averaging sign-in times
    const minuteOf = (iso: string) => {
      const [h, m] = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: tz }).format(new Date(iso)).split(":").map(Number);
      return h * 60 + m;
    };
    const clock = (mins: number) => {
      const d = new Date(2000, 0, 1, Math.floor(mins / 60), Math.round(mins % 60));
      return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    };

    const byKey = new Map(data.records.map((r) => [`${r.user}|${r.day}`, r]));
    const counted = data.schoolDays.filter((d) => d >= data.trackingFrom && d <= data.today);
    const stateOf = (r: Rec | undefined, day: string): DayState =>
      r ? (r.status === "away" ? "away" : r.status === "late" ? "late" : "onTime") : day < data.today ? "absent" : "notYet";

    const total = empty();
    const perDay = counted.map((day) => {
      const t = empty();
      const ins: number[] = [];
      for (const s of data.staff) {
        const r = byKey.get(`${s.id}|${day}`);
        const st = stateOf(r, day);
        t[st]++;
        total[st]++;
        if (r?.signInAt && st !== "away") ins.push(minuteOf(r.signInAt));
      }
      return { day, t, in: t.onTime + t.late, avgIn: ins.length ? ins.reduce((a, b) => a + b, 0) / ins.length : null };
    });

    const perStaff = data.staff.map((s) => {
      const t = empty();
      const ins: number[] = [];
      let signedOut = 0;
      let minutes = 0;
      let todayRec: Rec | undefined;
      for (const day of counted) {
        const r = byKey.get(`${s.id}|${day}`);
        t[stateOf(r, day)]++;
        if (day === data.today) todayRec = r;
        if (r && r.status !== "away") {
          if (r.signInAt) ins.push(minuteOf(r.signInAt));
          if (r.signOutAt) signedOut++;
          minutes += r.minutes ?? 0;
        }
      }
      const inDays = t.onTime + t.late;
      const expected = inDays + t.away + t.absent;
      return {
        ...s,
        t,
        inDays,
        signedOut,
        rate: expected ? Math.round((inDays / expected) * 100) : null,
        avgIn: ins.length ? clock(ins.reduce((a, b) => a + b, 0) / ins.length) : "—",
        avgHours: signedOut ? hours(minutes / signedOut) : "—",
        todayRec,
      };
    });

    // Sign-out: of the days staff signed in, how many were signed out (today's may still be on site)
    const inRecs = data.records.filter((r) => r.status !== "away" && r.signInAt && counted.includes(r.day));
    const out = inRecs.filter((r) => r.signOutAt);
    const stillIn = inRecs.filter((r) => !r.signOutAt && r.day === data.today).length;
    const forgot = inRecs.filter((r) => !r.signOutAt && r.day < data.today).length;
    const withTime = out.filter((r) => r.minutes != null);
    const avgOnSite = withTime.length ? hours(withTime.reduce((a, r) => a + (r.minutes ?? 0), 0) / withTime.length) : null;
    const avgIn = inRecs.length ? clock(inRecs.reduce((a, r) => a + minuteOf(r.signInAt!), 0) / inRecs.length) : null;

    const inCount = total.onTime + total.late;
    const expected = inCount + total.away + total.absent;
    return {
      timeOf,
      total,
      perDay: perDay.reverse(),
      perStaff,
      counted,
      inCount,
      expected,
      rate: expected ? Math.round((inCount / expected) * 100) : null,
      onTimeShare: inCount ? Math.round((total.onTime / inCount) * 100) : null,
      out: out.length,
      inRecs: inRecs.length,
      stillIn,
      forgot,
      avgOnSite,
      avgIn,
    };
  }, [data]);

  if (hidden) return null;

  const isToday = days === 1;
  const rangeLabel = isToday ? "Today" : data ? `${nice(data.from)} – ${nice(data.to)}` : "";
  const startLabel = data ? `Sign-in from ${data.settings.startTime}, late after ${data.settings.graceMinutes} minutes` : "";

  const filters = (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Date range">
        {PRESETS.map((p) => (
          <button
            key={p.key}
            type="button"
            onClick={() => {
              chosen.current = true;
              setDays(p.days);
            }}
            aria-pressed={days === p.days}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
              days === p.days ? "bg-kc-navy text-white" : "border border-slate-200 bg-white text-slate-600 hover:border-kc-navy/30 hover:text-kc-navy"
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>
      <Link href="/dashboard/staff-attendance" className="inline-flex items-center gap-1 text-sm font-semibold text-kc-navy hover:underline">
        Open staff register <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </Link>
    </div>
  );

  // Today: who is in, with their times. Longer ranges: each person's record over the period.
  const staffRows = view
    ? isToday
      ? [...view.perStaff].sort((a, b) => {
          const order: DayState[] = ["notYet", "absent", "late", "away", "onTime"];
          const sa = order.findIndex((k) => a.t[k] > 0);
          const sb = order.findIndex((k) => b.t[k] > 0);
          return sa - sb || a.name.localeCompare(b.name);
        })
      : [...view.perStaff].sort((a, b) => (a.rate ?? 101) - (b.rate ?? 101) || a.name.localeCompare(b.name))
    : [];
  const visibleStaff = showAll ? staffRows : staffRows.slice(0, 8);

  const table = view ? (
    <DataTable
      columns={isToday ? ["Staff", "Role", "Status", "Signed in", "Signed out"] : ["Staff", "Role", "On time", "Late", "Away", "Absent", "Signed out", "Average sign-in", "Attendance"]}
      rows={staffRows.map((s) =>
        isToday
          ? [
              s.name,
              roleName(s.role),
              STATES.find((x) => s.t[x.key] > 0)?.label ?? "—",
              s.todayRec?.signInAt ? view.timeOf(s.todayRec.signInAt) : "—",
              s.todayRec?.signOutAt ? view.timeOf(s.todayRec.signOutAt) : "—",
            ]
          : [s.name, roleName(s.role), s.t.onTime, s.t.late, s.t.away, s.t.absent, `${s.signedOut}/${s.inDays}`, s.avgIn, s.rate == null ? "—" : `${s.rate}%`]
      )}
    />
  ) : undefined;

  const nothingYet = view && (view.counted.length === 0 || data?.staff.length === 0);

  return (
    <ChartCard
      title="Staff sign-in & sign-out"
      subtitle={[rangeLabel, startLabel].filter(Boolean).join(" · ")}
      table={view && !nothingYet ? table : undefined}
    >
      {filters}
      {loading || !view ? (
        <div className="h-64 animate-pulse rounded-xl bg-slate-50" aria-label="Loading staff attendance" />
      ) : nothingYet ? (
        <ChartEmpty>
          {data?.staff.length === 0
            ? "No staff are linked to this school yet."
            : isToday
              ? "Today isn't a school day."
              : "No staff sign-ins in this period yet. Days before the first sign-in aren't counted."}
        </ChartEmpty>
      ) : (
        <div className={`transition-opacity ${refreshing ? "opacity-60" : "opacity-100"}`}>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Figure
              emphasis
              icon={UserCheck}
              label={isToday ? "Signed in today" : "Attendance rate"}
              value={isToday ? view.inCount : view.rate ?? "—"}
              suffix={isToday ? `/ ${data!.staff.length}` : view.rate == null ? undefined : "%"}
              note={isToday ? `${view.total.notYet} not in yet · ${view.total.away} away` : `${view.inCount} of ${view.expected} staff-days signed in`}
            />
            <Figure
              icon={Clock3}
              label="On time"
              value={view.onTimeShare ?? "—"}
              suffix={view.onTimeShare == null ? undefined : "%"}
              note={view.inCount ? `${view.total.late} late arrival${view.total.late === 1 ? "" : "s"}` : "Nobody has signed in yet"}
            />
            <Figure icon={LogIn} label="Average sign-in" value={view.avgIn ?? "—"} note={`School starts ${data!.settings.startTime}`} />
            <Figure
              icon={LogOut}
              label="Signed out"
              value={view.out}
              suffix={`/ ${view.inRecs}`}
              note={
                [view.stillIn ? `${view.stillIn} still on site` : "", view.forgot ? `${view.forgot} didn't sign out` : "", view.avgOnSite ? `${view.avgOnSite} on site on average` : ""]
                  .filter(Boolean)
                  .join(" · ") || "No sign-outs yet"
              }
            />
          </div>

          <div className="mt-6">
            <h4 className="mb-3 text-sm font-semibold text-slate-700">
              {isToday ? `${data!.staff.length} staff today` : `${view.expected + view.total.notYet} staff-days over ${view.counted.length} school day${view.counted.length === 1 ? "" : "s"}`}
            </h4>
            <SegmentedBar label="Staff attendance split" segments={segmentsOf(view.total)} />
            <Legend items={segmentsOf(view.total).filter((s) => s.value > 0)} />
          </div>

          {!isToday && view.perDay.length > 1 && (
            <div className="mt-7">
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                <h4 className="text-sm font-semibold text-slate-700">By day</h4>
                <p className="text-xs text-slate-500">Most recent first</p>
              </div>
              <ul className="divide-y divide-slate-100">
                {view.perDay.map((d) => (
                  <li
                    key={d.day}
                    className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1.5 py-2.5 sm:grid-cols-[minmax(7rem,9rem)_1fr_auto] [grid-template-areas:'name_value'_'bar_bar'] sm:[grid-template-areas:'name_bar_value']"
                  >
                    <span className="text-sm font-medium text-kc-ink [grid-area:name]">{nice(d.day, false)}</span>
                    <div className="[grid-area:bar]">
                      <SegmentedBar variant="thin" label={`${nice(d.day)} staff attendance`} segments={segmentsOf(d.t)} />
                    </div>
                    <span className="min-w-[9rem] text-right text-sm tabular-nums [grid-area:value]">
                      <span className="font-semibold text-kc-ink">
                        {d.in}/{data!.staff.length}
                      </span>
                      <span className="ml-1.5 text-xs text-slate-500">{d.t.late ? `${d.t.late} late` : "in"}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-7">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h4 className="text-sm font-semibold text-slate-700">{isToday ? "Who's in" : "By staff member"}</h4>
              <p className="text-xs text-slate-500">{isToday ? "Not in yet first" : "Lowest attendance first"}</p>
            </div>
            <ul className="divide-y divide-slate-100">
              {visibleStaff.map((s) => {
                const state = STATES.find((x) => s.t[x.key] > 0) ?? STATES[4];
                return isToday ? (
                  <li key={s.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5">
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-kc-ink">{s.name}</span>
                      <span className="block text-xs text-slate-500">{roleName(s.role)}</span>
                    </span>
                    <span className="flex items-center gap-3 text-sm tabular-nums text-slate-600">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: state.color }} aria-hidden="true" />
                        <span className="font-medium text-kc-ink">{state.label}</span>
                      </span>
                      {s.todayRec?.signInAt && s.todayRec.status !== "away" && (
                        <span>
                          In {view.timeOf(s.todayRec.signInAt)}
                          {s.todayRec.signOutAt ? ` · Out ${view.timeOf(s.todayRec.signOutAt)}` : ""}
                        </span>
                      )}
                    </span>
                  </li>
                ) : (
                  <li
                    key={s.id}
                    className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1.5 py-2.5 sm:grid-cols-[minmax(8rem,12rem)_1fr_auto] [grid-template-areas:'name_value'_'bar_bar'] sm:[grid-template-areas:'name_bar_value']"
                  >
                    <span className="truncate text-sm font-medium text-kc-ink [grid-area:name]" title={s.name}>
                      {s.name}
                    </span>
                    <div className="[grid-area:bar]">
                      <SegmentedBar variant="thin" label={`${s.name} attendance`} segments={segmentsOf(s.t)} />
                    </div>
                    <span className="min-w-[9rem] text-right text-sm tabular-nums [grid-area:value]">
                      <span className="font-semibold text-kc-ink">{s.rate == null ? "—" : `${s.rate}%`}</span>
                      <span className="ml-1.5 text-xs text-slate-500">{s.avgIn === "—" ? "no sign-ins" : `in by ${s.avgIn}`}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
            {staffRows.length > 8 && (
              <button type="button" onClick={() => setShowAll((v) => !v)} className="mt-2 text-sm font-semibold text-kc-navy hover:underline">
                {showAll ? "Show fewer staff" : `Show all ${staffRows.length} staff`}
              </button>
            )}
          </div>
        </div>
      )}
    </ChartCard>
  );
}
