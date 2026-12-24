"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { BookOpen, Copy, Edit2, FileSpreadsheet, Layers, Plus, School, Trash2, UserRound, Users } from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "@/context/AuthContext";
import ClassModal from "@/app/components/ClassModal";
import DuplicateClassModal from "@/app/components/DuplicateClassModal";
import ClassStudentsList from "@/app/components/ClassStudentsList";
import StudentDetailsModal from "@/app/components/StudentDetailsModal";
import { btn, ConfirmDialog, EmptyState, inputClass, LoadingBlock, PageHeader, SearchInput, StatTile } from "@/components/dashboard-ui";
import BulkImportModal from "@/components/dashboard-components/BulkImportModal";
import { cachedFetch } from "@/utils/clientCache";

const LEVEL_TINT: Record<string, string> = {
  nursery: "from-amber-400 to-orange-400",
  primary: "from-kc-navy to-[#2a78d6]",
  secondary: "from-violet-600 to-indigo-500",
};

const titleCase = (s?: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : "");
const teacherName = (t?: { firstName?: string; lastName?: string } | null) =>
  [t?.firstName, t?.lastName].filter(Boolean).join(" ") || "Not assigned";

export default function AllClassesPage() {
  const router = useRouter();
  const { isAdmin, isSchoolLeader, isLearningSpecialist, isTeacher } = useAuth();
  const canManage = isAdmin || isSchoolLeader || isLearningSpecialist;

  const [classes, setClasses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeSchoolId, setActiveSchoolId] = useState("");
  const [bulkOpen, setBulkOpen] = useState(false);
  const [userId, setUserId] = useState("");
  const [noSchool, setNoSchool] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [editingClass, setEditingClass] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [duplicateSource, setDuplicateSource] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [selectedStudentId, setSelectedStudentId] = useState(null);
  const [query, setQuery] = useState("");
  const [level, setLevel] = useState("all");
  // "no-teacher" / "no-subjects": the setup checklist links here with ?filter=...
  const [need, setNeed] = useState("all");
  // Classes that a subject lists (subjects can be linked from either side)
  const [linkedBySubject, setLinkedBySubject] = useState<Set<string>>(new Set());
  const [studentCounts, setStudentCounts] = useState<Record<string, number> | null>(null);
  const [openSubjects, setOpenSubjects] = useState<Set<string>>(new Set());

  const fetchClasses = useCallback(async (schoolId: string) => {
    try {
      setLoading(true);
      const [response, studentRes, subjectRes] = await Promise.all([
        cachedFetch(`/api/teacher/classes?schoolId=${schoolId}`),
        cachedFetch(`/api/teacher/students?schoolId=${schoolId}`),
        cachedFetch(`/api/teacher/subjects?schoolId=${schoolId}`).catch(() => null),
      ]);
      if (subjectRes?.ok) {
        const linked = new Set<string>();
        ((await subjectRes.json()).subjects || []).forEach((sub) => (sub.classes || []).forEach((c) => linked.add(String(c?._id || c))));
        setLinkedBySubject(linked);
      }
      if (!response.ok) throw new Error("Failed to fetch classes");
      const data = await response.json();
      setClasses(data.classes || []);
      // The stored per-class count isn't kept up to date, so count the actual students
      if (studentRes.ok) {
        const counts: Record<string, number> = {};
        ((await studentRes.json()).data || []).forEach((st) => {
          const id = st.class?._id || st.class;
          if (id) counts[id] = (counts[id] || 0) + 1;
        });
        setStudentCounts(counts);
      }
    } catch (error) {
      console.error("Error fetching classes:", error);
      toast.error("Failed to load classes");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const token = localStorage.getItem("token");
    if (!token) {
      router.push("/login");
      return;
    }
    // Admins who switched schools use activeSchoolId; everyone else has schoolId
    const schoolId = localStorage.getItem("activeSchoolId") || localStorage.getItem("schoolId");
    setUserId(localStorage.getItem("userId") || "");
    if (!schoolId) {
      setNoSchool(true);
      setLoading(false);
      return;
    }
    setActiveSchoolId(schoolId);
    const filter = new URLSearchParams(window.location.search).get("filter");
    if (filter === "no-teacher" || filter === "no-subjects") setNeed(filter);
    fetchClasses(schoolId);
  }, [router, fetchClasses]);

  const levels = useMemo(() => Array.from(new Set(classes.map((c) => c.level).filter(Boolean))), [classes]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return classes.filter(
      (c) =>
        (level === "all" || c.level === level) &&
        (need !== "no-teacher" || !c.classTeacher) &&
        (need !== "no-subjects" || (!(c.subjects?.length > 0) && !linkedBySubject.has(c._id))) &&
        (!q ||
          [c.name, c.section, teacherName(c.classTeacher), ...(c.subjects || []).map((s) => s.name)]
            .filter(Boolean)
            .some((v) => String(v).toLowerCase().includes(q)))
    );
  }, [classes, query, level, need, linkedBySubject]);

  const countFor = useCallback((c) => (studentCounts ? studentCounts[c._id] || 0 : c.numberOfStudents || 0), [studentCounts]);
  const totals = useMemo(
    () => ({
      classes: classes.length,
      students: classes.reduce((n, c) => n + countFor(c), 0),
      unassigned: classes.filter((c) => !c.classTeacher).length,
    }),
    [classes, countFor]
  );

  const handleDeleteClass = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const response = await fetch(`/api/teacher/classes/${deleteTarget._id}?schoolId=${activeSchoolId}`, { method: "DELETE" });
      if (!response.ok) throw new Error("Failed to delete class");
      setClasses((list) => list.filter((c) => c._id !== deleteTarget._id));
      toast.success(`${deleteTarget.name} deleted`);
      setDeleteTarget(null);
    } catch (error) {
      console.error("Error deleting class:", error);
      toast.error("Failed to delete class");
    } finally {
      setDeleting(false);
    }
  };

  if (loading) return <LoadingBlock label="Loading classes…" />;

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        eyebrow="Academics"
        title="Classes"
        subtitle={isTeacher ? "The classes you teach, with their students and subjects" : "Organise your school's classes, teachers and subjects"}
        actions={
          <>
            {canManage && !noSchool && (
              <button type="button" onClick={() => setBulkOpen(true)} className={btn.secondary}>
                <FileSpreadsheet className="h-4 w-4" aria-hidden="true" /> Upload
              </button>
            )}
            {canManage && !noSchool ? (
              <button
                type="button"
                onClick={() => {
                  setEditingClass(null);
                  setShowModal(true);
                }}
                className={btn.primary}
              >
                <Plus className="h-4 w-4" aria-hidden="true" /> Add class
              </button>
            ) : null}
          </>
        }
      />
      {bulkOpen && (
        <BulkImportModal kind="classes" schoolId={activeSchoolId} onClose={() => setBulkOpen(false)} onDone={() => fetchClasses(activeSchoolId)} />
      )}

      {noSchool ? (
        <EmptyState icon={School} title="Choose a school first" text="Pick a school with the school switcher at the top of the page to see its classes." />
      ) : classes.length === 0 ? (
        <EmptyState
          icon={Layers}
          title={isTeacher ? "No classes assigned yet" : "No classes yet"}
          text={isTeacher ? "You haven't been assigned to a class. Your school leader can assign you from Class Assignment." : "Create your first class to start adding students and subjects."}
          action={
            canManage ? (
              <button
                type="button"
                onClick={() => {
                  setEditingClass(null);
                  setShowModal(true);
                }}
                className={btn.primary}
              >
                <Plus className="h-4 w-4" aria-hidden="true" /> Create class
              </button>
            ) : null
          }
        />
      ) : (
        <>
          <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
            <StatTile icon={Layers} label="Classes" value={totals.classes} tone="navy" index={0} />
            <StatTile icon={Users} label="Students" value={totals.students} tone="leaf" index={1} />
            <StatTile icon={UserRound} label="Without a class teacher" value={totals.unassigned} tone={totals.unassigned ? "coral" : "slate"} index={2} />
          </div>

          <div className="mb-5 flex flex-col gap-3 sm:flex-row">
            <SearchInput value={query} onChange={setQuery} placeholder="Search classes, teachers or subjects" label="Search classes" />
            <select aria-label="Show classes" value={need} onChange={(e) => setNeed(e.target.value)} className={`${inputClass} sm:w-60`}>
              <option value="all">All classes</option>
              <option value="no-teacher">Without a class teacher</option>
              <option value="no-subjects">Without subjects</option>
            </select>
            {levels.length > 1 && (
              <div className="flex gap-1 overflow-x-auto rounded-xl bg-white p-1 ring-1 ring-slate-200" role="group" aria-label="Filter by level">
                {["all", ...levels].map((l) => (
                  <button
                    key={l}
                    type="button"
                    onClick={() => setLevel(l)}
                    aria-pressed={level === l}
                    className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition ${level === l ? "bg-kc-navy text-white" : "text-slate-600 hover:bg-slate-100"}`}
                  >
                    {l === "all" ? "All levels" : titleCase(l)}
                  </button>
                ))}
              </div>
            )}
          </div>

          {filtered.length === 0 ? (
            <EmptyState icon={Layers} title="No classes match" text="Try a different search, level or filter." action={<button type="button" onClick={() => { setQuery(""); setLevel("all"); setNeed("all"); }} className={btn.secondary}>Clear filters</button>} />
          ) : (
            <ul className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
              {filtered.map((classData, i) => (
                <li
                  key={classData._id}
                  className="flex flex-col overflow-hidden rounded-2xl border border-slate-200/70 bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-lg motion-safe:animate-kc-fade-up"
                  style={{ animationDelay: `${Math.min(i, 8) * 50}ms` }}
                >
                  <div className={`relative bg-gradient-to-br ${LEVEL_TINT[classData.level] || LEVEL_TINT.primary} px-5 py-4 text-white`}>
                    <div aria-hidden="true" className="absolute -right-6 -top-8 h-24 w-24 rounded-full bg-white/10" />
                    <h2 className="relative font-display text-xl font-semibold">{classData.name}</h2>
                    <p className="relative text-sm text-white/85">
                      {[titleCase(classData.level), classData.section && `Section ${classData.section}`].filter(Boolean).join(" · ") || "Class"}
                    </p>
                  </div>

                  <div className="flex flex-1 flex-col p-5">
                    <dl className="grid grid-cols-2 gap-3 text-sm">
                      <div className="rounded-xl bg-kc-cream/70 px-3 py-2">
                        <dt className="text-xs text-slate-500">Students</dt>
                        <dd className="font-semibold text-kc-ink">{countFor(classData)}</dd>
                      </div>
                      <div className="rounded-xl bg-kc-cream/70 px-3 py-2">
                        <dt className="text-xs text-slate-500">Class teacher</dt>
                        <dd className={`truncate font-semibold ${classData.classTeacher ? "text-kc-ink" : "text-rose-600"}`}>{teacherName(classData.classTeacher)}</dd>
                      </div>
                    </dl>

                    {classData.subjects?.length > 0 && (
                      <div className="mt-4">
                        <p className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-500">
                          <BookOpen className="h-3.5 w-3.5" aria-hidden="true" /> Subjects
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {(openSubjects.has(classData._id) ? classData.subjects : classData.subjects.slice(0, 6)).map((subject) => (
                            <span key={subject._id} className="rounded-full bg-kc-sky px-2.5 py-0.5 text-xs font-medium text-kc-navy">
                              {subject.name}
                              {subject.code && <span className="text-kc-navy/60"> · {subject.code}</span>}
                            </span>
                          ))}
                          {classData.subjects.length > 6 && (
                            <button
                              type="button"
                              onClick={() =>
                                setOpenSubjects((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(classData._id)) next.delete(classData._id);
                                  else next.add(classData._id);
                                  return next;
                                })
                              }
                              className="rounded-full px-2.5 py-0.5 text-xs font-semibold text-kc-navy hover:bg-kc-sky"
                            >
                              {openSubjects.has(classData._id) ? "Show fewer" : `+${classData.subjects.length - 6} more`}
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {classData.description && <p className="mt-4 text-sm text-slate-600">{classData.description}</p>}

                    <div className="mt-auto">
                      <ClassStudentsList classId={classData._id} schoolId={activeSchoolId} userId={userId} onStudentClick={setSelectedStudentId} />
                      {canManage && (
                        <div className="mt-3 flex gap-2 border-t border-slate-100 pt-3">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingClass(classData);
                              setShowModal(true);
                            }}
                            className={`${btn.ghost} flex-1`}
                          >
                            <Edit2 className="h-4 w-4" aria-hidden="true" /> Edit
                          </button>
                          <button type="button" onClick={() => setDuplicateSource(classData)} className={`${btn.ghost} flex-1`} aria-label={`Duplicate ${classData.name}`}>
                            <Copy className="h-4 w-4" aria-hidden="true" /> Duplicate
                          </button>
                          <button type="button" onClick={() => setDeleteTarget(classData)} className={`${btn.danger} flex-1`}>
                            <Trash2 className="h-4 w-4" aria-hidden="true" /> Delete
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {showModal && (
        <ClassModal
          classData={editingClass}
          schoolId={activeSchoolId}
          userId={userId}
          onClose={() => setShowModal(false)}
          onSave={() => {
            setShowModal(false);
            fetchClasses(activeSchoolId);
          }}
        />
      )}

      {duplicateSource && (
        <DuplicateClassModal
          source={duplicateSource}
          classes={classes}
          schoolId={activeSchoolId}
          userId={userId}
          canSetFees={isAdmin || isSchoolLeader}
          onClose={() => setDuplicateSource(null)}
          onDone={() => {
            setDuplicateSource(null);
            fetchClasses(activeSchoolId);
          }}
        />
      )}

      {deleteTarget && (
        <ConfirmDialog
          title={`Delete ${deleteTarget.name}?`}
          message="The class will be removed from your school's lists. An administrator can restore it from Deleted Classes."
          busy={deleting}
          onConfirm={handleDeleteClass}
          onCancel={() => setDeleteTarget(null)}
        />
      )}

      {selectedStudentId && (
        <StudentDetailsModal studentId={selectedStudentId} schoolId={activeSchoolId} userId={userId} onClose={() => setSelectedStudentId(null)} />
      )}
    </div>
  );
}
