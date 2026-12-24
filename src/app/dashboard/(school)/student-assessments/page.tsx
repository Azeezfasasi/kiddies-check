"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { BarChart3, CalendarDays, ChevronDown, Edit2, FileSpreadsheet, LineChart, Plus, School, Settings2, Table2, Tags, Trash2, Users } from "lucide-react";
import toast from "react-hot-toast";
import AssessmentModal from "@/app/components/AssessmentModal";
import TrendChart from "@/app/components/TrendChart";
import { useAuth } from "@/context/AuthContext";
import { can } from "@/utils/roles";
import { btn, ConfirmDialog, EmptyState, inputClass, LoadingBlock, PageHeader, Pager, SearchInput, StatTile } from "@/components/dashboard-ui";
import BulkImportModal from "@/components/dashboard-components/BulkImportModal";
import ScoringSettings from "./ScoringSettings";
import TopicManager from "./TopicManager";
import ClassScoreSheet from "./ClassScoreSheet";
import { cachedFetch } from "@/utils/clientCache";

const fullName = (p?: { firstName?: string; lastName?: string } | null) => [p?.firstName, p?.lastName].filter(Boolean).join(" ") || "Unknown student";

/** Colour a score by band so strong and struggling results stand out at a glance. */
const band = (score: number) =>
  score >= 70
    ? { text: "text-emerald-700", bar: "bg-emerald-500", chip: "bg-emerald-50 text-emerald-700" }
    : score >= 50
      ? { text: "text-amber-700", bar: "bg-amber-400", chip: "bg-amber-50 text-amber-700" }
      : { text: "text-rose-700", bar: "bg-rose-500", chip: "bg-rose-50 text-rose-700" };

