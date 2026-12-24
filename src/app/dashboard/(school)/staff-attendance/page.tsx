"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Hourglass,
  Loader2,
  LocateFixed,
  MapPin,
  Pencil,
  Settings2,
  UserCheck,
  UserX,
  X,
} from "lucide-react";
import toast from "react-hot-toast";
import { EmptyState, PageHeader, SearchInput, StatTile, btn, inputClass } from "@/components/dashboard-ui";

type Status = "present" | "late" | "away";
type Staff = { id: string; name: string; email: string; role: string; avatar?: string };
type Row = {
  user: string;
  day: string;
  status: Status;
  signInAt: string | null;
  signOutAt: string | null;
  minutesLate: number;
  awayReason: string | null;
  note: string;
  source: "self" | "leader";
  distance: number | null;
  minutes: number | null;
};
type Summary = { user: string; present: number; late: number; away: number; absent: number; minutes: number; rate: number | null };
type Settings = {
  startTime: string;
  graceMinutes: number;
  schoolDays: number[];
  timezone: string;
  locationCheck: { enabled: boolean; lat?: number; lng?: number; radius: number };
};
type Data = { settings: Settings; today: string; trackingFrom: string; from: string; to: string; schoolDays: string[]; staff: Staff[]; records: Row[]; summary: Summary[] };
type View = "today" | "week" | "month";

const REASONS = [
  { value: "sick", label: "Sick" },
  { value: "leave", label: "On leave" },
  { value: "official", label: "Official duty" },
  { value: "other", label: "Other" },
];
const reasonLabel = (r?: string | null) => REASONS.find((x) => x.value === r)?.label || "Away";
const ROLE_LABEL: Record<string, string> = { "school-leader": "School leader", "learning-specialist": "Learning specialist", teacher: "Teacher", staff: "Staff", bursar: "Bursar / Accountant" };
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const ZONES = ["Africa/Lagos", "Africa/Accra", "Africa/Nairobi", "Africa/Johannesburg", "Africa/Cairo", "Europe/London", "America/New_York", "Asia/Dubai"];

