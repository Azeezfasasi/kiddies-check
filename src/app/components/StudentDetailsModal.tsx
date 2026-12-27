"use client";

import { useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import {
  ArrowLeft,
  Award,
  BookOpen,
  Cake,
  CalendarCheck,
  ChevronRight,
  ClipboardList,
  GraduationCap,
  Hash,
  HeartPulse,
  Loader2,
  Mail,
  Phone,
  School,
  Sparkles,
  TrendingUp,
  UserRound,
  X,
} from "lucide-react";
import toast from "react-hot-toast";
import { btn } from "@/components/dashboard-ui";
import { ChartCard, ChartEmpty, DataTable, Legend, SegmentedBar, STATUS, TRACK, type Segment } from "@/components/dashboard-component/charts/kit";
import { ASSESSMENT_TYPES } from "@/utils/assessmentScoring";
import StudentNotebookGallery from "./StudentNotebookGallery";
import { useHealthFlags } from "@/components/health/HealthBadge";
import HealthRecordModal from "@/components/health/HealthRecordModal";

type Perf = { subject: string; average: number; count: number; grade: string; remark: string };
type Recent = { _id: string; subject: string; type: string; score: number; maxScore: number; percentage: number; grade: string; date: string };
type Profile = {
  student: {
    firstName: string;
    lastName: string;
    email?: string;
    phone?: string;
    enrollmentNo?: string;
    dateOfBirth?: string;
    gender?: string;
    picture?: string;
    schoolType?: string;
    class?: { name?: string; section?: string };
    school?: { name?: string };
  };
  performance: Perf[];
  stats: {
    average: number | null;
    averageGrade: string | null;
    best: { subject: string; average: number; grade: string } | null;
    weakest: { subject: string; average: number; grade: string } | null;
    totalSubjects: number;
    totalAssessments: number;
    attendanceRate: number | null;
  };
  gradeDistribution: { grade: string; remark: string; min: number; count: number }[];
  attendance: { present: number; late: number; absent: number; marked: number; days?: { date: string; status: string }[] };
  recent: Recent[];
};
type SubjectDetail = {
  subjectName: string;
  description: string;
  average: number | null;
  grade: string | null;
  remark: string | null;
  count: number;
  highest: number | null;
  lowest: number | null;
  byType: { type: string; label: string; count: number; average: number | null }[];
  trend: { date: string; percentage: number }[];
  assessments: { _id: string; type: string; score: number; maxScore: number; percentage: number; grade: string; date: string; remarks: string }[];
};

const typeLabel = (t: string) => ASSESSMENT_TYPES.find((x) => x.value === t)?.label || t;
const fmtDate = (d?: string) => (d ? new Date(d).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "");
const fmtPct = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)}%`;

/** Colour for a percentage: green for strong, through blue and amber, to red. */
function pctColor(p: number) {
  if (p >= 70) return STATUS.good;
  if (p >= 60) return "#257de0";
  if (p >= 50) return "#f2a600";
  if (p >= 40) return "#f47230";
  return STATUS.critical;
}
// Grade bands from best to lowest
const GRADE_RAMP = ["#067a19", "#0aac23", "#5cc463", "#257de0", "#6aa6ec", "#f2a600", "#f47230", "#e5533f", "#dc3c3d", "#a82a2b", "#7f1d1d", "#5b1414"];
// Spread a scale of n grades across the first nine colours (longer scales use the rest)
const gradeColor = (i: number, n: number) => (n <= 9 ? GRADE_RAMP[Math.round((i * 8) / Math.max(1, n - 1))] : GRADE_RAMP[Math.min(i, GRADE_RAMP.length - 1)]);

function ageFrom(dob?: string) {
  if (!dob) return null;
  const b = new Date(dob);
  if (Number.isNaN(b.getTime())) return null;
  const t = new Date();
  let age = t.getFullYear() - b.getFullYear();
  if (t.getMonth() < b.getMonth() || (t.getMonth() === b.getMonth() && t.getDate() < b.getDate())) age--;
  return age >= 0 && age < 120 ? age : null;
}

// Best subjects first; the rest behind "Show all"
const SUBJECTS_SHOWN = 8;

const SCHOOL_TYPES: Record<string, string> = { "my-childs-school": "My Child's School", "home-school": "Home School" };

/** focus "attendance": opened from an absence alert, so the attendance card is scrolled into view. */
export default function StudentDetailsModal({ studentId, schoolId, userId, onClose, focus = "" }: { studentId: string; schoolId: string; userId: string; onClose: () => void; focus?: string }) {
  const [data, setData] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [subject, setSubject] = useState<Perf | null>(null);
  const [detail, setDetail] = useState<SubjectDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [photoBroken, setPhotoBroken] = useState(false);
  const [allSubjects, setAllSubjects] = useState(false);
  // The health record, for people who can see it (staff who teach the pupil, leaders, the parent)
  const health = useHealthFlags({ schoolId, studentId });
  const [healthOpen, setHealthOpen] = useState(false);

  useEffect(() => {
    if (!studentId || !schoolId) return;
    let live = true;
    setLoading(true);
    fetch(`/api/teacher/students/${studentId}/stats?schoolId=${schoolId}`, { headers: { "x-user-id": userId || "" } })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || "Couldn't load this student's profile");
        if (live) setData(d);
      })
      .catch((e) => {
        toast.error(e.message);
        onClose();
      })
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once per student
  }, [studentId, schoolId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || healthOpen) return;
      if (subject) setSubject(null);
      else onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [subject, onClose, healthOpen]);

  const openSubject = async (p: Perf) => {
    setSubject(p);
    setDetail(null);
    setDetailLoading(true);
    try {
      const r = await fetch(`/api/teacher/students/${studentId}/subject-details?subject=${encodeURIComponent(p.subject)}&schoolId=${schoolId}`, { headers: { "x-user-id": userId || "" } });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "Couldn't load this subject");
      setDetail(d);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't load this subject");
      setSubject(null);
    } finally {
      setDetailLoading(false);
    }
  };

  const s = data?.student;
  const name = s ? `${s.firstName} ${s.lastName}`.trim() : "";
  const initials = s ? `${s.firstName?.[0] || ""}${s.lastName?.[0] || ""}`.toUpperCase() : "";
  const age = ageFrom(s?.dateOfBirth);
  const className = s?.class?.name ? `${s.class.name}${s.class.section ? ` · ${s.class.section}` : ""}` : null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={name ? `${name}'s profile` : "Student profile"}>
      <div className="kc-anim-fade absolute inset-0 bg-kc-ink/50 backdrop-blur-[2px]" onClick={onClose} />
      <div className="kc-anim-drop relative flex max-h-[94vh] w-full max-w-4xl flex-col overflow-hidden rounded-t-2xl bg-slate-50 shadow-2xl sm:rounded-2xl">
        {loading || !data || !s ? (
          <div className="flex h-72 flex-col items-center justify-center gap-3 bg-white text-sm text-slate-500">
            <Loader2 className="h-7 w-7 animate-spin text-kc-navy" aria-hidden="true" />
            Loading profile…
          </div>
        ) : (
          <>
            {/* Hero */}
            <div className="relative shrink-0 overflow-hidden bg-gradient-to-br from-kc-navy via-[#24479f] to-[#2f6fd6] px-5 pb-5 pt-5 text-white sm:px-7 sm:pt-6">
              <span className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-white/10" aria-hidden="true" />
              <span className="pointer-events-none absolute -bottom-24 right-24 h-48 w-48 rounded-full bg-kc-sun/20 blur-2xl" aria-hidden="true" />
              <div className="relative flex items-start gap-4 sm:gap-5">
                <div className="h-20 w-20 shrink-0 overflow-hidden rounded-full bg-white/15 ring-4 ring-white/30 sm:h-24 sm:w-24">
                  {s.picture && !photoBroken ? (
                    // eslint-disable-next-line @next/next/no-img-element -- uploaded photo URL
                    <img src={s.picture} alt="" className="h-full w-full object-cover" onError={() => setPhotoBroken(true)} />
                  ) : (
                    <span className="flex h-full w-full items-center justify-center font-display text-3xl font-semibold">{initials || <UserRound className="h-9 w-9" aria-hidden="true" />}</span>
                  )}
                </div>
                <div className="min-w-0 flex-1 pt-1">
                  <p className="text-xs font-semibold uppercase tracking-[0.18em] text-white/70">Student profile</p>
                  <h2 className="mt-0.5 truncate font-display text-2xl font-semibold sm:text-3xl">{name}</h2>
                  <div className="mt-2.5 flex flex-wrap gap-1.5 text-xs font-medium">
                    {className && <HeroChip icon={GraduationCap}>{className}</HeroChip>}
                    {s.enrollmentNo && <HeroChip icon={Hash}>{s.enrollmentNo}</HeroChip>}
                    {s.gender && <HeroChip icon={UserRound}>{s.gender[0].toUpperCase() + s.gender.slice(1)}</HeroChip>}
                    {age !== null && <HeroChip icon={Cake}>{age} {age === 1 ? "year" : "years"}</HeroChip>}
                    {health.visible && <HealthChip level={health.flags[studentId]?.level} highlights={health.flags[studentId]?.highlights} onClick={() => setHealthOpen(true)} />}
                  </div>
                </div>
                <button type="button" onClick={onClose} className="rounded-full p-2 text-white/80 transition hover:bg-white/15 hover:text-white" aria-label="Close">
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto">
              {subject ? (
                <SubjectView perf={subject} detail={detail} loading={detailLoading} onBack={() => setSubject(null)} />
              ) : (
                <div className="space-y-5 p-4 sm:p-6">
                  {/* Headline figures */}
                  <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                    <Tile
                      icon={TrendingUp}
                      label="Average"
                      value={data.stats.average === null ? "—" : fmtPct(data.stats.average)}
                      note={data.stats.average === null ? "No assessments yet" : `Grade ${data.stats.averageGrade} · ${data.stats.totalAssessments} assessment${data.stats.totalAssessments === 1 ? "" : "s"}`}
                      tone={data.stats.average === null ? undefined : pctColor(data.stats.average)}
                    />
                    <Tile icon={Award} label="Strongest subject" value={data.stats.best ? fmtPct(data.stats.best.average) : "—"} note={data.stats.best ? `${data.stats.best.subject} · ${data.stats.best.grade}` : "Shows once scored"} tone={data.stats.best ? STATUS.good : undefined} />
                    <Tile
                      icon={Sparkles}
                      label="Needs most support"
                      value={data.stats.weakest ? fmtPct(data.stats.weakest.average) : "—"}
                      note={data.stats.weakest ? `${data.stats.weakest.subject} · ${data.stats.weakest.grade}` : "Needs two or more subjects"}
                      tone={data.stats.weakest ? pctColor(data.stats.weakest.average) : undefined}
                    />
                    <Tile
                      icon={CalendarCheck}
                      label="Attendance"
                      value={data.stats.attendanceRate === null ? "—" : `${data.stats.attendanceRate}%`}
                      note={data.attendance.marked ? `${data.attendance.marked} day${data.attendance.marked === 1 ? "" : "s"} marked` : "Not marked yet"}
                      tone={data.stats.attendanceRate === null ? undefined : data.stats.attendanceRate >= 90 ? STATUS.good : data.stats.attendanceRate >= 75 ? "#f2a600" : STATUS.critical}
                    />
                  </div>

                  <div className="grid items-start gap-5 lg:grid-cols-5">
                    {/* Subjects */}
                    <div className="lg:col-span-3">
                      <ChartCard
                        title="Subjects"
                        subtitle={data.performance.length ? "Average across all assessments. Tap a subject for details." : undefined}
                        table={
                          data.performance.length ? (
                            <DataTable columns={["Subject", "Average", "Grade", "Assessments"]} rows={data.performance.map((p) => [p.subject, fmtPct(p.average), p.grade, p.count])} />
                          ) : undefined
                        }
                      >
                        {data.performance.length ? (
                          <ul className="-mx-2 space-y-1">
                            {(allSubjects ? data.performance : data.performance.slice(0, SUBJECTS_SHOWN)).map((p) => (
                              <li key={p.subject}>
                                <button type="button" onClick={() => openSubject(p)} className="group grid w-full grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1.5 rounded-xl px-2 py-2 text-left transition hover:bg-kc-sky/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-kc-navy/30">
                                  <span className="min-w-0 truncate text-sm font-medium text-kc-ink">{p.subject}</span>
                                  <span className="flex items-center gap-2 text-sm">
                                    <span className="tabular-nums font-semibold text-kc-ink">{fmtPct(p.average)}</span>
                                    <GradePill grade={p.grade} pct={p.average} />
                                    <ChevronRight className="h-4 w-4 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-kc-navy" aria-hidden="true" />
                                  </span>
                                  <span className="relative col-span-2 h-2 rounded-full" style={{ backgroundColor: TRACK }} aria-hidden="true">
                                    <span className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-700" style={{ width: `max(${Math.min(100, p.average)}%, 6px)`, backgroundColor: pctColor(p.average) }} />
                                  </span>
                                </button>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <ChartEmpty>No assessments recorded for {s.firstName} yet.</ChartEmpty>
                        )}
                        {data.performance.length > SUBJECTS_SHOWN && (
                          <button type="button" onClick={() => setAllSubjects((v) => !v)} className="mt-3 w-full rounded-xl border border-dashed border-slate-200 py-2 text-sm font-semibold text-kc-navy transition hover:border-kc-navy/30 hover:bg-kc-sky/40">
                            {allSubjects ? "Show fewer" : `Show all ${data.performance.length} subjects`}
                          </button>
                        )}
                      </ChartCard>
                    </div>

                    {/* About */}
                    <div className="lg:col-span-2">
                      <section className="rounded-2xl border border-slate-200/70 bg-white p-5 shadow-sm sm:p-6">
                        <h3 className="font-display text-lg font-semibold text-kc-ink sm:text-xl">About {s.firstName}</h3>
                        <dl className="mt-4 space-y-3.5">
                          <Detail icon={School} label="School" value={s.school?.name} />
                          <Detail icon={BookOpen} label="School type" value={s.schoolType ? SCHOOL_TYPES[s.schoolType] || s.schoolType : null} />
                          <Detail icon={Cake} label="Date of birth" value={s.dateOfBirth ? fmtDate(s.dateOfBirth) : null} />
                          <Detail icon={Mail} label="Email" value={s.email} href={s.email ? `mailto:${s.email}` : undefined} />
                          <Detail icon={Phone} label="Phone" value={s.phone} href={s.phone ? `tel:${s.phone.replace(/\s/g, "")}` : undefined} />
                        </dl>
                      </section>
                    </div>
                  </div>

                  <div className="grid gap-5 lg:grid-cols-2">
                    <GradesCard rows={data.gradeDistribution} />
                    <AttendanceCard a={data.attendance} focus={focus === "attendance"} />
                  </div>

                  {/* Recent */}
                  <ChartCard title="Recent assessments" subtitle={data.recent.length ? "The latest marks, newest first" : undefined}>
                    {data.recent.length ? (
                      <ul className="divide-y divide-slate-100">
                        {data.recent.map((r) => (
                          <li key={r._id} className="flex items-center gap-3 py-2.5">
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-kc-sky text-kc-navy">
                              <ClipboardList className="h-4 w-4" aria-hidden="true" />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-medium text-kc-ink">{r.subject}</span>
                              <span className="block text-xs text-slate-500">
                                {typeLabel(r.type)} · {fmtDate(r.date)}
                              </span>
                            </span>
                            <span className="text-right text-sm tabular-nums">
                              <span className="font-semibold text-kc-ink">
                                {r.score}/{r.maxScore}
                              </span>
                              <span className="block text-xs text-slate-500">{fmtPct(r.percentage)}</span>
                            </span>
                            <GradePill grade={r.grade} pct={r.percentage} />
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <ChartEmpty>Marks will appear here as teachers record them.</ChartEmpty>
                    )}
                  </ChartCard>

                  <section className="rounded-2xl border border-slate-200/70 bg-white p-5 shadow-sm sm:p-6">
                    <StudentNotebookGallery studentId={studentId} studentName={name} userId={userId} />
                  </section>
                </div>
              )}
            </div>

            {healthOpen && <HealthRecordModal studentId={studentId} onClose={() => setHealthOpen(false)} onSaved={health.reload} />}

            <div className="flex shrink-0 justify-end gap-2 border-t border-slate-200 bg-white px-5 py-3">
              <button type="button" onClick={onClose} className={btn.primary}>
                Close
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** Opens the pupil's health record from the profile; red or amber when there's something to know. */
function HealthChip({ level, highlights = [], onClick }: { level?: string; highlights?: string[]; onClick: () => void }) {
  const label = level === "severe" ? "Severe allergy" : level === "alert" ? "Health needs" : "Health record";
  const tone = level === "severe" ? "bg-red-500 text-white hover:bg-red-600" : level === "alert" ? "bg-amber-300 text-kc-ink hover:bg-amber-200" : "bg-white/15 text-white hover:bg-white/25";
  const tip = highlights.length ? `${label}: ${highlights.join(", ")}` : label;
  return (
    <button type="button" onClick={onClick} title={tip} aria-label={`${tip}. Open health record`} className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-semibold transition ${tone}`}>
      <HeartPulse className="h-3.5 w-3.5" aria-hidden="true" />
      {label}
    </button>
  );
}

// ---------------------------------------------------------------------------------------------

function HeroChip({ icon: Icon, children }: { icon: ComponentType<{ className?: string }>; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 ring-1 ring-white/20 backdrop-blur-sm">
      <Icon className="h-3.5 w-3.5 opacity-80" aria-hidden="true" /> {children}
    </span>
  );
}

function Tile({ icon: Icon, label, value, note, tone }: { icon: ComponentType<{ className?: string }>; label: string; value: string; note: string; tone?: string }) {
  return (
    <div className="relative overflow-hidden rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm">
      <span className="absolute inset-x-0 top-0 h-1" style={{ backgroundColor: tone || "#e2e8f0" }} aria-hidden="true" />
      <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
        <Icon className="h-3.5 w-3.5" aria-hidden="true" /> {label}
      </p>
      <p className="mt-1.5 text-2xl font-semibold tabular-nums tracking-tight text-kc-ink sm:text-3xl">{value}</p>
      <p className="mt-0.5 truncate text-xs text-slate-500" title={note}>
        {note}
      </p>
    </div>
  );
}

function GradePill({ grade, pct }: { grade: string; pct: number }) {
  const c = pctColor(pct);
  return (
    <span className="inline-flex min-w-[2.25rem] justify-center rounded-full px-2 py-0.5 text-xs font-bold" style={{ backgroundColor: `${c}1f`, color: c === "#f2a600" ? "#8a5a00" : c }}>
      {grade}
    </span>
  );
}

function Detail({ icon: Icon, label, value, href }: { icon: ComponentType<{ className?: string }>; label: string; value?: string | null; href?: string }) {
  return (
    <div className="flex items-start gap-3">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
        <Icon className="h-4 w-4" aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <dt className="text-xs text-slate-500">{label}</dt>
        <dd className="truncate text-sm font-medium text-kc-ink">
          {value ? (
            href ? (
              <a href={href} className="hover:text-kc-navy hover:underline">
                {value}
              </a>
            ) : (
              value
            )
          ) : (
            <span className="font-normal text-slate-400">Not added</span>
          )}
        </dd>
      </div>
    </div>
  );
}

function GradesCard({ rows }: { rows: Profile["gradeDistribution"] }) {
  const total = rows.reduce((n, r) => n + r.count, 0);
  const segs: Segment[] = rows.map((r, i) => {
    const color = gradeColor(i, rows.length);
    return { key: r.grade, label: r.grade, value: r.count, color, textColor: color === "#f2a600" || color === "#6aa6ec" || color === "#5cc463" ? "#13224d" : undefined };
  });
  return (
    <ChartCard
      title="Grades"
      subtitle={total ? `${total} assessment${total === 1 ? "" : "s"} on your school's scale` : undefined}
      table={total ? <DataTable columns={["Grade", "Remark", "Assessments"]} rows={rows.map((r) => [r.grade, r.remark || "—", r.count])} /> : undefined}
    >
      {total ? (
        <>
          <SegmentedBar segments={segs} label="Grades" />
          <Legend items={segs.filter((x) => x.value > 0)} withCounts />
        </>
      ) : (
        <ChartEmpty>No grades yet.</ChartEmpty>
      )}
    </ChartCard>
  );
}

const DAY_STATUS: Record<string, { label: string; className: string }> = {
  present: { label: "Present", className: "bg-emerald-50 text-emerald-800 ring-emerald-200" },
  late: { label: "Late", className: "bg-amber-50 text-amber-900 ring-amber-200" },
  absent: { label: "Absent", className: "bg-rose-50 text-rose-800 ring-rose-200" },
};

function AttendanceCard({ a, focus = false }: { a: Profile["attendance"]; focus?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focus) ref.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [focus]);
  const segs: Segment[] = [
    { key: "present", label: "Present", value: a.present, color: STATUS.good },
    { key: "late", label: "Late", value: a.late, color: STATUS.warning, textColor: "#13224d" },
    { key: "absent", label: "Absent", value: a.absent, color: STATUS.critical },
  ];
  return (
    <div ref={ref} id="attendance" className={`scroll-mt-4 rounded-2xl ${focus ? "ring-2 ring-kc-sun ring-offset-2" : ""}`}>
      <ChartCard title="Attendance" subtitle={a.marked ? `${a.marked} school day${a.marked === 1 ? "" : "s"} marked` : undefined}>
        {a.marked ? (
          <>
            <SegmentedBar segments={segs} label="Attendance" />
            <Legend items={segs} withCounts />
            {!!a.days?.length && (
              <div className="mt-4 border-t border-slate-100 pt-3">
                <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">Latest days</h4>
                <ul className="mt-2 divide-y divide-slate-100">
                  {a.days.map((d) => {
                    const s = DAY_STATUS[d.status] || { label: d.status, className: "bg-slate-50 text-slate-700 ring-slate-200" };
                    return (
                      <li key={d.date} className="flex items-center justify-between gap-3 py-1.5 text-sm">
                        <span className="text-slate-700">{new Date(d.date).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Africa/Lagos" })}</span>
                        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${s.className}`}>{s.label}</span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </>
        ) : (
          <ChartEmpty>Attendance hasn&apos;t been marked yet.</ChartEmpty>
        )}
      </ChartCard>
    </div>
  );
}

/** A small line of percentages, oldest to newest. */
function Sparkline({ points }: { points: number[] }) {
  if (points.length < 2) return null;
  const W = 240;
  const H = 56;
  const xy = points.map((p, i) => [(i / (points.length - 1)) * W, H - 4 - (Math.min(100, p) / 100) * (H - 8)]);
  const d = xy.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const last = xy[xy.length - 1];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-14 w-full" role="img" aria-label={`Scores over time: ${points.map((p) => fmtPct(p)).join(", ")}`}>
      <path d={`${d} L${W},${H} L0,${H} Z`} fill="#257de0" opacity="0.08" />
      <path d={d} fill="none" stroke="#257de0" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={last[0]} cy={last[1]} r="3.5" fill="#257de0" stroke="#fff" strokeWidth="1.5" />
    </svg>
  );
}

function SubjectView({ perf, detail, loading, onBack }: { perf: Perf; detail: SubjectDetail | null; loading: boolean; onBack: () => void }) {
  return (
    <div className="space-y-5 p-4 sm:p-6">
      <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-sm font-semibold text-kc-navy hover:underline">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> All subjects
      </button>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="font-display text-2xl font-semibold text-kc-ink">{perf.subject}</h3>
          {detail?.description && <p className="mt-1 max-w-xl text-sm text-slate-500">{detail.description}</p>}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-3xl font-semibold tabular-nums text-kc-ink">{fmtPct(perf.average)}</span>
          <GradePill grade={perf.grade} pct={perf.average} />
        </div>
      </div>

      {loading || !detail ? (
        <div className="flex h-40 items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-kc-navy" aria-hidden="true" />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-3">
            <Tile icon={ClipboardList} label="Assessments" value={String(detail.count)} note={detail.remark || "Recorded so far"} />
            <Tile icon={TrendingUp} label="Highest" value={detail.highest === null ? "—" : fmtPct(detail.highest)} note="Best single mark" tone={detail.highest === null ? undefined : pctColor(detail.highest)} />
            <Tile icon={Sparkles} label="Lowest" value={detail.lowest === null ? "—" : fmtPct(detail.lowest)} note="Lowest single mark" tone={detail.lowest === null ? undefined : pctColor(detail.lowest)} />
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <ChartCard title="By type of assessment" subtitle="Average percentage for each">
              {detail.byType.length ? (
                <ul className="space-y-3">
                  {detail.byType.map((t) => (
                    <li key={t.type}>
                      <div className="mb-1 flex items-center justify-between text-sm">
                        <span className="text-slate-700">
                          {t.label} <span className="text-slate-400">· {t.count}</span>
                        </span>
                        <span className="font-semibold tabular-nums text-kc-ink">{t.average === null ? "—" : fmtPct(t.average)}</span>
                      </div>
                      <span className="relative block h-2 rounded-full" style={{ backgroundColor: TRACK }} aria-hidden="true">
                        <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `max(${Math.min(100, t.average ?? 0)}%, 6px)`, backgroundColor: pctColor(t.average ?? 0) }} />
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <ChartEmpty>No assessments yet.</ChartEmpty>
              )}
            </ChartCard>
            <ChartCard title="Over time" subtitle={detail.trend.length > 1 ? `${fmtDate(detail.trend[0].date)} to ${fmtDate(detail.trend[detail.trend.length - 1].date)}` : undefined}>
              {detail.trend.length > 1 ? <Sparkline points={detail.trend.map((t) => t.percentage)} /> : <ChartEmpty>Needs two or more assessments.</ChartEmpty>}
            </ChartCard>
          </div>

          <ChartCard title="Every assessment" subtitle="Newest first, with the teacher's remarks">
            <ul className="divide-y divide-slate-100">
              {detail.assessments.map((a) => (
                <li key={a._id} className="flex items-start gap-3 py-2.5">
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-kc-ink">
                      {typeLabel(a.type)} <span className="font-normal text-slate-500">· {fmtDate(a.date)}</span>
                    </span>
                    {a.remarks && <span className="mt-0.5 block text-sm italic text-slate-600">&ldquo;{a.remarks}&rdquo;</span>}
                  </span>
                  <span className="text-right text-sm tabular-nums">
                    <span className="font-semibold text-kc-ink">
                      {a.score}/{a.maxScore}
                    </span>
                    <span className="block text-xs text-slate-500">{fmtPct(a.percentage)}</span>
                  </span>
                  <GradePill grade={a.grade} pct={a.percentage} />
                </li>
              ))}
            </ul>
          </ChartCard>
        </>
      )}
    </div>
  );
}
