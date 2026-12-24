"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { BookOpen, Clock, Edit2, FileSpreadsheet, Plus, School, Trash2, UserRound } from "lucide-react";
import toast from "react-hot-toast";
import SubjectModal from "@/app/components/SubjectModal";
import { useAuth } from "@/context/AuthContext";
import { btn, ConfirmDialog, EmptyState, inputClass, LoadingBlock, PageHeader, SearchInput } from "@/components/dashboard-ui";
import BulkImportModal from "@/components/dashboard-components/BulkImportModal";

// Cycle soft accents so the grid is easy to scan
const ACCENTS = [
  "bg-kc-sky text-kc-navy",
  "bg-emerald-50 text-emerald-700",
  "bg-amber-50 text-amber-700",
  "bg-violet-50 text-violet-700",
  "bg-rose-50 text-rose-700",
  "bg-teal-50 text-teal-700",
];

const TYPE_STYLE: Record<string, string> = {
  formative: "bg-emerald-50 text-emerald-700",
  summative: "bg-violet-50 text-violet-700",
};

export default function AllSubjectsPage() {
  const router = useRouter();
  const { isAdmin, isSchoolLeader, isLearningSpecialist } = useAuth();
  const canManage = isAdmin || isSchoolLeader || isLearningSpecialist;

  const [subjects, setSubjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeSchoolId, setActiveSchoolId] = useState("");
  const [bulkOpen, setBulkOpen] = useState(false);
  const [userId, setUserId] = useState("");
  const [noSchool, setNoSchool] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [editingSubject, setEditingSubject] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [query, setQuery] = useState("");
  // Only subjects without a teacher (the setup checklist links here with ?filter=no-teacher)
  const [noTeacher, setNoTeacher] = useState(false);

  const fetchSubjects = useCallback(async (schoolId: string) => {
    try {
      setLoading(true);
      const response = await fetch(`/api/teacher/subjects?schoolId=${schoolId}`);
      if (!response.ok) throw new Error("Failed to fetch subjects");
      const data = await response.json();
      setSubjects(data.subjects || []);
    } catch (error) {
      console.error("Error fetching subjects:", error);
      toast.error("Failed to load subjects");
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
    if (new URLSearchParams(window.location.search).get("filter") === "no-teacher") setNoTeacher(true);
    fetchSubjects(schoolId);
  }, [router, fetchSubjects]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = noTeacher ? subjects.filter((s) => !s.teacher) : subjects;
    if (!q) return list;
    return list.filter((s) =>
      [s.name, s.code, s.description, s.teacher?.firstName, s.teacher?.lastName].filter(Boolean).some((v) => String(v).toLowerCase().includes(q))
    );
  }, [subjects, query, noTeacher]);

  const openNew = () => {
    setEditingSubject(null);
    setShowModal(true);
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const response = await fetch(`/api/teacher/subjects/${deleteTarget._id}?schoolId=${activeSchoolId}`, { method: "DELETE" });
      if (!response.ok) throw new Error("Failed to delete subject");
      setSubjects((list) => list.filter((s) => s._id !== deleteTarget._id));
      toast.success(`${deleteTarget.name} deleted`);
      setDeleteTarget(null);
    } catch (error) {
      console.error("Error deleting subject:", error);
      toast.error("Failed to delete subject");
    } finally {
      setDeleting(false);
    }
  };

  if (loading) return <LoadingBlock label="Loading subjects…" />;

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        eyebrow="Academics"
        title="Subjects"
        subtitle={`${subjects.length} subject${subjects.length === 1 ? "" : "s"} taught at your school`}
        actions={
          <>
            {canManage && !noSchool && (
              <button type="button" onClick={() => setBulkOpen(true)} className={btn.secondary}>
                <FileSpreadsheet className="h-4 w-4" aria-hidden="true" /> Upload
              </button>
            )}
            {canManage && !noSchool ? (
              <button type="button" onClick={openNew} className={btn.primary}>
                <Plus className="h-4 w-4" aria-hidden="true" /> Add subject
              </button>
            ) : null}
          </>
        }
      />
      {bulkOpen && (
        <BulkImportModal kind="subjects" schoolId={activeSchoolId} onClose={() => setBulkOpen(false)} onDone={() => fetchSubjects(activeSchoolId)} />
      )}

      {noSchool ? (
        <EmptyState icon={School} title="Choose a school first" text="Pick a school with the school switcher at the top of the page to see its subjects." />
      ) : subjects.length === 0 ? (
        <EmptyState
          icon={BookOpen}
          title="No subjects yet"
          text="Add the subjects your school teaches, then link them to classes and teachers."
          action={
            canManage ? (
              <button type="button" onClick={openNew} className={btn.primary}>
                <Plus className="h-4 w-4" aria-hidden="true" /> Create subject
              </button>
            ) : null
          }
        />
      ) : (
        <>
          <div className="mb-5 flex max-w-2xl flex-col gap-3 sm:flex-row">
            <SearchInput value={query} onChange={setQuery} placeholder="Search subjects, codes or teachers" label="Search subjects" />
            <select aria-label="Show subjects" value={noTeacher ? "no-teacher" : "all"} onChange={(e) => setNoTeacher(e.target.value === "no-teacher")} className={`${inputClass} sm:w-56`}>
              <option value="all">All subjects</option>
              <option value="no-teacher">Without a teacher</option>
            </select>
          </div>

          {filtered.length === 0 ? (
            <EmptyState icon={BookOpen} title="No subjects match" text={query ? `Nothing found for “${query}”.` : "Every subject has a teacher."} action={<button type="button" onClick={() => { setQuery(""); setNoTeacher(false); }} className={btn.secondary}>Clear filters</button>} />
          ) : (
            <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {filtered.map((subject, i) => {
                const teacher = [subject.teacher?.firstName, subject.teacher?.lastName].filter(Boolean).join(" ");
                return (
                  <li
                    key={subject._id}
                    className="group flex flex-col rounded-2xl border border-slate-200/70 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-lg motion-safe:animate-kc-fade-up"
                    style={{ animationDelay: `${Math.min(i, 9) * 40}ms` }}
                  >
                    <div className="flex items-start gap-3">
                      <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl font-display text-lg font-semibold ${ACCENTS[i % ACCENTS.length]}`} aria-hidden="true">
                        {subject.name?.charAt(0)?.toUpperCase() || "S"}
                      </span>
                      <div className="min-w-0 flex-1">
                        <h2 className="truncate font-semibold text-kc-ink">{subject.name}</h2>
                        <p className="text-xs text-slate-500">{subject.code || "No code"}</p>
                      </div>
                      {subject.assessmentType && (
                        <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${TYPE_STYLE[subject.assessmentType] || "bg-slate-100 text-slate-600"}`}>
                          {subject.assessmentType}
                        </span>
                      )}
                    </div>

                    <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-sm text-slate-600">
                      <span className="flex items-center gap-1.5">
                        <UserRound className="h-4 w-4 text-slate-400" aria-hidden="true" />
                        {teacher || <span className="text-slate-400">No teacher yet</span>}
                      </span>
                      {subject.creditHours > 0 && (
                        <span className="flex items-center gap-1.5">
                          <Clock className="h-4 w-4 text-slate-400" aria-hidden="true" /> {subject.creditHours} min lessons
                        </span>
                      )}
                    </div>

                    {subject.description && <p className="mt-3 line-clamp-2 flex-1 text-sm text-slate-500">{subject.description}</p>}
                    <div className="flex-1" aria-hidden="true" />

                    {canManage && (
                      <div className="mt-4 flex gap-2 border-t border-slate-100 pt-3">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingSubject(subject);
                            setShowModal(true);
                          }}
                          className={`${btn.ghost} flex-1`}
                        >
                          <Edit2 className="h-4 w-4" aria-hidden="true" /> Edit
                        </button>
                        <button type="button" onClick={() => setDeleteTarget(subject)} className={`${btn.danger} flex-1`}>
                          <Trash2 className="h-4 w-4" aria-hidden="true" /> Delete
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      {showModal && (
        <SubjectModal
          subjectData={editingSubject}
          schoolId={activeSchoolId}
          userId={userId}
          onClose={() => setShowModal(false)}
          onSave={() => {
            setShowModal(false);
            fetchSubjects(activeSchoolId);
          }}
        />
      )}

      {deleteTarget && (
        <ConfirmDialog
          title={`Delete ${deleteTarget.name}?`}
          message="The subject will be removed from your school's lists. An administrator can restore it from Deleted Subjects."
          busy={deleting}
          onConfirm={handleDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
}