// ---- dates (days are "YYYY-MM-DD" strings in the school's zone) ----
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const weekdayOf = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();
const mondayOf = (day: string) => addDays(day, -((weekdayOf(day) + 6) % 7));
const monthStart = (day: string) => `${day.slice(0, 8)}01`;
const monthEnd = (day: string) => {
  const d = new Date(Date.parse(`${monthStart(day)}T12:00:00Z`));
  d.setUTCMonth(d.getUTCMonth() + 1, 0);
  return d.toISOString().slice(0, 10);
};
const dayLabel = (day: string, opts: Intl.DateTimeFormatOptions) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { ...opts, timeZone: "UTC" });
const clock = (iso: string | null, tz: string) => (iso ? new Date(iso).toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: tz }) : "");
const hhmm = (iso: string | null, tz: string) => (iso ? new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: tz }) : "");
const hours = (mins: number | null | undefined) => (mins == null ? "" : mins < 60 ? `${mins}m` : `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, "0")}m`);
const lateBy = (m = 0) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ""}`.trim());
const fmt12 = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
};

const CHIP: Record<string, string> = {
  present: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  late: "bg-amber-50 text-amber-800 ring-amber-200",
  away: "bg-slate-100 text-slate-700 ring-slate-200",
  absent: "bg-rose-50 text-rose-700 ring-rose-200",
  none: "bg-white text-slate-500 ring-slate-200",
};
const CELL: Record<string, string> = {
  present: "bg-emerald-500 text-white",
  late: "bg-amber-400 text-kc-ink",
  away: "bg-slate-300 text-slate-700",
  absent: "bg-rose-100 text-rose-700",
  none: "border border-dashed border-slate-200 text-slate-300",
};
const CELL_TEXT: Record<string, string> = { present: "✓", late: "L", away: "A", absent: "✕", none: "" };

function Avatar({ s }: { s: Staff }) {
  const initials = s.name.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase();
  return s.avatar ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={s.avatar} alt="" className="h-9 w-9 shrink-0 rounded-full object-cover" />
  ) : (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-kc-sky text-xs font-bold text-kc-navy" aria-hidden="true">
      {initials}
    </span>
  );
}

export default function StaffAttendancePage() {
  const [schoolId, setSchoolId] = useState<string | null | undefined>(undefined);
  const [view, setView] = useState<View>("today");
  const [anchor, setAnchor] = useState<string | null>(null);
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<{ staff: Staff; day: string; row: Row | null } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // The setup checklist links here with ?settings=1 to open the sign-in rules once the page has loaded
  const [wantSettings, setWantSettings] = useState(false);

  useEffect(() => {
    setSchoolId(localStorage.getItem("activeSchoolId") || localStorage.getItem("schoolId"));
    if (new URLSearchParams(window.location.search).get("settings") === "1") setWantSettings(true);
  }, []);

  useEffect(() => {
    if (wantSettings && data) {
      setSettingsOpen(true);
      setWantSettings(false);
    }
  }, [wantSettings, data]);

  const range = useMemo(() => {
    if (!anchor || view === "today") return null;
    return view === "week" ? { from: mondayOf(anchor), to: addDays(mondayOf(anchor), 6) } : { from: monthStart(anchor), to: monthEnd(anchor) };
  }, [anchor, view]);

  const load = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams({ schoolId });
      if (range) {
        qs.set("from", range.from);
        qs.set("to", range.to);
      }
      const res = await fetch(`/api/staff-attendance?${qs}`);
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.message || "Couldn't load the staff register");
      setData(d);
      setAnchor((a) => a ?? d.today);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load the staff register");
    } finally {
      setLoading(false);
    }
  }, [schoolId, range]);
  useEffect(() => {
    load();
  }, [load]);

  const tz = data?.settings.timezone || "Africa/Lagos";
  const today = data?.today || "";
  const staff = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data?.staff || []).filter((s) => !q || s.name.toLowerCase().includes(q) || s.email.toLowerCase().includes(q));
  }, [data, query]);
  const rowOf = useMemo(() => {
    const m = new Map<string, Row>();
    (data?.records || []).forEach((r) => m.set(`${r.user}|${r.day}`, r));
    return m;
  }, [data]);
  const summaryOf = useMemo(() => new Map((data?.summary || []).map((s) => [s.user, s])), [data]);
  const isSchoolDay = (day: string) => !!data?.settings.schoolDays.includes(weekdayOf(day));
  const stateOf = (userId: string, day: string): string => {
    const r = rowOf.get(`${userId}|${day}`);
    if (r) return r.status;
    return day < today && day >= (data?.trackingFrom || today) && isSchoolDay(day) ? "absent" : "none";
  };

  // Today's tiles
  const todayRows = (data?.staff || []).map((s) => rowOf.get(`${s.id}|${today}`));
  const tiles = {
    present: todayRows.filter((r) => r?.status === "present").length,
    late: todayRows.filter((r) => r?.status === "late").length,
    away: todayRows.filter((r) => r?.status === "away").length,
    notYet: todayRows.filter((r) => !r).length,
  };

  const shift = (n: number) => {
    if (!anchor) return;
    if (view === "week") setAnchor(addDays(anchor, 7 * n));
    else {
      const d = new Date(Date.parse(`${monthStart(anchor)}T12:00:00Z`));
      d.setUTCMonth(d.getUTCMonth() + n);
      setAnchor(d.toISOString().slice(0, 10));
    }
  };
  const canGoForward = range ? range.to < today : false;

  const downloadCsv = () => {
    if (!data) return;
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [["Name", "Role", "Date", "Status", "Signed in", "Signed out", "Hours", "Minutes late", "Away reason", "Note", "Recorded by"].map(esc).join(",")];
    const days = view === "today" ? [today] : data.schoolDays.filter((d) => d <= today);
    for (const s of data.staff) {
      for (const d of days) {
        const r = rowOf.get(`${s.id}|${d}`);
        const st = stateOf(s.id, d);
        if (st === "none" && view !== "today") continue;
        lines.push(
          [
            s.name,
            ROLE_LABEL[s.role] || s.role,
            d,
            st === "none" ? "not signed in" : st,
            clock(r?.signInAt ?? null, tz),
            clock(r?.signOutAt ?? null, tz),
            r?.minutes != null ? (r.minutes / 60).toFixed(2) : "",
            r?.status === "late" ? r.minutesLate : "",
            r?.status === "away" ? reasonLabel(r.awayReason) : "",
            r?.note || "",
            r ? (r.source === "leader" ? "School leader" : "Self") : "",
          ]
            .map(esc)
            .join(",")
        );
      }
    }
    const blob = new Blob([lines.join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `staff-attendance-${data.from}${data.from !== data.to ? `-to-${data.to}` : ""}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  if (schoolId === null) {
    return (
      <div className="mx-auto max-w-7xl">
        <PageHeader eyebrow="School" title="Staff attendance" />
        <EmptyState icon={UserCheck} title="Choose a school first" text="Pick a school from the school switcher at the top of the page to see its staff register." />
      </div>
    );
  }

  const periodLabel =
    view === "today"
      ? today && dayLabel(today, { weekday: "long", day: "numeric", month: "long" })
      : range && (view === "week" ? `${dayLabel(range.from, { day: "numeric", month: "short" })} – ${dayLabel(range.to, { day: "numeric", month: "short", year: "numeric" })}` : dayLabel(range.from, { month: "long", year: "numeric" }));

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        eyebrow="School"
        title="Staff attendance"
        subtitle={data ? `School starts ${fmt12(data.settings.startTime)} · late after ${data.settings.graceMinutes} min${data.settings.locationCheck.enabled ? " · location check on" : ""}` : "Who's in, who's late and who's away"}
        actions={
          <>
            <button type="button" className={btn.secondary} onClick={() => setSettingsOpen(true)} disabled={!data}>
              <Settings2 className="h-4 w-4" aria-hidden="true" /> Sign-in rules
            </button>
            <button type="button" className={btn.primary} onClick={downloadCsv} disabled={!data}>
              <Download className="h-4 w-4" aria-hidden="true" /> Download CSV
            </button>
          </>
        }
      />

      {/* View switcher and period */}
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex rounded-full border border-slate-200 bg-white p-1 shadow-sm" role="tablist" aria-label="Period">
          {(["today", "week", "month"] as View[]).map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              onClick={() => {
                setView(v);
                if (v === "today") setAnchor(today || null);
              }}
              className={`rounded-full px-4 py-1.5 text-sm font-semibold capitalize transition ${view === v ? "bg-kc-navy text-white shadow" : "text-slate-600 hover:text-kc-navy"}`}
            >
              {v}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          {view !== "today" && (
            <button type="button" className={btn.icon} onClick={() => shift(-1)} aria-label={`Previous ${view}`}>
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </button>
          )}
          <p className="min-w-[10rem] text-center font-display text-base font-semibold text-kc-ink">{periodLabel}</p>
          {view !== "today" && (
            <button type="button" className={btn.icon} onClick={() => shift(1)} disabled={!canGoForward} aria-label={`Next ${view}`}>
              <ChevronRight className={`h-5 w-5 ${canGoForward ? "" : "opacity-30"}`} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {error && <p className="mb-4 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}

      {view === "today" && (
        <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
          <StatTile icon={CheckCircle2} label="On time" value={tiles.present} tone="leaf" loading={loading && !data} index={0} />
          <StatTile icon={Clock} label="Late" value={tiles.late} tone="sun" loading={loading && !data} index={1} />
          <StatTile icon={UserX} label="Away" value={tiles.away} tone="slate" loading={loading && !data} index={2} />
          <StatTile icon={Hourglass} label="Not signed in yet" value={tiles.notYet} tone="coral" loading={loading && !data} index={3} />
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-slate-200/70 bg-white shadow-sm">
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="sm:w-72">
            <SearchInput value={query} onChange={setQuery} placeholder="Search staff" label="Search staff" />
          </div>
          {view === "today" && today && !isSchoolDay(today) && data && <p className="text-sm text-slate-500">Today isn&apos;t a school day, so nobody is marked late.</p>}
          {view !== "today" && (
            <ul className="flex flex-wrap gap-3 text-xs text-slate-600" aria-label="Key">
              {(["present", "late", "away", "absent"] as const).map((k) => (
                <li key={k} className="flex items-center gap-1.5">
                  <span className={`flex h-4 w-4 items-center justify-center rounded text-[10px] font-bold ${CELL[k]}`}>{CELL_TEXT[k]}</span>
                  {k === "present" ? "On time" : k === "absent" ? "Not signed in" : k[0].toUpperCase() + k.slice(1)}
                </li>
              ))}
            </ul>
          )}
        </div>

        {loading && !data ? (
          <div className="flex items-center justify-center gap-2 p-12 text-sm text-slate-500">
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> Loading the register…
          </div>
        ) : !data || data.staff.length === 0 ? (
          <div className="p-6">
            <EmptyState icon={UserCheck} title="No staff yet" text="Invite teachers and staff to this school and they'll appear here." />
          </div>
        ) : staff.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500">No staff match “{query}”.</p>
        ) : view === "today" ? (
          <TodayTable staff={staff} today={today} tz={tz} rowOf={rowOf} onEdit={(s, r) => setEditing({ staff: s, day: today, row: r })} />
        ) : (
          <div className={`overflow-x-auto ${loading ? "opacity-60" : ""}`}>
            <table className="w-full min-w-max text-sm">
              <caption className="sr-only">Staff attendance by school day, {periodLabel}</caption>
              <thead>
                <tr className="text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <th scope="col" className="sticky left-0 z-10 bg-white px-4 py-3">
                    Staff
                  </th>
                  {data.schoolDays.map((d) => (
                    <th key={d} scope="col" className={`px-px py-3 text-center font-semibold ${d === today ? "text-kc-navy" : ""}`}>
                      <span className="block text-[10px] font-medium">{WEEKDAYS[weekdayOf(d)].slice(0, view === "month" ? 1 : 3)}</span>
                      {Number(d.slice(8))}
                    </th>
                  ))}
                  <th scope="col" className="px-2 py-3 text-right">
                    Rate
                  </th>
                  <th scope="col" className="px-2 py-3 text-right">
                    Late
                  </th>
                  <th scope="col" className="px-2 py-3 text-right">
                    Away
                  </th>
                  <th scope="col" className="px-2 py-3 text-right">
                    Hours
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {staff.map((s) => {
                  const sum = summaryOf.get(s.id);
                  return (
                    <tr key={s.id} className="hover:bg-slate-50/60">
                      <th scope="row" className="sticky left-0 z-10 bg-white px-4 py-2.5 text-left font-normal">
                        <span className="flex items-center gap-2.5">
                          <Avatar s={s} />
                          <span className="min-w-0">
                            <span className="block max-w-[11rem] truncate font-semibold text-kc-ink">{s.name}</span>
                            <span className="block text-xs text-slate-500">{ROLE_LABEL[s.role] || s.role}</span>
                          </span>
                        </span>
                      </th>
                      {data.schoolDays.map((d) => {
                        const st = stateOf(s.id, d);
                        const r = rowOf.get(`${s.id}|${d}`) || null;
                        const future = d > today;
                        const word = st === "present" ? "on time" : st === "late" ? `late ${lateBy(r?.minutesLate)}` : st === "away" ? `away, ${reasonLabel(r?.awayReason).toLowerCase()}` : st === "absent" ? "not signed in" : future ? "coming up" : "no record";
                        return (
                          <td key={d} className="px-px py-2 text-center">
                            <button
                              type="button"
                              disabled={future}
                              onClick={() => setEditing({ staff: s, day: d, row: r })}
                              title={`${s.name}, ${dayLabel(d, { weekday: "short", day: "numeric", month: "short" })}: ${word}${r?.signInAt ? ` · in ${clock(r.signInAt, tz)}` : ""}${r?.signOutAt ? `, out ${clock(r.signOutAt, tz)}` : ""}`}
                              aria-label={`${s.name}, ${dayLabel(d, { weekday: "long", day: "numeric", month: "long" })}: ${word}. ${future ? "" : "Edit"}`}
                              className={`mx-auto flex ${view === "month" ? "h-6 w-6" : "h-7 w-7"} items-center justify-center rounded-md text-xs font-bold transition ${CELL[future ? "none" : st]} ${future ? "cursor-default opacity-50" : "hover:ring-2 hover:ring-kc-navy/40"}`}
                            >
                              {CELL_TEXT[st]}
                            </button>
                          </td>
                        );
                      })}
                      <td className="px-2 py-2 text-right font-semibold tabular-nums text-kc-ink">{sum?.rate == null ? "–" : `${sum.rate}%`}</td>
                      <td className="px-2 py-2 text-right tabular-nums text-slate-600">{sum?.late ?? 0}</td>
                      <td className="px-2 py-2 text-right tabular-nums text-slate-600">{sum?.away ?? 0}</td>
                      <td className="px-2 py-2 text-right tabular-nums text-slate-600">{sum?.minutes ? hours(sum.minutes) : "–"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {data.schoolDays.length === 0 && <p className="p-6 text-center text-sm text-slate-500">No school days in this period.</p>}
          </div>
        )}
      </div>
      <p className="mt-3 text-xs text-slate-500">
        Rate counts school days signed in out of school days so far, starting from the school&apos;s first staff sign-in. Away days (sick, leave, official duty) aren&apos;t counted as in. Click any day to record or correct it.
      </p>

      {editing && data && schoolId && (
        <RecordModal
          schoolId={schoolId}
          staff={editing.staff}
          day={editing.day}
          row={editing.row}
          tz={tz}
          startTime={data.settings.startTime}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      )}
      {settingsOpen && data && schoolId && (
        <SettingsModal
          schoolId={schoolId}
          settings={data.settings}
          onClose={() => setSettingsOpen(false)}
          onSaved={() => {
            setSettingsOpen(false);
            load();
          }}
        />
      )}
    </div>
  );
}

function TodayTable({ staff, today, tz, rowOf, onEdit }: { staff: Staff[]; today: string; tz: string; rowOf: Map<string, Row>; onEdit: (s: Staff, r: Row | null) => void }) {
  // Not-yet first so leaders see the gaps, then late, away, on time
  const order: Record<string, number> = { none: 0, late: 1, away: 2, present: 3 };
  const list = [...staff].sort((a, b) => order[rowOf.get(`${a.id}|${today}`)?.status || "none"] - order[rowOf.get(`${b.id}|${today}`)?.status || "none"] || a.name.localeCompare(b.name));
  return (
    <ul className="divide-y divide-slate-100">
      {list.map((s) => {
        const r = rowOf.get(`${s.id}|${today}`) || null;
        const st = r?.status || "none";
        const live = r?.signInAt && !r.signOutAt ? Math.round((Date.now() - +new Date(r.signInAt)) / 60000) : null;
        return (
          <li key={s.id} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <Avatar s={s} />
              <div className="min-w-0">
                <p className="truncate font-semibold text-kc-ink">{s.name}</p>
                <p className="text-xs text-slate-500">{ROLE_LABEL[s.role] || s.role}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 pl-12 text-sm sm:pl-0">
              <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${CHIP[st]}`}>
                {st === "present" ? "On time" : st === "late" ? `Late · ${lateBy(r?.minutesLate)}` : st === "away" ? reasonLabel(r?.awayReason) : "Not signed in"}
              </span>
              {r?.signInAt && (
                <span className="tabular-nums text-slate-600">
                  <span className="text-slate-400">In</span> {clock(r.signInAt, tz)}
                  {r.signOutAt && (
                    <>
                      {" "}
                      <span className="text-slate-400">· Out</span> {clock(r.signOutAt, tz)}
                    </>
                  )}
                </span>
              )}
              {r?.signInAt && <span className="tabular-nums text-slate-600">{r.signOutAt ? hours(r.minutes) : `${hours(live)} so far`}</span>}
              {r?.distance != null && (
                <span className="inline-flex items-center gap-1 text-xs text-slate-500" title="Distance from school when signing in">
                  <MapPin className="h-3.5 w-3.5" aria-hidden="true" /> {r.distance} m
                </span>
              )}
              {r?.status === "away" && r.note && <span className="max-w-xs truncate text-slate-500">“{r.note}”</span>}
              {r?.source === "leader" && <span className="text-xs text-slate-400">by a leader</span>}
            </div>
            <button type="button" className={`${btn.ghost} self-start sm:self-auto`} onClick={() => onEdit(s, r)} aria-label={`Record or correct today for ${s.name}`}>
              <Pencil className="h-4 w-4" aria-hidden="true" /> Record
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function Modal({ title, subtitle, icon: Icon, onClose, children, footer }: { title: string; subtitle?: string; icon: typeof UserCheck; onClose: () => void; children: React.ReactNode; footer: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="sa-modal-title">
      <div className="absolute inset-0 bg-kc-ink/50 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <div className="kc-anim-drop relative flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl">
        <div className="flex items-start gap-3 border-b border-slate-100 bg-gradient-to-br from-kc-sky/70 via-white to-kc-cream/60 px-5 py-4">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-kc-navy text-white">
            <Icon className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="sa-modal-title" className="font-display text-lg font-semibold text-kc-ink">
              {title}
            </h2>
            {subtitle && <p className="text-sm text-slate-500">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} className={btn.icon} aria-label="Close">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">{children}</div>
        <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3">{footer}</div>
      </div>
    </div>
  );
}

function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={`rounded-full border px-3.5 py-1.5 text-sm font-medium transition ${value === o.value ? "border-kc-navy bg-kc-navy text-white" : "border-slate-200 text-slate-600 hover:border-kc-navy/30"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function RecordModal({ schoolId, staff, day, row, tz, startTime, onClose, onSaved }: { schoolId: string; staff: Staff; day: string; row: Row | null; tz: string; startTime: string; onClose: () => void; onSaved: () => void }) {
  const [kind, setKind] = useState<"in" | "away" | "clear">(row?.status === "away" ? "away" : "in");
  const [signIn, setSignIn] = useState(hhmm(row?.signInAt ?? null, tz) || startTime);
  const [signOut, setSignOut] = useState(hhmm(row?.signOutAt ?? null, tz));
  const [awayReason, setAwayReason] = useState(row?.awayReason || "sick");
  const [note, setNote] = useState(row?.note || "");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch("/api/staff-attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ schoolId, userId: staff.id, day, kind, signIn, signOut, awayReason, note, reason }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.message || "Couldn't save");
      toast.success(kind === "clear" ? "Record cleared" : "Saved");
      onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save");
    } finally {
      setSaving(false);
    }
  };

  const options: { value: "in" | "away" | "clear"; label: string }[] = [
    { value: "in", label: "Came in" },
    { value: "away", label: "Away" },
  ];
  if (row) options.push({ value: "clear", label: "Clear record" });

  return (
    <Modal
      title={staff.name}
      subtitle={`${dayLabel(day, { weekday: "long", day: "numeric", month: "long" })}${row ? ` · ${row.source === "self" ? "signed by themselves" : "recorded by a leader"}` : ""}`}
      icon={CalendarClock}
      onClose={onClose}
      footer={
        <>
          <button type="button" className={btn.secondary} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={kind === "clear" ? `${btn.primary} !bg-rose-600 hover:!bg-rose-700` : btn.primary} onClick={save} disabled={saving}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {kind === "clear" ? "Clear record" : "Save"}
          </button>
        </>
      }
    >
      <Segmented value={kind} options={options} onChange={(v) => setKind(v as "in" | "away" | "clear")} label="What happened" />
      {kind === "in" && (
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm font-medium text-kc-ink">
            Arrived
            <input type="time" value={signIn} onChange={(e) => setSignIn(e.target.value)} className={`${inputClass} mt-1`} required />
          </label>
          <label className="block text-sm font-medium text-kc-ink">
            Left <span className="font-normal text-slate-400">(optional)</span>
            <input type="time" value={signOut} onChange={(e) => setSignOut(e.target.value)} className={`${inputClass} mt-1`} />
          </label>
          <p className="col-span-2 text-xs text-slate-500">Times are school time. Lateness is worked out from the arrival time.</p>
        </div>
      )}
      {kind === "away" && (
        <>
          <Segmented value={awayReason} options={REASONS} onChange={setAwayReason} label="Reason" />
          <label className="block text-sm font-medium text-kc-ink">
            Note <span className="font-normal text-slate-400">(optional)</span>
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} className={`${inputClass} mt-1`} placeholder="e.g. Approved leave until Friday" />
          </label>
        </>
      )}
      {kind === "clear" && <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">This removes the day&apos;s record. If it was a school day, it will show as not signed in.</p>}
      {row && (
        <label className="block text-sm font-medium text-kc-ink">
          Reason for the change <span className="font-normal text-slate-400">(optional, kept in the history)</span>
          <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} className={`${inputClass} mt-1`} placeholder="e.g. Forgot to sign out" />
        </label>
      )}
    </Modal>
  );
}

function SettingsModal({ schoolId, settings, onClose, onSaved }: { schoolId: string; settings: Settings; onClose: () => void; onSaved: () => void }) {
  const [startTime, setStartTime] = useState(settings.startTime);
  const [grace, setGrace] = useState(String(settings.graceMinutes));
  const [days, setDays] = useState<number[]>(settings.schoolDays);
  const [timezone, setTimezone] = useState(settings.timezone);
  const [enabled, setEnabled] = useState(settings.locationCheck.enabled);
  const [spot, setSpot] = useState<{ lat: number; lng: number } | null>(settings.locationCheck.lat != null && settings.locationCheck.lng != null ? { lat: settings.locationCheck.lat, lng: settings.locationCheck.lng } : null);
  const [radius, setRadius] = useState(settings.locationCheck.radius);
  const [locating, setLocating] = useState(false);
  const [saving, setSaving] = useState(false);
  const zones = ZONES.includes(timezone) ? ZONES : [timezone, ...ZONES];

  const locate = () => {
    if (!("geolocation" in navigator)) return toast.error("This device can't share its location");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setSpot({ lat: Number(p.coords.latitude.toFixed(6)), lng: Number(p.coords.longitude.toFixed(6)) });
        setLocating(false);
        toast.success(`School location set (accurate to about ${Math.round(p.coords.accuracy)} m)`);
      },
      (e) => {
        setLocating(false);
        toast.error(e.code === 1 ? "Location is blocked. Allow it in your browser settings and try again." : "Couldn't get your location. Try again near a window.");
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  };

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch("/api/staff-attendance/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ schoolId, startTime, graceMinutes: Number(grace), schoolDays: days, timezone, locationCheck: { enabled, lat: spot?.lat, lng: spot?.lng, radius } }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.message || "Couldn't save the rules");
      toast.success("Sign-in rules saved");
      onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save the rules");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title="Sign-in rules"
      subtitle="When staff count as late, and where they can sign in"
      icon={Settings2}
      onClose={onClose}
      footer={
        <>
          <button type="button" className={btn.secondary} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={btn.primary} onClick={save} disabled={saving}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Save rules
          </button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <label className="block text-sm font-medium text-kc-ink">
          School starts
          <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className={`${inputClass} mt-1`} />
        </label>
        <label className="block text-sm font-medium text-kc-ink">
          Grace period (minutes)
          <input type="number" min={0} max={120} value={grace} onChange={(e) => setGrace(e.target.value)} className={`${inputClass} mt-1`} />
        </label>
      </div>
      <p className="-mt-2 text-xs text-slate-500">
        Signing in after {startTime ? fmt12(startTime) : "the start time"} plus {grace || 0} minutes counts as late.
      </p>

      <fieldset>
        <legend className="text-sm font-medium text-kc-ink">School days</legend>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {[1, 2, 3, 4, 5, 6, 0].map((d) => {
            const on = days.includes(d);
            return (
              <button
                key={d}
                type="button"
                aria-pressed={on}
                onClick={() => setDays((xs) => (on ? xs.filter((x) => x !== d) : [...xs, d]))}
                className={`h-10 w-12 rounded-xl border text-sm font-semibold transition ${on ? "border-kc-navy bg-kc-navy text-white" : "border-slate-200 text-slate-500 hover:border-kc-navy/30"}`}
              >
                {WEEKDAYS[d]}
              </button>
            );
          })}
        </div>
      </fieldset>

      <label className="block text-sm font-medium text-kc-ink">
        Time zone
        <select value={timezone} onChange={(e) => setTimezone(e.target.value)} className={`${inputClass} mt-1`}>
          {zones.map((z) => (
            <option key={z} value={z}>
              {z.replace("_", " ")}
            </option>
          ))}
        </select>
      </label>

      <div className="rounded-xl border border-slate-200 p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="flex items-center gap-1.5 text-sm font-semibold text-kc-ink">
              <MapPin className="h-4 w-4 text-kc-navy" aria-hidden="true" /> Check staff are at school
            </p>
            <p className="mt-0.5 text-xs text-slate-500">Staff can only sign in when their phone is near the school. Signing out is never blocked.</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label="Check staff are at school"
            onClick={() => setEnabled((v) => !v)}
            className={`relative h-6 w-11 shrink-0 rounded-full transition ${enabled ? "bg-kc-navy" : "bg-slate-300"}`}
          >
            <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${enabled ? "left-[22px]" : "left-0.5"}`} />
          </button>
        </div>
        {enabled && (
          <div className="mt-4 space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" className={btn.secondary} onClick={locate} disabled={locating}>
                {locating ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <LocateFixed className="h-4 w-4" aria-hidden="true" />}
                {spot ? "Update to my location" : "Use my location"}
              </button>
              <span className="text-xs text-slate-500">{spot ? `Set: ${spot.lat.toFixed(5)}, ${spot.lng.toFixed(5)}` : "Do this while you're standing at school."}</span>
            </div>
            <label className="block text-sm font-medium text-kc-ink">
              Allowed distance: <span className="tabular-nums">{radius} m</span>
              <input type="range" min={50} max={1000} step={25} value={radius} onChange={(e) => setRadius(Number(e.target.value))} className="mt-2 w-full accent-kc-navy" />
            </label>
          </div>
        )}
      </div>
    </Modal>
  );
}
