"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AlertTriangle, CalendarDays, CheckCircle2, Clock, CloudOff, List, Loader2, QrCode, RefreshCw, ScanLine, School, UserCheck, Users, UserX, X } from "lucide-react";
import toast from "react-hot-toast";
import AttendanceScanner from "@/app/components/AttendanceScanner";
import { useAuth } from "@/context/AuthContext";
import { can } from "@/utils/roles";
import { btn, ConfirmDialog, EmptyState, inputClass, LoadingBlock, PageHeader, SearchInput } from "@/components/dashboard-ui";
import { cachedFetch } from "@/utils/clientCache";
import { addMark, clearRejected, findByQr, loadOffline, newMarkId, pruneOffline, saveOffline, savedStudents, slimStudent, waitingStatuses } from "@/utils/attendanceOutbox";
import { flushAttendance, SENT_EVENT, useAttendanceSync, type MarkResult } from "@/utils/attendanceSync";
import { HealthBadge, useHealthFlags } from "@/components/health/HealthBadge";
import HealthRecordModal from "@/components/health/HealthRecordModal";

type Status = "present" | "late" | "absent";

const STATUSES: { value: Status; label: string; short: string; Icon: typeof CheckCircle2; on: string; off: string }[] = [
  { value: "present", label: "Present", short: "P", Icon: CheckCircle2, on: "bg-emerald-600 text-white shadow-sm", off: "text-emerald-700 hover:bg-emerald-50" },
  { value: "late", label: "Late", short: "L", Icon: Clock, on: "bg-amber-500 text-white shadow-sm", off: "text-amber-700 hover:bg-amber-50" },
  { value: "absent", label: "Absent", short: "A", Icon: UserX, on: "bg-rose-600 text-white shadow-sm", off: "text-rose-700 hover:bg-rose-50" },
];
const STATUS_CHIP: Record<Status, string> = {
  present: "bg-emerald-50 text-emerald-700",
  late: "bg-amber-50 text-amber-700",
  absent: "bg-rose-50 text-rose-700",
};

/** Today's date in the user's own time zone, as YYYY-MM-DD (toISOString would use UTC). */
const localToday = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
const parseLocalDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};
const fullName = (s?: { firstName?: string; lastName?: string } | null) => [s?.firstName, s?.lastName].filter(Boolean).join(" ") || "Student";
const initials = (s?: { firstName?: string; lastName?: string } | null) => `${s?.firstName?.[0] || ""}${s?.lastName?.[0] || ""}`.toUpperCase() || "?";
const savedTime = (at: number) => new Date(at).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" });
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Where a list on the page came from: the server, the copy saved on this phone, or nowhere (no signal, nothing saved). */
type Source = { from: "live" } | { from: "saved"; at: number } | { from: "none" };

/**
 * Loads a list the page needs. With signal it comes from the server and a copy is saved on the phone;
 * with no signal (or a failed request) the saved copy is used instead.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- API JSON, shaped by each caller
async function loadList<T>(url: string, userId: string, key: string, pick: (json: any) => T, viaCache = true): Promise<{ data: T; source: Source }> {
  try {
    const res = await (viaCache ? cachedFetch(url) : fetch(url));
    if (res.ok) {
      const data = pick(await res.json());
      saveOffline(localStorage, userId, key, data);
      return { data, source: { from: "live" } };
    }
  } catch {
    /* no signal: fall back to the saved copy */
  }
  const saved = loadOffline<T>(localStorage, userId, key);
  return saved ? { data: saved.data, source: { from: "saved", at: saved.at } } : { data: null, source: { from: "none" } };
}
const slimRecord = (r) => ({ _id: r._id, status: r.status, markedVia: r.markedVia, student: r.student ? slimStudent(r.student) : null });

