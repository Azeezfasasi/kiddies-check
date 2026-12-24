"use client";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import { History, Loader2, RotateCcw, Save, School, ShieldAlert, Undo2, UserRound } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { can } from "@/utils/roles";
import { btn, ConfirmDialog, EmptyState, inputClass, LoadingBlock, PageHeader, SearchInput } from "@/components/dashboard-ui";
import { cachedFetch } from "@/utils/clientCache";

const personName = (p?: { firstName?: string; lastName?: string; email?: string } | null) =>
  [p?.firstName, p?.lastName].filter(Boolean).join(" ") || p?.email || "Unnamed";

export default function ClassAssignment() {
  const { user } = useAuth();
  const allowed = !!user && (["admin", "school-leader", "learning-specialist"].includes(user.role) || can(user.role, "school-manager", "edit"));

  const [schoolId, setSchoolId] = useState<string | null>(null);
  const [classes, setClasses] = useState([]);
  const [staff, setStaff] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<Record<string, boolean>>({});
  const [pending, setPending] = useState<Record<string, string>>({});
  const [confirmAll, setConfirmAll] = useState(false);
  const [savingAll, setSavingAll] = useState(false);
  const [lastChanges, setLastChanges] = useState([]); // newest first: {classId, className, before, after}
  const [activityLogs, setActivityLogs] = useState([]);
  const [query, setQuery] = useState("");
  // Only classes without a teacher (the setup checklist links here with ?filter=no-teacher)
  const [onlyUnassigned, setOnlyUnassigned] = useState(false);

  useEffect(() => {
    const sid = localStorage.getItem("activeSchoolId") || localStorage.getItem("schoolId");
    setSchoolId(sid || "");
    if (!sid) setLoading(false);
    if (new URLSearchParams(window.location.search).get("filter") === "no-teacher") setOnlyUnassigned(true);
  }, []);

  useEffect(() => {
    if (!schoolId || !allowed) return;
    setLoading(true);
    setError(null);
    Promise.all([cachedFetch(`/api/teacher/classes?schoolId=${schoolId}`), fetch(`/api/teacher/staff?schoolId=${schoolId}`)])
      .then(async ([classesRes, staffRes]) => {
        const classesJson = await classesRes.json();
        const staffJson = await staffRes.json();
        if (!classesRes.ok) throw new Error(classesJson.error || "Failed to load classes");
        if (!staffRes.ok) throw new Error(staffJson.error || "Failed to load staff");
        setClasses(classesJson.classes || []);
        setStaff(staffJson.staff || []);
        setPending({});
      })
      .catch((err) => setError(err.message || String(err)))
      .finally(() => setLoading(false));
  }, [schoolId, allowed]);

  const fetchActivityLogs = useCallback(async () => {
    if (!schoolId || !allowed) return;
    try {
      const res = await fetch(`/api/logs?type=activity&schoolId=${schoolId}&limit=10&days=14`);
      const json = await res.json();
      if (!res.ok || !json.success) return;
      // Older log entries contain raw ids; swap in staff names where we know them
      const staffMap = Object.fromEntries(staff.map((s) => [s._id, s]));
      setActivityLogs(
        (json.data.activityLogs || [])
          .filter((l) => l.entityType === "class")
          .map((l) => ({ ...l, description: (l.description || "").replace(/\b[0-9a-fA-F]{24}\b/g, (m) => (staffMap[m] ? personName(staffMap[m]) : m)) }))
      );
    } catch {
      // the log panel is a nice-to-have
    }
  }, [schoolId, allowed, staff]);

  useEffect(() => {
    fetchActivityLogs();
  }, [fetchActivityLogs]);

  const currentTeacherId = (cls) => cls.classTeacher?._id || "";
  // A change only counts if it differs from what's saved
  const changes = useMemo(
    () => Object.entries(pending).filter(([cid, tid]) => tid !== currentTeacherId(classes.find((c) => c._id === cid) || {})),
    [pending, classes]
  );
  const unassignedCount = classes.filter((c) => !c.classTeacher).length;

  const visibleClasses = useMemo(() => {
    const q = query.trim().toLowerCase();
    // A class assigned just now stays in view, so it doesn't vanish while you're working
    const list = onlyUnassigned ? classes.filter((c) => !c.classTeacher || lastChanges.some((x) => x.classId === c._id)) : classes;
    return q ? list.filter((c) => `${c.name} ${c.section || ""} ${personName(c.classTeacher)}`.toLowerCase().includes(q)) : list;
  }, [classes, query, onlyUnassigned, lastChanges]);

  const assign = async (classId: string, teacherId: string | null, { quiet = false } = {}) => {
    setSaving((s) => ({ ...s, [classId]: true }));
    const before = classes.find((c) => c._id === classId)?.classTeacher?._id || null;
    try {
      const res = await fetch(`/api/teacher/classes/${classId}?schoolId=${schoolId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ classTeacher: teacherId || null }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to update class");
      setClasses((prev) => prev.map((c) => (c._id === classId ? json.class : c)));
      setPending((p) => {
        const next = { ...p };
        delete next[classId];
        return next;
      });
      setLastChanges((s) => [{ classId, className: json.class.name, before, after: json.class?.classTeacher?._id || null }, ...s].slice(0, 20));
      if (!quiet) toast.success(`${json.class.name} updated`);
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update class");
      return false;
    } finally {
      setSaving((s) => ({ ...s, [classId]: false }));
    }
  };

  const saveAll = async () => {
    setSavingAll(true);
    const results = await Promise.all(changes.map(([cid, tid]) => assign(cid, tid || null, { quiet: true })));
    setSavingAll(false);
    setConfirmAll(false);
    const failed = results.filter((r) => !r).length;
    if (failed) toast.error(`${failed} change${failed === 1 ? "" : "s"} couldn't be saved`);
    else toast.success(`Saved ${results.length} change${results.length === 1 ? "" : "s"}`);
    fetchActivityLogs();
  };

  const undo = async () => {
    const last = lastChanges[0];
    if (!last) return;
    if (await assign(last.classId, last.before, { quiet: true })) {
      // assign() pushed the revert itself; drop both entries
      setLastChanges((s) => s.slice(2));
      toast.success(`Reverted ${last.className}`);
      fetchActivityLogs();
    }
  };

  if (!user) return <LoadingBlock />;
  if (!allowed) {
    return (
      <div className="mx-auto max-w-xl">
        <EmptyState icon={ShieldAlert} title="You can't assign classes" text="Only school leaders and learning specialists can assign class teachers. Ask your school leader if something needs changing." />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl pb-24">
      <PageHeader eyebrow="School" title="Class assignment" subtitle="Choose the class teacher for each class. Changes are saved when you press Save." />

      {schoolId === "" ? (
        <EmptyState icon={School} title="Choose a school first" text="Pick a school with the school switcher at the top of the page." />
      ) : loading ? (
        <LoadingBlock label="Loading classes and staff…" />
      ) : error ? (
        <p className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>
      ) : classes.length === 0 ? (
        <EmptyState icon={School} title="No classes yet" text="Create classes first, then come back to assign their teachers." />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="min-w-0">
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
              <SearchInput value={query} onChange={setQuery} placeholder="Search classes or teachers" label="Search classes" />
              {(unassignedCount > 0 || onlyUnassigned) && (
                <button
                  type="button"
                  onClick={() => setOnlyUnassigned((v) => !v)}
                  aria-pressed={onlyUnassigned}
                  className={`whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-kc-navy/30 ${onlyUnassigned ? "bg-amber-600 text-white" : "bg-amber-50 text-amber-700 hover:bg-amber-100"}`}
                >
                  {onlyUnassigned ? "Showing " : ""}
                  {unassignedCount} without a teacher
                </button>
              )}
            </div>

            {visibleClasses.length === 0 && (
              <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-6 text-center text-sm text-slate-500">
                {onlyUnassigned && !query ? "Every class has a class teacher." : "No classes match your search."}
              </p>
            )}
            <ul className="overflow-hidden rounded-2xl border border-slate-200/70 bg-white shadow-sm">
              {visibleClasses.map((cls) => {
                const value = pending[cls._id] ?? currentTeacherId(cls);
                const changed = value !== currentTeacherId(cls);
                return (
                  <li key={cls._id} className={`flex flex-col gap-3 border-b border-slate-100 px-4 py-3 last:border-b-0 sm:flex-row sm:items-center sm:px-5 ${changed ? "bg-amber-50/40" : ""}`}>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-kc-ink">
                        {cls.name}
                        {cls.section ? <span className="text-slate-400"> · {cls.section}</span> : null}
                      </p>
                      <p className={`flex items-center gap-1.5 text-xs ${cls.classTeacher ? "text-slate-500" : "text-rose-600"}`}>
                        <UserRound className="h-3.5 w-3.5" aria-hidden="true" />
                        {cls.classTeacher ? `Now: ${personName(cls.classTeacher)}` : "No class teacher yet"}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        aria-label={`Class teacher for ${cls.name}`}
                        value={value}
                        onChange={(e) => setPending((p) => ({ ...p, [cls._id]: e.target.value }))}
                        className={`${inputClass} sm:w-64`}
                      >
                        <option value="">No class teacher</option>
                        {staff.map((s) => (
                          <option key={s._id} value={s._id}>
                            {personName(s)}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => assign(cls._id, value || null)}
                        disabled={!changed || saving[cls._id]}
                        className={`${btn.primary} !px-4 !py-2 disabled:!bg-slate-200 disabled:!text-slate-500 disabled:!shadow-none`}
                      >
                        {saving[cls._id] ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : "Save"}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>

          <aside className="space-y-3 lg:sticky lg:top-4 lg:self-start">
            <div className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm">
              <h2 className="mb-3 flex items-center justify-between gap-2 font-display text-lg font-semibold text-kc-ink">
                <span className="flex items-center gap-2">
                  <History className="h-4 w-4 text-kc-navy" aria-hidden="true" /> Recent changes
                </span>
                <button type="button" onClick={undo} disabled={lastChanges.length === 0} className={`${btn.ghost} !px-2 !py-1 text-xs disabled:opacity-40`}>
                  <Undo2 className="h-3.5 w-3.5" aria-hidden="true" /> Undo last
                </button>
              </h2>
              {activityLogs.length === 0 ? (
                <p className="text-sm text-slate-500">No assignment changes in the last two weeks.</p>
              ) : (
                <ul className="max-h-96 space-y-2 overflow-y-auto">
                  {activityLogs.map((log) => (
                    <li key={log._id} className="rounded-xl bg-slate-50 p-3">
                      <p className="text-sm font-medium text-kc-ink">{log.entityName}</p>
                      <p className="mt-0.5 text-xs text-slate-600">{log.description}</p>
                      <p className="mt-1 text-[11px] text-slate-400">{new Date(log.timestamp).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </aside>
        </div>
      )}

      {changes.length > 0 && (
        <div className="fixed inset-x-3 bottom-4 z-30 mx-auto flex max-w-xl items-center justify-between gap-3 rounded-2xl bg-kc-ink px-4 py-3 text-white shadow-2xl kc-anim-drop sm:inset-x-6">
          <p className="text-sm">
            {changes.length} unsaved change{changes.length === 1 ? "" : "s"}
          </p>
          <div className="flex gap-2">
            <button type="button" onClick={() => setPending({})} className="inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-sm font-medium text-blue-100 hover:bg-white/10">
              <RotateCcw className="h-4 w-4" aria-hidden="true" /> Reset
            </button>
            <button type="button" onClick={() => setConfirmAll(true)} className="inline-flex items-center gap-1.5 rounded-full bg-kc-sun px-4 py-2 text-sm font-semibold text-kc-ink hover:bg-amber-300">
              <Save className="h-4 w-4" aria-hidden="true" /> Save all
            </button>
          </div>
        </div>
      )}

      {confirmAll && (
        <ConfirmDialog
          title={`Save ${changes.length} change${changes.length === 1 ? "" : "s"}?`}
          message={
            <ul className="max-h-56 space-y-1 overflow-y-auto">
              {changes.map(([cid, tid]) => {
                const cls = classes.find((c) => c._id === cid);
                const teacher = staff.find((s) => s._id === tid);
                return (
                  <li key={cid}>
                    <span className="font-medium text-kc-ink">{cls?.name || "Class"}</span> → {teacher ? personName(teacher) : "No class teacher"}
                  </li>
                );
              })}
            </ul>
          }
          confirmLabel="Save all"
          tone="primary"
          busy={savingAll}
          onConfirm={saveAll}
          onCancel={() => setConfirmAll(false)}
        />
      )}
    </div>
  );
}
