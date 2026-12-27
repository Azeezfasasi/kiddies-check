"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { BookOpen, CreditCard, Edit2, Eye, FileSpreadsheet, GraduationCap, History, MessageSquare, Plus, QrCode, School, Trash2, UserPlus, Users } from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "@/context/AuthContext";
import StudentModal from "@/app/components/StudentModal";
import StudentDetailsModal from "@/app/components/StudentDetailsModal";
import { HealthBadge, useHealthFlags } from "@/components/health/HealthBadge";
import HealthRecordModal from "@/components/health/HealthRecordModal";
import ParentAssignmentModal from "@/app/components/ParentAssignmentModal";
import ParentProfileModal from "@/app/components/ParentProfileModal";
import StudentFeedbackPanel from "@/app/components/StudentFeedbackPanel";
import QRCodeDisplay from "@/app/components/QRCodeDisplay";
import AccessCard from "@/app/components/AccessCard";
import NotebookUploadModal from "@/app/components/NotebookUploadModal";
import { ActionMenu, btn, ConfirmDialog, EmptyState, inputClass, LoadingBlock, PageHeader, Pager, SearchInput, StatTile } from "@/components/dashboard-ui";
import BulkImportModal from "@/components/dashboard-components/BulkImportModal";
import { cachedFetch } from "@/utils/clientCache";

const PAGE_SIZE = 10;
const AVATAR_TINTS = ["bg-kc-sky text-kc-navy", "bg-emerald-50 text-emerald-700", "bg-amber-50 text-amber-700", "bg-violet-50 text-violet-700", "bg-rose-50 text-rose-700"];

const fullName = (p?: { firstName?: string; lastName?: string } | null) => [p?.firstName, p?.lastName].filter(Boolean).join(" ");
const initials = (p?: { firstName?: string; lastName?: string } | null) => `${p?.firstName?.[0] || ""}${p?.lastName?.[0] || ""}`.toUpperCase() || "?";
const schoolTypeLabel = (t?: string) => (t === "my-childs-school" ? "School" : t === "home-school" ? "Home school" : "");

const calculateAge = (dob?: string) => {
  if (!dob) return null;
  const birth = new Date(dob);
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  const m = today.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) age--;
  return age >= 0 ? age : null;
};

// A student as the students API returns it; only the fields this page reads are named.
interface StudentRow {
  _id: string;
  firstName?: string;
  lastName?: string;
  gradeLevel?: string;
  class?: { _id?: string; name?: string } | null;
  parent?: { _id: string; firstName?: string; lastName?: string } | null;
  [key: string]: unknown;
}

type Modal =
  | { kind: "edit"; student: StudentRow }
  | { kind: "add" }
  | { kind: "details"; student: StudentRow }
  | { kind: "parent-assign"; student: StudentRow }
  | { kind: "parent-profile"; parentId: string }
  | { kind: "feedback"; student: StudentRow }
  | { kind: "qr"; student: StudentRow }
  | { kind: "card"; student: StudentRow }
  | { kind: "notebook"; student: StudentRow }
  | { kind: "delete"; student: StudentRow }
  | null;