export default function StudentAssessmentsPage() {
  const router = useRouter();
  const { user, isAdmin, isSchoolLeader, isLearningSpecialist, isTeacher } = useAuth();
  // Staff record and edit assessments; view-only roles (e.g. Viewer) can only read
  const canEdit = isAdmin || isSchoolLeader || isLearningSpecialist || isTeacher || can(user?.role, "academics", "edit");
  // School leadership sets the default "scored out of" for each assessment type
  const canSetScoring = isAdmin || isSchoolLeader || isLearningSpecialist || can(user?.role, "academics", "edit");
  // School leaders (and admins) rename, merge and archive topics
  const canManageTopics = isAdmin || isSchoolLeader || can(user?.role, "academics", "edit");

  const [assessments, setAssessments] = useState([]);
  const [classes, setClasses] = useState([]);
  const [students, setStudents] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeSchoolId, setActiveSchoolId] = useState("");
  const [bulkOpen, setBulkOpen] = useState(false);
  const [scoringOpen, setScoringOpen] = useState(false);
  const [topicsOpen, setTopicsOpen] = useState(false);
  // The class score sheet: true for a new one, or the id of a saved sheet to reopen
  const [sheetOpen, setSheetOpen] = useState<boolean | string>(false);
  const [userId, setUserId] = useState("");
  const [noSchool, setNoSchool] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [selectedClass, setSelectedClass] = useState("");
  const [selectedStudent, setSelectedStudent] = useState("");
  const [selectedSubject, setSelectedSubject] = useState("");
  // A topic id, "none" for records without a topic, or "" for all
  const [selectedTopic, setSelectedTopic] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const fetchData = useCallback(async (schoolId: string) => {
    try {
      setLoading(true);
      const [classRes, studentRes, subjectRes, assessmentRes] = await Promise.all([
        cachedFetch(`/api/teacher/classes?schoolId=${schoolId}`),
        cachedFetch(`/api/teacher/students?schoolId=${schoolId}`),
        fetch(`/api/teacher/subjects?schoolId=${schoolId}`),
        fetch(`/api/teacher/assessments?schoolId=${schoolId}`),
      ]);
      if (classRes.ok) setClasses((await classRes.json()).classes || []);
      if (studentRes.ok) setStudents((await studentRes.json()).data || []);
      if (subjectRes.ok) setSubjects((await subjectRes.json()).subjects || []);
      if (!assessmentRes.ok) throw new Error("Failed to load assessments");
      setAssessments((await assessmentRes.json()).assessments || []);
    } catch (error) {
      console.error("Error fetching data:", error);
      toast.error("Failed to load learning data");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!localStorage.getItem("token")) {
      router.push("/login");
      return;
    }
    const schoolId = localStorage.getItem("activeSchoolId") || localStorage.getItem("schoolId");
    setUserId(localStorage.getItem("userId") || "");
    if (!schoolId) {
      setNoSchool(true);
      setLoading(false);
      return;
    }
    setActiveSchoolId(schoolId);
    fetchData(schoolId);
  }, [router, fetchData]);

  // Back to the first page whenever the filters change
  useEffect(() => setPage(1), [selectedClass, selectedStudent, selectedSubject, selectedTopic, searchQuery, pageSize]);

  // Topics used by the loaded records (for the chosen subject), for the topic filter
  const topicOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const a of assessments) {
      if (selectedSubject && a.subject?._id !== selectedSubject) continue;
      for (const t of a.topics || []) if (t?._id && !seen.has(t._id)) seen.set(t._id, t.name);
    }
    return [...seen.entries()].map(([_id, name]) => ({ _id, name })).sort((x, y) => x.name.localeCompare(y.name));
  }, [assessments, selectedSubject]);

  // The student list follows the chosen class
  const studentOptions = useMemo(
    () => (selectedClass ? students.filter((s) => (s.class?._id || s.class) === selectedClass) : students),
    [students, selectedClass]
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return assessments.filter((a) => {
      if (selectedClass && a.class?._id !== selectedClass) return false;
      if (selectedStudent && a.student?._id !== selectedStudent) return false;
      if (selectedSubject && a.subject?._id !== selectedSubject) return false;
      if (selectedTopic === "none" && a.topics?.length) return false;
      if (selectedTopic && selectedTopic !== "none" && !(a.topics || []).some((t) => t?._id === selectedTopic)) return false;
      if (!q) return true;
      return [fullName(a.student), a.subject?.name, a.class?.name, a.week != null ? `week ${a.week}` : "", ...(a.topics || []).map((t) => t?.name)]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [assessments, selectedClass, selectedStudent, selectedSubject, selectedTopic, searchQuery]);

  const summary = useMemo(() => {
    // Percentages, so scores out of different totals compare fairly (8/10 counts as 80)
    const scores = filtered
      .map((a) => (typeof a.percentage === "number" ? a.percentage : (Number(a.score) / (Number(a.maxScore) || 100)) * 100))
      .filter((n) => Number.isFinite(n));
    return {
      count: filtered.length,
      average: scores.length ? scores.reduce((s, n) => s + n, 0) / scores.length : 0,
      students: new Set(filtered.map((a) => a.student?._id).filter(Boolean)).size,
    };
  }, [filtered]);

  const filtersActive = Boolean(selectedClass || selectedStudent || selectedSubject || selectedTopic || searchQuery);
  const clearFilters = () => {
    setSelectedClass("");
    setSelectedStudent("");
    setSelectedSubject("");
    setSelectedTopic("");
    setSearchQuery("");
  };

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const visible = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const toggle = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const response = await fetch(`/api/teacher/assessments/${deleteTarget._id}?schoolId=${activeSchoolId}`, { method: "DELETE" });
      if (!response.ok) throw new Error("Failed to delete assessment");
      setAssessments((list) => list.filter((a) => a._id !== deleteTarget._id));
      toast.success("Assessment deleted");
      setDeleteTarget(null);
    } catch (error) {
      console.error("Error deleting assessment:", error);
      toast.error("Failed to delete assessment");
    } finally {
      setDeleting(false);
    }
  };

  const recordButton = canEdit ? (
    <button
      type="button"
      onClick={() => {
        setEditing(null);
        setShowModal(true);
      }}
      className={btn.primary}
    >
      <Plus className="h-4 w-4" aria-hidden="true" /> Record assessment
    </button>
  ) : null;

  if (loading) return <LoadingBlock label="Loading learning data…" />;

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader eyebrow="Academics" title="Student learning data" subtitle="Record assessments and follow each child's progress over time" actions={
          <>
            {canSetScoring && !noSchool && (
              <button type="button" onClick={() => setScoringOpen(true)} className={btn.secondary}>
                <Settings2 className="h-4 w-4" aria-hidden="true" /> Scoring
              </button>
            )}
            {canManageTopics && !noSchool && (
              <button type="button" onClick={() => setTopicsOpen(true)} className={btn.secondary}>
                <Tags className="h-4 w-4" aria-hidden="true" /> Topics
              </button>
            )}
            {canEdit && !noSchool && (
              <button type="button" onClick={() => setBulkOpen(true)} className={btn.secondary}>
                <FileSpreadsheet className="h-4 w-4" aria-hidden="true" /> Upload
              </button>
            )}
            {canEdit && !noSchool && (
              <button type="button" onClick={() => setSheetOpen(true)} className={btn.secondary}>
                <Table2 className="h-4 w-4" aria-hidden="true" /> Class score sheet
              </button>
            )}
            {noSchool ? null : recordButton}
          </>
        } />
      {scoringOpen && <ScoringSettings schoolId={activeSchoolId} onClose={() => setScoringOpen(false)} />}
      {sheetOpen && (
        <ClassScoreSheet
          schoolId={activeSchoolId}
          userId={userId}
          userRole={user?.role}
          classes={classes}
          openSheetId={typeof sheetOpen === "string" ? sheetOpen : undefined}
          onClose={() => setSheetOpen(false)}
          onSaved={() => fetchData(activeSchoolId)}
        />
      )}
      {topicsOpen && <TopicManager schoolId={activeSchoolId} subjects={subjects} onClose={() => setTopicsOpen(false)} />}
      {bulkOpen && (
        <BulkImportModal kind="assessments" schoolId={activeSchoolId} onClose={() => setBulkOpen(false)} onDone={() => fetchData(activeSchoolId)} />
      )}

      {noSchool ? (
        <EmptyState icon={School} title="Choose a school first" text="Pick a school with the school switcher at the top of the page to see its learning data." />
      ) : assessments.length === 0 ? (
        <EmptyState icon={LineChart} title="No assessments yet" text="Record a test, assignment or classwork score to start building each child's progress picture." action={recordButton} />
      ) : (
        <>
          <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
            <StatTile icon={BarChart3} label={filtersActive ? "Matching records" : "Records"} value={summary.count} tone="navy" index={0} />
            <StatTile icon={LineChart} label="Average score" value={summary.average} decimals={1} suffix="%" tone={summary.average >= 70 ? "leaf" : summary.average >= 50 ? "sun" : "coral"} index={1} />
            <StatTile icon={Users} label="Students assessed" value={summary.students} tone="violet" index={2} />
          </div>

          {/* Filters */}
          <div className="mb-4 rounded-2xl border border-slate-200/70 bg-white p-3 shadow-sm sm:p-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_repeat(4,minmax(0,1fr))]">
              <SearchInput value={searchQuery} onChange={setSearchQuery} placeholder="Search student, subject, topic or class" label="Search assessments" />
              <select
                aria-label="Filter by class"
                value={selectedClass}
                onChange={(e) => {
                  setSelectedClass(e.target.value);
                  setSelectedStudent("");
                }}
                className={inputClass}
              >
                <option value="">All classes</option>
                {classes.map((c) => (
                  <option key={c._id} value={c._id}>
                    {c.name}
                    {c.section ? ` ${c.section}` : ""}
                  </option>
                ))}
              </select>
              <select aria-label="Filter by student" value={selectedStudent} onChange={(e) => setSelectedStudent(e.target.value)} className={inputClass}>
                <option value="">{selectedClass ? "All students in class" : "All students"}</option>
                {studentOptions.map((s) => (
                  <option key={s._id} value={s._id}>
                    {fullName(s)}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter by subject"
                value={selectedSubject}
                onChange={(e) => {
                  setSelectedSubject(e.target.value);
                  setSelectedTopic("");
                }}
                className={inputClass}
              >
                <option value="">All subjects</option>
                {subjects.map((s) => (
                  <option key={s._id} value={s._id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <select aria-label="Filter by topic" value={selectedTopic} onChange={(e) => setSelectedTopic(e.target.value)} className={inputClass}>
                <option value="">All topics</option>
                <option value="none">No topic yet</option>
                {topicOptions.map((t) => (
                  <option key={t._id} value={t._id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            {filtersActive && (
              <div className="mt-3 flex items-center justify-between gap-3 text-sm">
                <p className="text-slate-500">
                  {filtered.length} matching record{filtered.length === 1 ? "" : "s"}
                </p>
                <button type="button" onClick={clearFilters} className="font-medium text-kc-navy hover:underline">
                  Clear filters
                </button>
              </div>
            )}
          </div>

          {filtered.length === 0 ? (
            <EmptyState icon={LineChart} title="No records match" text="Try a different class, student, subject, topic or search." action={<button type="button" onClick={clearFilters} className={btn.secondary}>Clear filters</button>} />
          ) : (
            <>
              <ul className="overflow-hidden rounded-2xl border border-slate-200/70 bg-white shadow-sm">
                {visible.map((a) => {
                  const score = Number(a.score) || 0;
                  const tone = band(score);
                  const open = expanded.has(a._id);
                  return (
                    <li key={a._id} className="border-b border-slate-100 last:border-b-0">
                      <div className="flex items-center gap-3 px-4 py-3 sm:gap-4 sm:px-5">
                        <button
                          type="button"
                          onClick={() => toggle(a._id)}
                          aria-expanded={open}
                          aria-label={`${open ? "Hide" : "Show"} details for ${fullName(a.student)}, ${a.subject?.name || "subject"}`}
                          className="flex min-w-0 flex-1 items-center gap-3 text-left sm:gap-4"
                        >
                          <ChevronDown className={`h-5 w-5 shrink-0 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              <span className="truncate font-semibold text-kc-ink">{fullName(a.student)}</span>
                              {a.subject?.name && <span className="rounded-full bg-kc-sky px-2 py-0.5 text-xs font-medium text-kc-navy">{a.subject.name}</span>}
                              {(a.topics || []).filter((t) => t?.name).slice(0, 3).map((t) => (
                                <span key={t._id} className="hidden rounded-full border border-slate-200 px-2 py-0.5 text-xs text-slate-600 sm:inline">
                                  {t.name}
                                </span>
                              ))}
                            </span>
                            <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                              {a.class?.name && <span>{a.class.name}</span>}
                              {a.week != null && <span>· Week {a.week}</span>}
                              {a.assessmentType && <span className="capitalize">· {a.assessmentType}</span>}
                              {a.date && (
                                <span className="hidden items-center gap-1 sm:inline-flex">
                                  · <CalendarDays className="h-3 w-3" aria-hidden="true" /> {new Date(a.date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}
                                </span>
                              )}
                            </span>
                          </span>
                          <span className="hidden w-32 shrink-0 sm:block" aria-hidden="true">
                            <span className="block h-1.5 overflow-hidden rounded-full bg-slate-100">
                              <span className={`block h-full rounded-full ${tone.bar}`} style={{ width: `${Math.max(0, Math.min(100, score))}%` }} />
                            </span>
                          </span>
                          <span className={`w-14 shrink-0 text-right font-display text-xl font-semibold tabular-nums ${tone.text}`}>{score}%</span>
                          <span className={`hidden w-12 shrink-0 rounded-lg py-1 text-center text-sm font-bold sm:block ${a.gradeLevel ? tone.chip : "text-slate-300"}`}>{a.gradeLevel || "—"}</span>
                        </button>
                        {canEdit && (
                          <div className="flex shrink-0 gap-0.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditing(a);
                                setShowModal(true);
                              }}
                              className={btn.icon}
                              aria-label="Edit assessment"
                              title="Edit"
                            >
                              <Edit2 className="h-4 w-4" />
                            </button>
                            <button type="button" onClick={() => setDeleteTarget(a)} className={`${btn.icon} hover:!bg-red-50 hover:!text-red-600`} aria-label="Delete assessment" title="Delete">
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        )}
                      </div>

                      {open && (
                        <div className="kc-anim-drop space-y-4 border-t border-slate-100 bg-kc-cream/40 px-4 py-4 sm:px-5 sm:pl-14">
                          <dl className="grid grid-cols-2 gap-2 text-sm sm:hidden">
                            <div className="rounded-xl bg-white px-3 py-2">
                              <dt className="text-xs text-slate-500">Grade</dt>
                              <dd className="font-semibold text-kc-ink">{a.gradeLevel || "—"}</dd>
                            </div>
                            <div className="rounded-xl bg-white px-3 py-2">
                              <dt className="text-xs text-slate-500">Date</dt>
                              <dd className="font-semibold text-kc-ink">{a.date ? new Date(a.date).toLocaleDateString() : "—"}</dd>
                            </div>
                          </dl>
                          {!!a.topics?.length && (
                            <p className="flex flex-wrap items-center gap-1.5 text-sm">
                              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Topics</span>
                              {a.topics.filter((t) => t?.name).map((t) => (
                                <span key={t._id} className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-xs text-slate-700">
                                  {t.name}
                                </span>
                              ))}
                            </p>
                          )}
                          {a.scoreSheet && canEdit && (
                            <button type="button" onClick={() => setSheetOpen(String(a.scoreSheet))} className={btn.secondary}>
                              <Table2 className="h-4 w-4" aria-hidden="true" /> Open class sheet{a.title ? `: ${a.title}` : ""}
                            </button>
                          )}
                          {a.remarks && (
                            <div className="rounded-xl border-l-4 border-kc-sun bg-white px-4 py-3">
                              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Remarks</p>
                              <p className="mt-1 text-sm text-slate-700">{a.remarks}</p>
                            </div>
                          )}
                          {a.student?._id && a.subject?._id && (
                            <TrendChart studentId={a.student._id} subjectId={a.subject._id} schoolId={activeSchoolId} userId={userId} />
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>

              <div className="flex flex-col items-center justify-between gap-2 sm:flex-row">
                <Pager page={currentPage} pageSize={pageSize} total={filtered.length} onPage={setPage} noun="records" />
                <label className="mt-5 flex items-center gap-2 text-sm text-slate-500">
                  Per page
                  <select value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))} className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-sm">
                    {[10, 25, 50].map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </>
          )}
        </>
      )}

      {showModal && (
        <AssessmentModal
          assessmentData={editing}
          schoolId={activeSchoolId}
          userId={userId}
          classes={classes}
          students={students}
          subjects={subjects}
          onClose={() => setShowModal(false)}
          onSave={() => {
            setShowModal(false);
            fetchData(activeSchoolId);
          }}
        />
      )}

      {deleteTarget && (
        <ConfirmDialog
          title="Delete this assessment?"
          message={`${fullName(deleteTarget.student)}'s ${deleteTarget.subject?.name || ""} score of ${deleteTarget.score}% will be permanently deleted.`}
          busy={deleting}
          onConfirm={handleDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
}