export default function MarkAttendancePage() {
  const router = useRouter();
  const { user, isAdmin, isSchoolLeader, isLearningSpecialist, isTeacher } = useAuth();
  // Staff who take attendance; view-only roles (e.g. Viewer) can see records but not mark them
  const canMark = isAdmin || isSchoolLeader || isLearningSpecialist || isTeacher || can(user?.role, "academics", "edit");

  const [activeSchoolId, setActiveSchoolId] = useState("");
  const [userId, setUserId] = useState("");
  const [noSchool, setNoSchool] = useState(false);
  const [classesLoading, setClassesLoading] = useState(true);
  const [classes, setClasses] = useState([]);
  const [classesSource, setClassesSource] = useState<Source>({ from: "live" });
  const [selectedClass, setSelectedClass] = useState("");
  const [selectedDate, setSelectedDate] = useState(localToday);
  const [classStudents, setClassStudents] = useState([]);
  const [studentsLoading, setStudentsLoading] = useState(false);
  const [studentsSource, setStudentsSource] = useState<Source>({ from: "live" });
  const [records, setRecords] = useState([]);
  const [recordsLoading, setRecordsLoading] = useState(false);
  const [recordsSource, setRecordsSource] = useState<Source>({ from: "live" });
  const [viewMode, setViewMode] = useState<"list" | "scan">("list");
  const [query, setQuery] = useState("");
  const [onlyUnmarked, setOnlyUnmarked] = useState(false);
  // Marks saved on this phone and not yet confirmed by the server
  const { pending: outbox, rejected, sync, offline } = useAttendanceSync();
  const [scannedStudent, setScannedStudent] = useState(null);
  const [bulkConfirm, setBulkConfirm] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const recordsRequest = useRef(0);
  const [healthOpen, setHealthOpen] = useState<string | null>(null);
  const health = useHealthFlags({ schoolId: activeSchoolId, classId: selectedClass, enabled: !!selectedClass });

  useEffect(() => {
    if (!localStorage.getItem("token")) {
      router.push("/login");
      return;
    }
    const schoolId = localStorage.getItem("activeSchoolId") || localStorage.getItem("schoolId");
    setUserId(localStorage.getItem("userId") || "");
    if (!schoolId) {
      setNoSchool(true);
      setClassesLoading(false);
      return;
    }
    setActiveSchoolId(schoolId);
    const uid = localStorage.getItem("userId") || "";
    pruneOffline(localStorage);
    (async () => {
      const { data, source } = await loadList(`/api/teacher/classes?schoolId=${schoolId}`, uid, `classes:${schoolId}`, (j) =>
        (j.classes || []).map((c) => ({ _id: c._id, name: c.name, section: c.section }))
      );
      const list = data || [];
      setClasses(list);
      setClassesSource(source);
      if (list.length > 0) setSelectedClass(list[0]._id);
      setClassesLoading(false);
    })();
  }, [router]);

  // Keep a copy of this page in the app's offline cache, so it opens with no signal next time
  // (moving around inside the app doesn't load the page itself, so it might never be saved)
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const keepCopy = () => {
      if (navigator.onLine && navigator.serviceWorker.controller) fetch(window.location.pathname, { credentials: "same-origin" }).catch(() => {});
    };
    keepCopy();
    navigator.serviceWorker.addEventListener("controllerchange", keepCopy);
    return () => navigator.serviceWorker.removeEventListener("controllerchange", keepCopy);
  }, []);

  const fetchRecords = useCallback(
    async (quiet = false) => {
      if (!activeSchoolId || !selectedClass) return;
      const ticket = ++recordsRequest.current;
      if (!quiet) setRecordsLoading(true);
      const { data, source } = await loadList(
        `/api/teacher/attendance?schoolId=${activeSchoolId}&date=${selectedDate}&classId=${selectedClass}`,
        userId,
        `records:${activeSchoolId}:${selectedClass}:${selectedDate}`,
        (j) => (j.data || []).map(slimRecord),
        false
      );
      if (ticket !== recordsRequest.current) return;
      // A quiet refresh that fails keeps what's on screen
      if (!(quiet && source.from !== "live")) {
        setRecords(data || []);
        setRecordsSource(source);
      }
      setRecordsLoading(false);
    },
    [activeSchoolId, selectedClass, selectedDate, userId]
  );

  useEffect(() => {
    if (!activeSchoolId || !selectedClass) return;
    fetchRecords();
  }, [activeSchoolId, selectedClass, selectedDate, fetchRecords]);

  useEffect(() => {
    if (!activeSchoolId || !selectedClass) return;
    let cancelled = false;
    setStudentsLoading(true);
    loadList(`/api/teacher/students?schoolId=${activeSchoolId}&classId=${selectedClass}`, userId, `students:${activeSchoolId}:${selectedClass}`, (j) =>
      (j.data || []).map(slimStudent)
    ).then(({ data, source }) => {
      if (cancelled) return;
      setClassStudents(data || []);
      setStudentsSource(source);
      setStudentsLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [activeSchoolId, selectedClass, userId]);

  // Marks waiting on this phone for the school and day on screen
  const waiting = useMemo(() => waitingStatuses(outbox, activeSchoolId, selectedDate), [outbox, activeSchoolId, selectedDate]);

  const statusById = useMemo(() => {
    const map: Record<string, Status> = {};
    records.forEach((r) => {
      const id = r.student?._id?.toString();
      if (id) map[id] = r.status;
    });
    return map;
  }, [records]);

  const counts = useMemo(() => {
    const c = { present: 0, late: 0, absent: 0 };
    classStudents.forEach((s) => {
      const st = waiting[s._id] || statusById[s._id];
      if (st) c[st] += 1;
    });
    return { ...c, unmarked: Math.max(0, classStudents.length - c.present - c.late - c.absent) };
  }, [classStudents, statusById, waiting]);

  const visibleStudents = useMemo(() => {
    const q = query.trim().toLowerCase();
    return classStudents.filter((s) => {
      if (onlyUnmarked && (statusById[s._id] || waiting[s._id])) return false;
      if (!q) return true;
      return fullName(s).toLowerCase().includes(q) || (s.enrollmentNo || "").toLowerCase().includes(q);
    });
  }, [classStudents, query, onlyUnmarked, statusById, waiting]);

  /**
   * A WhatsApp absence alert already went to this child's parent today, and the child is now marked
   * present or late: offer to send the parent a correction.
   */
  const offerCorrection = useCallback(
    (student: { _id: string; firstName?: string }, date: string) => {
      const send = async (id: string) => {
        toast.dismiss(id);
        try {
          const res = await fetch("/api/whatsapp/absence-correction", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ schoolId: activeSchoolId, studentId: student._id, date }),
          });
          const json = await res.json().catch(() => ({}));
          if (!res.ok || !json.success) throw new Error(json.message || "The correction couldn't be sent");
          if (json.sent) toast.success(json.message);
          else toast(json.message);
        } catch (e) {
          toast.error(e instanceof Error ? e.message : "The correction couldn't be sent");
        }
      };
      toast(
        (t) => (
          <div className="text-sm">
            <p>
              A WhatsApp absence alert already went to {student.firstName || "this child"}&rsquo;s parent today.
            </p>
            <div className="mt-2 flex gap-2">
              <button type="button" onClick={() => send(t.id)} className="rounded-lg bg-kc-navy px-3 py-1.5 font-semibold text-white">
                Send a correction
              </button>
              <button type="button" onClick={() => toast.dismiss(t.id)} className="rounded-lg border border-slate-200 px-3 py-1.5 font-semibold text-slate-700">
                Not now
              </button>
            </div>
          </div>
        ),
        { id: `wa-correction-${student._id}`, duration: 20000 }
      );
    },
    [activeSchoolId]
  );

  /** Tries to send what's waiting; tells the teacher once if there's no signal. */
  const sendNow = useCallback(() => {
    flushAttendance();
  }, []);

  /**
   * Mark one student. The mark is saved on this phone first and shown straight away, then sent;
   * with no signal it waits on the phone and goes when the signal comes back.
   */
  const markOne = useCallback(
    (student, status: Status, via: "manual" | "qr-scan" = "manual", quiet = false) => {
      if (!canMark || !activeSchoolId || !selectedClass || !userId) return false;
      const saved = addMark(localStorage, userId, {
        id: newMarkId(),
        schoolId: activeSchoolId,
        classId: selectedClass,
        studentId: student._id,
        studentName: fullName(student),
        date: selectedDate,
        status,
        markedVia: via,
        markedAt: new Date().toISOString(),
        tries: 0,
      });
      if (!saved) {
        toast.error("This phone's storage is full, so the mark couldn't be saved. Free up some space and try again.");
        return false;
      }
      if (!quiet) {
        if (navigator.onLine) toast.success(`${fullName(student)}: ${status}`, { id: `mark-${student._id}` });
        else toast("No signal. Saved on this phone, and it will send when the signal comes back.", { id: "att-offline", icon: "📶" });
        sendNow();
      }
      return true;
    },
    [canMark, activeSchoolId, selectedClass, selectedDate, userId, sendNow]
  );

  // After any send (from this page or in the background): update the list and offer WhatsApp corrections
  useEffect(() => {
    const onSent = (e: Event) => {
      const results = ((e as CustomEvent).detail || []) as MarkResult[];
      const here = results.filter((r) => r.mark && r.mark.schoolId === activeSchoolId && r.mark.date === selectedDate && r.result !== "rejected");
      if (here.length) {
        setRecords((list) => {
          const next = [...list];
          for (const r of here) {
            const i = next.findIndex((x) => x.student?._id?.toString() === r.mark.studentId);
            const student = next[i]?.student || classStudents.find((s) => s._id === r.mark.studentId) || { _id: r.mark.studentId, firstName: r.mark.studentName };
            const row = { _id: next[i]?._id || `local-${r.mark.studentId}`, student, status: r.status || r.mark.status, markedVia: r.mark.markedVia };
            if (i >= 0) next[i] = row;
            else next.unshift(row);
          }
          return next;
        });
        fetchRecords(true);
      }
      for (const r of results) {
        if (r.result === "saved" && r.correctionAvailable && r.mark) offerCorrection({ _id: r.mark.studentId, firstName: r.mark.studentName.split(" ")[0] }, r.mark.date);
        if (r.result === "kept-newer" && r.mark && r.status && r.status !== r.mark.status)
          toast(`${r.mark.studentName} was marked ${r.status} more recently on another device, so that mark was kept.`, { id: `newer-${r.id}` });
      }
      const refused = results.filter((r) => r.result === "rejected");
      if (refused.length) toast.error(`${plural(refused.length, "mark")} couldn't be saved. See the list at the top of the page.`, { id: "att-rejected" });
    };
    window.addEventListener(SENT_EVENT, onSent);
    return () => window.removeEventListener(SENT_EVENT, onSent);
  }, [activeSchoolId, selectedDate, classStudents, fetchRecords, offerCorrection]);

  const markRestPresent = async () => {
    const rest = classStudents.filter((s) => !statusById[s._id] && !waiting[s._id]);
    setBulkBusy(true);
    let done = 0;
    for (const s of rest) if (markOne(s, "present", "manual", true)) done += 1;
    setBulkBusy(false);
    setBulkConfirm(false);
    if (navigator.onLine) toast.success(`Marked ${plural(done, "student")} present`);
    else toast(`No signal. ${plural(done, "mark")} saved on this phone, and they'll send when the signal comes back.`, { id: "att-offline", icon: "📶" });
    sendNow();
  };

  /** QR scan with no signal: find the card in the class lists saved on this phone. */
  const offlineLookup = useCallback(
    (code: string) => findByQr([...classStudents, ...savedStudents(localStorage, userId, activeSchoolId)], code),
    [classStudents, userId, activeSchoolId]
  );

  // What's in the "Marked so far" list: marks waiting on the phone first, then the saved records
  const markedList = useMemo(() => {
    const mine = outbox.filter((m) => m.schoolId === activeSchoolId && m.date === selectedDate && m.classId === selectedClass);
    const ids = new Set(mine.map((m) => m.studentId));
    const fromPhone = mine
      .slice()
      .reverse()
      .map((m) => ({
        _id: m.id,
        student: classStudents.find((s) => s._id === m.studentId) || { _id: m.studentId, firstName: m.studentName },
        status: m.status,
        markedVia: m.markedVia,
        waiting: true,
      }));
    return [...fromPhone, ...records.filter((r) => !ids.has(r.student?._id?.toString()))];
  }, [outbox, records, classStudents, activeSchoolId, selectedDate, selectedClass]);

  const waitingCount = outbox.length;
  const listsFromPhone = [classesSource, studentsSource, recordsSource].filter((x): x is { from: "saved"; at: number } => x.from === "saved");
  const oldestSaved = listsFromPhone.length ? Math.min(...listsFromPhone.map((x) => x.at)) : 0;

  const dateLabel = parseLocalDate(selectedDate).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const isToday = selectedDate === localToday();
  const markedPct = classStudents.length ? Math.round(((classStudents.length - counts.unmarked) / classStudents.length) * 100) : 0;
  const currentClass = classes.find((c) => c._id === selectedClass);

  if (classesLoading) return <LoadingBlock label="Loading your classes…" />;

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        eyebrow="Academics"
        title="Mark attendance"
        subtitle={isToday ? "Tap a status for each child, or scan their QR card" : `Recording attendance for ${dateLabel}`}
      />

      {/* Signal and marks waiting on this phone */}
      {sync.needsSignIn && waitingCount > 0 ? (
        <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 sm:flex-row sm:items-center sm:p-4" role="status">
          <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden="true" />
          <p className="flex-1">
            Your login has expired. <strong>{plural(waitingCount, "mark")}</strong> {waitingCount === 1 ? "is" : "are"} saved on this phone. Sign in again to send {waitingCount === 1 ? "it" : "them"}.
          </p>
          <Link href="/login" className={`${btn.primary} !py-2 whitespace-nowrap`}>
            Sign in
          </Link>
        </div>
      ) : waitingCount > 0 ? (
        <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 sm:flex-row sm:items-center sm:p-4" role="status">
          {offline ? <CloudOff className="h-5 w-5 shrink-0" aria-hidden="true" /> : <Clock className="h-5 w-5 shrink-0" aria-hidden="true" />}
          <p className="flex-1">
            {offline ? (
              <>
                <strong>No signal.</strong> {plural(waitingCount, "mark")} saved on this phone. They&rsquo;ll send by themselves when the signal comes back.
              </>
            ) : sync.syncing ? (
              <>Sending {plural(waitingCount, "mark")}…</>
            ) : (
              <>
                {plural(waitingCount, "mark")} waiting to send.{sync.lastError ? ` ${sync.lastError}.` : ""}
              </>
            )}
          </p>
          <button type="button" onClick={sendNow} disabled={sync.syncing} className={`${btn.secondary} !py-2 whitespace-nowrap`}>
            <RefreshCw className={`h-4 w-4 ${sync.syncing ? "animate-spin" : ""}`} aria-hidden="true" /> Send now
          </button>
        </div>
      ) : offline ? (
        <div className="mb-4 flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700 sm:p-4" role="status">
          <CloudOff className="h-5 w-5 shrink-0" aria-hidden="true" />
          <p>
            <strong>No signal.</strong> You can keep marking. Marks are saved on this phone and sent when the signal comes back.
          </p>
        </div>
      ) : null}

      {rejected.length > 0 && (
        <div className="mb-4 rounded-2xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900 sm:p-4" role="alert">
          <div className="flex items-start justify-between gap-3">
            <p className="font-semibold">{plural(rejected.length, "mark")} couldn&rsquo;t be saved</p>
            <button type="button" onClick={() => clearRejected(localStorage, userId)} className="rounded-lg px-2 py-1 font-semibold text-rose-800 hover:bg-rose-100">
              Dismiss
            </button>
          </div>
          <ul className="mt-2 space-y-1">
            {rejected.slice(-10).map((r) => (
              <li key={r.id}>
                {r.studentName}, {parseLocalDate(r.date).toLocaleDateString(undefined, { day: "numeric", month: "short" })}, {r.status}: {r.message}
              </li>
            ))}
          </ul>
        </div>
      )}

      {oldestSaved > 0 && (
        <p className="mb-4 flex items-center gap-2 text-xs text-slate-500">
          <CloudOff className="h-3.5 w-3.5" aria-hidden="true" /> Showing the lists saved on this phone ({savedTime(oldestSaved)}).
        </p>
      )}

      {noSchool ? (
        <EmptyState icon={School} title="Choose a school first" text="Pick a school with the school switcher at the top of the page." />
      ) : classes.length === 0 && classesSource.from === "none" ? (
        <EmptyState
          icon={CloudOff}
          title="No signal"
          text="Your classes haven't been saved on this phone yet. Open this page once with signal, and after that it works without signal too."
        />
      ) : classes.length === 0 ? (
        <EmptyState icon={Users} title="No classes to mark yet" text="You'll see your classes here once you've been assigned to one." />
      ) : (
        <>
          {/* Class, date and mode */}
          <div className="mb-4 grid gap-3 rounded-2xl border border-slate-200/70 bg-white p-3 shadow-sm sm:grid-cols-[minmax(0,1fr)_minmax(0,14rem)_auto] sm:p-4">
            <label className="block">
              <span className="mb-1 flex items-center gap-1.5 text-xs font-medium text-slate-500">
                <Users className="h-3.5 w-3.5" aria-hidden="true" /> Class
              </span>
              <select value={selectedClass} onChange={(e) => setSelectedClass(e.target.value)} className={inputClass}>
                {classes.map((c) => (
                  <option key={c._id} value={c._id}>
                    {c.name}
                    {c.section ? ` (${c.section})` : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 flex items-center gap-1.5 text-xs font-medium text-slate-500">
                <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" /> Date
              </span>
              <input type="date" value={selectedDate} max={localToday()} onChange={(e) => e.target.value && setSelectedDate(e.target.value)} className={inputClass} />
            </label>
            <div className="flex items-end">
              <div className="flex w-full rounded-xl bg-slate-100 p-1" role="tablist" aria-label="How to mark">
                {[
                  { id: "list" as const, label: "Class list", Icon: List },
                  { id: "scan" as const, label: "Scan QR", Icon: QrCode },
                ].map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={viewMode === id}
                    onClick={() => setViewMode(id)}
                    className={`flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition ${
                      viewMode === id ? "bg-white text-kc-navy shadow-sm" : "text-slate-600 hover:text-kc-ink"
                    }`}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" /> {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Progress */}
          <div className="mb-5 rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm sm:p-5">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-sm text-slate-500">{currentClass ? `${currentClass.name} · ` : ""}{dateLabel}</p>
                <p className="font-display text-2xl font-semibold text-kc-ink">
                  {classStudents.length - counts.unmarked} <span className="text-base font-normal text-slate-500">of {classStudents.length} marked</span>
                </p>
              </div>
              <ul className="flex flex-wrap gap-2 text-sm">
                <li className="rounded-full bg-emerald-50 px-3 py-1 font-medium text-emerald-700">{counts.present} present</li>
                <li className="rounded-full bg-amber-50 px-3 py-1 font-medium text-amber-700">{counts.late} late</li>
                <li className="rounded-full bg-rose-50 px-3 py-1 font-medium text-rose-700">{counts.absent} absent</li>
                {counts.unmarked > 0 && <li className="rounded-full bg-slate-100 px-3 py-1 font-medium text-slate-600">{counts.unmarked} to go</li>}
              </ul>
            </div>
            <div className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-slate-100" role="img" aria-label={`${markedPct}% of the class marked`}>
              {classStudents.length > 0 && (
                <>
                  <span className="bg-emerald-500 transition-all duration-500" style={{ width: `${(counts.present / classStudents.length) * 100}%` }} />
                  <span className="bg-amber-400 transition-all duration-500" style={{ width: `${(counts.late / classStudents.length) * 100}%` }} />
                  <span className="bg-rose-500 transition-all duration-500" style={{ width: `${(counts.absent / classStudents.length) * 100}%` }} />
                </>
              )}
            </div>
            {!canMark && <p className="mt-3 text-sm text-slate-500">You have view-only access, so you can see attendance but not mark it.</p>}
          </div>

          {viewMode === "list" ? (
            <div className="rounded-2xl border border-slate-200/70 bg-white shadow-sm">
              <div className="flex flex-col gap-3 border-b border-slate-100 p-3 sm:flex-row sm:items-center sm:p-4">
                <SearchInput value={query} onChange={setQuery} placeholder="Find a student" label="Find a student" />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setOnlyUnmarked((v) => !v)}
                    aria-pressed={onlyUnmarked}
                    className={`whitespace-nowrap rounded-full px-3 py-2 text-sm font-medium transition ${onlyUnmarked ? "bg-kc-navy text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
                  >
                    Not marked only
                  </button>
                  {canMark && counts.unmarked > 0 && (
                    <button type="button" onClick={() => setBulkConfirm(true)} className={`${btn.secondary} whitespace-nowrap !py-2`}>
                      <UserCheck className="h-4 w-4" aria-hidden="true" /> Mark the rest present
                    </button>
                  )}
                </div>
              </div>

              {studentsLoading || recordsLoading ? (
                <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500">
                  <Loader2 className="h-5 w-5 animate-spin text-kc-navy" aria-hidden="true" /> Loading the class list…
                </div>
              ) : classStudents.length === 0 && studentsSource.from === "none" ? (
                <p className="px-4 py-16 text-center text-sm text-slate-500">No signal, and this class&rsquo;s list hasn&rsquo;t been saved on this phone yet. Open it once with signal.</p>
              ) : classStudents.length === 0 ? (
                <p className="py-16 text-center text-sm text-slate-500">There are no students in this class yet.</p>
              ) : visibleStudents.length === 0 ? (
                <p className="py-16 text-center text-sm text-slate-500">{onlyUnmarked ? "Everyone in this class has been marked. 🎉" : "No students match your search."}</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {visibleStudents.map((s) => {
                    const queued = waiting[s._id];
                    const current: Status | undefined = queued || statusById[s._id];
                    return (
                      <li key={s._id} className="flex flex-col gap-2 px-3 py-3 sm:flex-row sm:items-center sm:gap-4 sm:px-4">
                        <div className="flex min-w-0 flex-1 items-center gap-3">
                          <span
                            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold transition-colors ${
                              current ? STATUS_CHIP[current] : "bg-slate-100 text-slate-500"
                            }`}
                          >
                            {initials(s)}
                          </span>
                          <span className="min-w-0">
                            <span className="flex min-w-0 items-center gap-1.5">
                              <span className="truncate font-medium text-kc-ink">{fullName(s)}</span>
                              <HealthBadge flag={health.flags[s._id]} onClick={() => setHealthOpen(s._id)} />
                            </span>
                            <span className="block text-xs text-slate-500">
                              {s.enrollmentNo || "No enrolment number"}
                              {queued && (
                                <span className="ml-2 inline-flex items-center gap-1 font-medium text-amber-700">
                                  <Clock className="h-3 w-3" aria-hidden="true" /> Waiting to send
                                </span>
                              )}
                            </span>
                          </span>
                        </div>
                        <div className="flex gap-1 rounded-xl bg-slate-50 p-1 sm:w-auto" role="group" aria-label={`Attendance for ${fullName(s)}`}>
                          {STATUSES.map(({ value, label, Icon, on, off }) => {
                            const active = current === value;
                            return (
                              <button
                                key={value}
                                type="button"
                                disabled={!canMark}
                                aria-pressed={active}
                                onClick={() => !active && markOne(s, value)}
                                className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold transition disabled:cursor-not-allowed sm:flex-none ${active ? on : off} ${!canMark ? "opacity-60" : ""}`}
                              >
                                <Icon className="h-4 w-4" aria-hidden="true" />
                                {label}
                              </button>
                            );
                          })}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          ) : (
            <div className="grid gap-5 lg:grid-cols-2">
              <div className="rounded-2xl border border-slate-200/70 bg-white p-5 shadow-sm">
                <h2 className="mb-4 flex items-center gap-2 font-display text-xl font-semibold text-kc-ink">
                  <ScanLine className="h-5 w-5 text-kc-navy" aria-hidden="true" /> Scan a QR card
                </h2>
                <AttendanceScanner schoolId={activeSchoolId} userId={userId} onScanSuccess={(student) => setScannedStudent(student)} offlineLookup={offlineLookup} />
              </div>
              <div className="rounded-2xl border border-slate-200/70 bg-white p-5 shadow-sm">
                <h2 className="mb-4 flex items-center justify-between gap-2 font-display text-xl font-semibold text-kc-ink">
                  Marked so far
                  <span className="rounded-full bg-kc-sky px-2.5 py-0.5 font-sans text-xs font-medium text-kc-navy">{markedList.length}</span>
                </h2>
                {markedList.length === 0 ? (
                  <p className="py-10 text-center text-sm text-slate-500">
                    {recordsSource.from === "none" ? "No signal, so the marks already saved for this day can't be shown." : "No one has been marked for this date yet."}
                  </p>
                ) : (
                  <ul className="max-h-[28rem] space-y-1.5 overflow-y-auto pr-1">
                    {markedList.map((r) => (
                      <li key={r._id} className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-slate-50">
                        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${STATUS_CHIP[r.status as Status] || "bg-slate-100 text-slate-500"}`}>
                          {initials(r.student)}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-kc-ink">{fullName(r.student)}</span>
                          <span className="block text-xs text-slate-500">
                            {r.markedVia === "qr-scan" ? "QR scan" : "Manual"}
                            {r.waiting && (
                              <span className="ml-2 inline-flex items-center gap-1 font-medium text-amber-700">
                                <Clock className="h-3 w-3" aria-hidden="true" /> Waiting to send
                              </span>
                            )}
                          </span>
                        </span>
                        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${STATUS_CHIP[r.status as Status] || "bg-slate-100 text-slate-600"}`}>{r.status}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* After a scan: pick the status */}
      {scannedStudent && (
        <div className="fixed inset-0 z-50 flex items-end justify-center p-4 sm:items-center" role="dialog" aria-modal="true" aria-labelledby="scan-title">
          <div className="kc-anim-fade absolute inset-0 bg-kc-ink/50 backdrop-blur-[2px]" onClick={() => setScannedStudent(null)} />
          <div className="kc-anim-drop relative w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl">
            <button type="button" onClick={() => setScannedStudent(null)} aria-label="Close" className={`${btn.icon} absolute right-3 top-3`}>
              <X className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-3">
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-kc-sky text-lg font-semibold text-kc-navy">{initials(scannedStudent)}</span>
              <div className="min-w-0">
                <h2 id="scan-title" className="truncate font-display text-xl font-semibold text-kc-ink">{fullName(scannedStudent)}</h2>
                <p className="text-sm text-slate-500">{[scannedStudent.enrollmentNo, scannedStudent.class?.name].filter(Boolean).join(" · ")}</p>
              </div>
            </div>
            {canMark ? (
              <div className="mt-6 grid gap-2">
                {STATUSES.map(({ value, label, Icon, on }) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => {
                      if (markOne(scannedStudent, value, "qr-scan")) setScannedStudent(null);
                    }}
                    className={`flex items-center justify-center gap-2 rounded-2xl py-3.5 text-base font-semibold transition hover:-translate-y-0.5 disabled:opacity-60 ${on}`}
                  >
                    <Icon className="h-5 w-5" aria-hidden="true" />
                    {label}
                  </button>
                ))}
              </div>
            ) : (
              <p className="mt-5 text-sm text-slate-600">You have view-only access, so you can&apos;t mark attendance.</p>
            )}
          </div>
        </div>
      )}

      {healthOpen && <HealthRecordModal studentId={healthOpen} onClose={() => setHealthOpen(null)} onSaved={health.reload} />}

      {bulkConfirm && (
        <ConfirmDialog
          title={`Mark ${counts.unmarked} student${counts.unmarked === 1 ? "" : "s"} present?`}
          message="Everyone in this class who hasn't been marked yet will be marked present, and their parents will be notified. You can change anyone afterwards."
          confirmLabel="Mark present"
          tone="primary"
          busy={bulkBusy}
          onConfirm={markRestPresent}
          onCancel={() => setBulkConfirm(false)}
        />
      )}
    </div>
  );
}