export default function AllStudentsPage() {
  const router = useRouter();
  const { isAdmin, isSchoolLeader, isLearningSpecialist } = useAuth();
  const canManage = isAdmin || isSchoolLeader || isLearningSpecialist;

  const [students, setStudents] = useState([]);
  const [classes, setClasses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeSchoolId, setActiveSchoolId] = useState("");
  const health = useHealthFlags({ schoolId: activeSchoolId });
  const [healthOpen, setHealthOpen] = useState<string | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [userId, setUserId] = useState("");
  const [schoolName, setSchoolName] = useState("");
  const [noSchool, setNoSchool] = useState(false);
  const [selectedClass, setSelectedClass] = useState("all");
  // "none": students without a parent linked (the setup checklist links here with ?filter=no-parent)
  const [parentFilter, setParentFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(1);
  const [modal, setModal] = useState<Modal>(null);
  const [deleting, setDeleting] = useState(false);

  // After a student is saved or linked to a parent only the students change, so `withClasses` is
  // false then: the classes list (no student data in it) isn't requested again
  const fetchData = useCallback(async (schoolId: string, withClasses = true) => {
    try {
      setLoading(true);
      const [classRes, studentRes] = await Promise.all([
        withClasses ? cachedFetch(`/api/teacher/classes?schoolId=${schoolId}`) : null,
        cachedFetch(`/api/teacher/students?schoolId=${schoolId}`),
      ]);
      if (classRes?.ok) setClasses((await classRes.json()).classes || []);
      if (!studentRes.ok) throw new Error("Failed to fetch students");
      setStudents((await studentRes.json()).data || []);
    } catch (error) {
      console.error("Error fetching data:", error);
      toast.error("Failed to load students");
    } finally {
      setLoading(false);
    }
  }, []);

  // A pupil to open the feedback of, from a notification link
  const linkedFeedback = useRef<string | null>(null);

  useEffect(() => {
    if (!localStorage.getItem("token")) {
      router.push("/login");
      return;
    }
    const schoolId = localStorage.getItem("activeSchoolId") || localStorage.getItem("schoolId");
    setUserId(localStorage.getItem("userId") || "");
    setSchoolName(localStorage.getItem("schoolName") || "");
    if (!schoolId) {
      setNoSchool(true);
      setLoading(false);
      return;
    }
    setActiveSchoolId(schoolId);
    // Links from the setup checklist open the list already filtered
    const filter = new URLSearchParams(window.location.search).get("filter");
    if (filter === "no-class") setSelectedClass("none");
    if (filter === "no-parent") setParentFilter("none");
    // A feedback-reply notification links here with ?student=<id>&view=feedback
    const params = new URLSearchParams(window.location.search);
    if (params.get("view") === "feedback" && params.get("student")) {
      linkedFeedback.current = params.get("student");
      window.history.replaceState(null, "", window.location.pathname);
    }
    fetchData(schoolId);
  }, [router, fetchData]);

  // Opens that pupil's feedback once the list has loaded (only a pupil this person can see)
  useEffect(() => {
    if (loading || !linkedFeedback.current) return;
    const student = students.find((s) => String(s._id) === linkedFeedback.current);
    linkedFeedback.current = null;
    if (student) setModal({ kind: "feedback", student });
    else toast.error("That pupil isn't in your list.");
  }, [loading, students]);

  // A student whose class was deleted has no class, like one who never had one (same as the setup checklist)
  const activeClassIds = useMemo(() => new Set(classes.map((c) => c._id)), [classes]);
  const hasClass = useCallback((s: StudentRow) => !!s.class?._id && (classes.length === 0 || activeClassIds.has(s.class._id)), [classes.length, activeClassIds]);
  const classLabel = (s: StudentRow) => (hasClass(s) ? s.class?.name : s.class?.name ? `No class (${s.class.name} was deleted)` : "");

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return students.filter((s) => {
      if (selectedClass === "none" ? hasClass(s) : selectedClass !== "all" && s.class?._id !== selectedClass) return false;
      if (parentFilter === "none" && s.parent) return false;
      if (!q) return true;
      const age = calculateAge(s.dateOfBirth);
      return [fullName(s), s.enrollmentNo, schoolTypeLabel(s.schoolType), fullName(s.parent), age != null ? String(age) : ""]
        .filter(Boolean)
        .some((v) => v.toLowerCase().includes(q));
    });
  }, [students, selectedClass, parentFilter, searchQuery, hasClass]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const visible = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const withoutParent = students.filter((s) => !s.parent).length;

  const actionsFor = (student) =>
    [
      // Came from another school: their records there, read-only
      ...(student.transferredIn?.student
        ? [{ label: "Previous school records", icon: History, onClick: () => router.push(`/dashboard/student-history/${student._id}`) }]
        : []),
      { label: "Upload notebook", icon: BookOpen, onClick: () => setModal({ kind: "notebook", student }) },
      { label: "Access card", icon: CreditCard, onClick: () => setModal({ kind: "card", student }) },
      ...(canManage
        ? [
            { label: "Attendance QR code", icon: QrCode, onClick: () => setModal({ kind: "qr", student }) },
            { label: student.parent ? "Change parent" : "Assign parent", icon: UserPlus, onClick: () => setModal({ kind: "parent-assign", student }) },
            { label: "Edit student", icon: Edit2, onClick: () => setModal({ kind: "edit", student }) },
            { label: "Delete student", icon: Trash2, onClick: () => setModal({ kind: "delete", student }), danger: true },
          ]
        : []),
    ];

  const handleDelete = async (student) => {
    setDeleting(true);
    try {
      const response = await fetch(`/api/teacher/students/${student._id}?schoolId=${activeSchoolId}`, { method: "DELETE" });
      if (!response.ok) throw new Error("Failed to delete student");
      setStudents((list) => list.filter((s) => s._id !== student._id));
      toast.success(`${fullName(student)} deleted`);
      setModal(null);
    } catch (error) {
      console.error("Error deleting student:", error);
      toast.error("Failed to delete student");
    } finally {
      setDeleting(false);
    }
  };

  const ParentCell = ({ student }) =>
    student.parent ? (
      <button
        type="button"
        onClick={() => setModal({ kind: "parent-profile", parentId: student.parent._id })}
        className="flex min-w-0 items-center gap-2 rounded-lg p-1 text-left transition hover:bg-emerald-50"
      >
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-[11px] font-semibold text-emerald-800">{initials(student.parent)}</span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium text-emerald-800">{fullName(student.parent)}</span>
          {student.parent.email && <span className="block truncate text-xs text-slate-500">{student.parent.email}</span>}
        </span>
      </button>
    ) : canManage ? (
      <button type="button" onClick={() => setModal({ kind: "parent-assign", student })} className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-700 transition hover:bg-amber-100">
        <UserPlus className="h-3.5 w-3.5" aria-hidden="true" /> Assign parent
      </button>
    ) : (
      <span className="text-sm text-slate-400">Not linked</span>
    );

  if (loading) return <LoadingBlock label="Loading students…" />;

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        eyebrow="Academics"
        title="Students"
        subtitle="Every student at your school, with their class and parent"
        actions={
          <>
            {canManage && !noSchool && (
              <button type="button" onClick={() => setBulkOpen(true)} className={btn.secondary}>
                <FileSpreadsheet className="h-4 w-4" aria-hidden="true" /> Upload
              </button>
            )}
            {canManage && !noSchool ? (
              <button type="button" onClick={() => setModal({ kind: "add" })} className={btn.primary}>
                <Plus className="h-4 w-4" aria-hidden="true" /> Add student
              </button>
            ) : null}
          </>
        }
      />
      {bulkOpen && (
        <BulkImportModal kind="students" schoolId={activeSchoolId} onClose={() => setBulkOpen(false)} onDone={() => fetchData(activeSchoolId)} />
      )}

      {noSchool ? (
        <EmptyState icon={School} title="Choose a school first" text="Pick a school with the school switcher at the top of the page to see its students." />
      ) : students.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No students yet"
          text="Add your first student, then link them to a class and a parent."
          action={
            canManage ? (
              <button type="button" onClick={() => setModal({ kind: "add" })} className={btn.primary}>
                <Plus className="h-4 w-4" aria-hidden="true" /> Add student
              </button>
            ) : null
          }
        />
      ) : (
        <>
          <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
            <StatTile icon={Users} label="Students" value={students.length} tone="navy" index={0} />
            <StatTile icon={GraduationCap} label="Classes" value={classes.length} tone="violet" index={1} />
            <StatTile icon={UserPlus} label="Without a linked parent" value={withoutParent} tone={withoutParent ? "sun" : "slate"} index={2} />
          </div>

          <div className="mb-4 flex flex-col gap-3 sm:flex-row">
            <SearchInput
              value={searchQuery}
              onChange={(v) => {
                setSearchQuery(v);
                setPage(1);
              }}
              placeholder="Search by name, enrolment number, parent or age"
              label="Search students"
            />
            <select
              aria-label="Filter by class"
              value={selectedClass}
              onChange={(e) => {
                setSelectedClass(e.target.value);
                setPage(1);
              }}
              className={`${inputClass} sm:w-56`}
            >
              <option value="all">All classes</option>
              <option value="none">No class</option>
              {classes.map((cls) => (
                <option key={cls._id} value={cls._id}>
                  {cls.name}
                  {cls.section ? ` ${cls.section}` : ""}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by parent"
              value={parentFilter}
              onChange={(e) => {
                setParentFilter(e.target.value);
                setPage(1);
              }}
              className={`${inputClass} sm:w-52`}
            >
              <option value="all">All parents</option>
              <option value="none">No parent linked</option>
            </select>
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              icon={Users}
              title="No students match"
              text="Try a different search, class or parent filter."
              action={
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setSelectedClass("all");
                    setParentFilter("all");
                  }}
                  className={btn.secondary}
                >
                  Clear filters
                </button>
              }
            />
          ) : (
            <>
              {/* Desktop table */}
              <div className="hidden overflow-hidden rounded-2xl border border-slate-200/70 bg-white shadow-sm md:block">
                <table className="w-full text-left">
                  <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th scope="col" className="px-5 py-3">Student</th>
                      <th scope="col" className="px-5 py-3">Class</th>
                      <th scope="col" className="px-5 py-3">Parent</th>
                      <th scope="col" className="px-5 py-3">Enrolment</th>
                      <th scope="col" className="px-5 py-3 text-right"><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visible.map((student, i) => {
                      const age = calculateAge(student.dateOfBirth);
                      return (
                        <tr key={student._id} className="transition-colors hover:bg-kc-cream/50">
                          <td className="px-5 py-3">
                            <div className="flex items-center gap-2">
                            <button type="button" onClick={() => setModal({ kind: "details", student })} className="flex items-center gap-3 text-left">
                              <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${AVATAR_TINTS[i % AVATAR_TINTS.length]}`}>{initials(student)}</span>
                              <span className="min-w-0">
                                <span className="block font-semibold text-kc-ink hover:text-kc-navy hover:underline">{fullName(student)}</span>
                                <span className="block text-xs capitalize text-slate-500">
                                  {[student.gender, age != null && `${age} yrs`, schoolTypeLabel(student.schoolType), student.transferredIn?.student && "transferred in"].filter(Boolean).join(" · ") || "—"}
                                </span>
                              </span>
                            </button>
                            <HealthBadge flag={health.flags[student._id]} onClick={() => setHealthOpen(student._id)} />
                            </div>
                          </td>
                          <td className="px-5 py-3">
                            {hasClass(student) ? (
                              <span className="rounded-full bg-kc-sky px-2.5 py-1 text-xs font-medium text-kc-navy">{student.class.name}</span>
                            ) : (
                              <span className="text-sm text-slate-400">{classLabel(student) || "No class"}</span>
                            )}
                          </td>
                          <td className="max-w-[15rem] px-5 py-3">
                            <ParentCell student={student} />
                          </td>
                          <td className="px-5 py-3 text-sm text-slate-600">{student.enrollmentNo || "—"}</td>
                          <td className="px-5 py-3">
                            <div className="flex items-center justify-end gap-1">
                              <button type="button" onClick={() => setModal({ kind: "details", student })} className={btn.icon} title="View profile" aria-label={`View ${fullName(student)}`}>
                                <Eye className="h-4 w-4" />
                              </button>
                              <button type="button" onClick={() => setModal({ kind: "feedback", student })} className={btn.icon} title="Feedback" aria-label={`Feedback for ${fullName(student)}`}>
                                <MessageSquare className="h-4 w-4" />
                              </button>
                              <ActionMenu label={`More actions for ${fullName(student)}`} items={actionsFor(student)} />
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile cards */}
              <ul className="space-y-3 md:hidden">
                {visible.map((student, i) => (
                  <li key={student._id} className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm">
                    <div className="flex items-start gap-3">
                      <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${AVATAR_TINTS[i % AVATAR_TINTS.length]}`}>{initials(student)}</span>
                      <div className="min-w-0 flex-1">
                        <p className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate font-semibold text-kc-ink">{fullName(student)}</span>
                          <HealthBadge flag={health.flags[student._id]} onClick={() => setHealthOpen(student._id)} compact />
                        </p>
                        <p className="text-xs text-slate-500">
                          {[classLabel(student) || "No class", student.enrollmentNo].filter(Boolean).join(" · ")}
                        </p>
                      </div>
                      <ActionMenu label={`More actions for ${fullName(student)}`} items={actionsFor(student)} />
                    </div>
                    <div className="mt-3 rounded-xl bg-kc-cream/60 px-2 py-1.5">
                      <ParentCell student={student} />
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      <button type="button" onClick={() => setModal({ kind: "details", student })} className={btn.secondary}>
                        <Eye className="h-4 w-4" aria-hidden="true" /> Profile
                      </button>
                      <button type="button" onClick={() => setModal({ kind: "feedback", student })} className={btn.secondary}>
                        <MessageSquare className="h-4 w-4" aria-hidden="true" /> Feedback
                      </button>
                    </div>
                  </li>
                ))}
              </ul>

              <Pager page={currentPage} pageSize={PAGE_SIZE} total={filtered.length} onPage={setPage} noun="students" />
            </>
          )}
        </>
      )}

      {/* Modals */}
      {(modal?.kind === "add" || modal?.kind === "edit") && (
        <StudentModal
          studentData={modal.kind === "edit" ? modal.student : null}
          schoolId={activeSchoolId}
          userId={userId}
          classes={classes}
          onClose={() => setModal(null)}
          onSave={() => {
            setModal(null);
            fetchData(activeSchoolId, false);
          }}
        />
      )}
      {modal?.kind === "details" && (
        <StudentDetailsModal studentId={modal.student._id} schoolId={activeSchoolId} userId={userId} onClose={() => setModal(null)} />
      )}
      {modal?.kind === "parent-assign" && (
        <ParentAssignmentModal
          studentData={modal.student}
          schoolId={activeSchoolId}
          userId={userId}
          onClose={() => setModal(null)}
          onAssign={() => {
            setModal(null);
            fetchData(activeSchoolId, false);
          }}
        />
      )}
      {healthOpen && <HealthRecordModal studentId={healthOpen} onClose={() => setHealthOpen(null)} onSaved={health.reload} />}
      {modal?.kind === "parent-profile" && <ParentProfileModal parentId={modal.parentId} onClose={() => setModal(null)} />}
      {modal?.kind === "feedback" && (
        <StudentFeedbackPanel studentId={modal.student._id} studentName={fullName(modal.student)} schoolId={activeSchoolId} userId={userId} onClose={() => setModal(null)} />
      )}
      {modal?.kind === "qr" && (
        <QRCodeDisplay studentId={modal.student._id} schoolId={activeSchoolId} userId={userId} studentName={fullName(modal.student)} onClose={() => setModal(null)} />
      )}
      {modal?.kind === "card" && (
        <AccessCard
          student={{
            ...modal.student,
            name: fullName(modal.student),
            className: modal.student.class?.name,
            gradeLevel: modal.student.gradeLevel || modal.student.class?.name,
          }}
          schoolName={schoolName || "School"}
          schoolId={activeSchoolId}
          userId={userId}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.kind === "notebook" && (
        <NotebookUploadModal
          studentId={modal.student._id}
          studentName={fullName(modal.student)}
          schoolId={activeSchoolId}
          userId={userId}
          onClose={() => setModal(null)}
          onUploadSuccess={() => {}}
        />
      )}
      {modal?.kind === "delete" && (
        <ConfirmDialog
          title={`Delete ${fullName(modal.student)}?`}
          message="The student will be removed from class lists. An administrator can restore them from Deleted Students."
          busy={deleting}
          onConfirm={() => handleDelete(modal.student)}
          onCancel={() => setModal(null)}
        />
      )}
    </div>
  );
}
