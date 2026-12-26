"use client";

import { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { Users, MessageSquare, TrendingUp, Clock, FileText, GraduationCap, Wallet, ChevronRight, Hash, Mail, School } from "lucide-react";
import toast from "react-hot-toast";
import StudentDetailsModal from "@/app/components/StudentDetailsModal";
import StudentFeedbackPanel from "@/app/components/StudentFeedbackPanel";
import StudentNotebookGallery from "@/app/components/StudentNotebookGallery";
import StudentReportCardsPanel from "@/app/components/StudentReportCardsPanel";
import StudentExamResultsPanel from "@/app/components/StudentExamResultsPanel";
import StudentFeesPanel from "@/app/components/StudentFeesPanel";
import { LoadingBlock, PageHeader } from "@/components/dashboard-ui";
import { useAuth } from "@/context/AuthContext";

export default function MyChildrenPage() {
  const router = useRouter();
  const { user: authUser, loading: authLoading } = useAuth();
  const [students, setStudents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeSchoolId, setActiveSchoolId] = useState("");
  const [userId, setUserId] = useState("");
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [showDetailsModal, setShowDetailsModal] = useState(false);
  const [showFeedback, setShowFeedback] = useState(false);
  const [showReportCards, setShowReportCards] = useState(false);
  const [showExamResults, setShowExamResults] = useState(false);
  const [showFees, setShowFees] = useState(false);
  const [feedbackData, setFeedbackData] = useState([]);
  const [feedbackLoadingFeedback, setLoadingFeedback] = useState(false);
  const [currentChildId, setCurrentChildId] = useState("");
  // Opened from a notification: which part of the child's details to show
  const [detailsFocus, setDetailsFocus] = useState("");

  // Each child's own school (children can attend different schools)
  const schoolIdOf = (student) => student?.school?._id || student?.school || activeSchoolId;
  const hasSeveralSchools = new Set(students.map((s) => String(s.school?._id || s.school))).size > 1;

  useEffect(() => {
    if (authLoading) return;
    const schoolId = localStorage.getItem("activeSchoolId") || localStorage.getItem("schoolId");
    const userId = localStorage.getItem("userId");
    const token = localStorage.getItem("token");

    if (!token) {
      router.push("/login");
      return;
    }
    // This page is for parents; anyone else goes back to their dashboard. Uses the signed-in
    // account's role, not the stored copy, which can be left over from an earlier sign-in.
    const userRole = authUser?.role || localStorage.getItem("userRole");
    if (userRole && userRole !== "parent") {
      router.push("/dashboard");
      return;
    }

    // The children list doesn't depend on a school: a parent's children can attend several
    const usableSchoolId = schoolId && schoolId !== "null" && schoolId !== "undefined" ? schoolId : "";
    setActiveSchoolId(usableSchoolId);
    setUserId(userId || "");
    fetchMyChildren(usableSchoolId, userId || "");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once the account is known
  }, [authLoading, authUser?.role]);

  const fetchMyChildren = useCallback(async (schoolId, userId) => {
    try {
      setLoading(true);
      // Every child linked to this parent, whichever school they attend
      const response = await fetch(
        `/api/parent/students`,
        {
          headers: { 
            ...(userId ? { "x-user-id": userId } : {}),
          },
        }
      );

      if (!response.ok) {
        throw new Error("Failed to fetch students");
      }

      const data = await response.json();
      setStudents(data.students || []);
      setCurrentChildId((current) => current || data.students?.[0]?._id || "");
      openFromLink(data.students || []);
    } catch (error) {
      console.error("Error fetching students:", error);
      toast.error("Failed to load your children");
    } finally {
      setLoading(false);
    }
  }, []);

  /**
   * A notification link such as ?child=<id>&view=attendance opens that part of the child's page
   * (attendance, report-cards, results or fees), but only for one of this parent's own children
   * (the server checks again when the panel loads).
   */
  const openFromLink = (list) => {
    const params = new URLSearchParams(window.location.search);
    const childId = params.get("child");
    const view = params.get("view");
    if (!childId && !view) return;
    window.history.replaceState(null, "", window.location.pathname);
    if (!childId) return;
    const child = list.find((s) => String(s._id) === childId);
    if (!child) {
      toast.error("That child isn't linked to your account.");
      return;
    }
    setSelectedStudent(child);
    if (view === "report-cards") return setShowReportCards(true);
    if (view === "results") return setShowExamResults(true);
    if (view === "fees") return setShowFees(true);
    setDetailsFocus(view === "attendance" ? "attendance" : "");
    setShowDetailsModal(true);
  };

  const handleViewStudent = (student) => {
    setDetailsFocus("");
    setSelectedStudent(student);
    setShowDetailsModal(true);
  };

  const handleViewReportCards = (student) => {
    setSelectedStudent(student);
    setShowReportCards(true);
  };

  const handleViewExamResults = (student) => {
    setSelectedStudent(student);
    setShowExamResults(true);
  };


  const handleViewFeedback = async (student) => {
    setSelectedStudent(student);
    setLoadingFeedback(true);
    try {
      const response = await fetch(
        `/api/teacher/feedback?studentId=${student._id}&schoolId=${schoolIdOf(student)}`,
        {
          headers: { "x-user-id": userId },
        }
      );

      if (response.ok) {
        const data = await response.json();
        setFeedbackData(data.feedback || []);
      }
    } catch (error) {
      console.error("Error fetching feedback:", error);
      toast.error("Failed to load feedback");
    } finally {
      setLoadingFeedback(false);
      setShowFeedback(true);
    }
  };

  if (loading) return <LoadingBlock label="Loading your children…" />;

  return (
    <div>
      <div className="max-w-6xl mx-auto">
        <PageHeader eyebrow="Your family" title="My children" subtitle="Follow each child's progress and stay in touch with their school" />

        {/* Students */}
        {students.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-12 text-center">
            <Users className="w-16 h-16 text-slate-300 mx-auto mb-4" />
            <h2 className="text-xl font-semibold text-slate-700 mb-2">No children assigned yet</h2>
            <p className="text-slate-600">Your account is not yet linked to any students. Please contact your school.</p>
          </div>
        ) : (
          (() => {
            const child = students.find((s) => s._id === currentChildId) || students[0];
            const initials = `${child.firstName?.charAt(0) || ""}${child.lastName?.charAt(0) || ""}`;
            const actions = [
              { label: "Progress details", description: "Attendance, scores and subjects", Icon: TrendingUp, tone: "bg-kc-sky/60 text-kc-navy", onClick: () => handleViewStudent(child) },
              { label: "Feedback", description: "Notes from school and your replies", Icon: MessageSquare, tone: "bg-emerald-50 text-emerald-700", onClick: () => handleViewFeedback(child) },
              { label: "Report cards", description: "View and download report cards", Icon: FileText, tone: "bg-kc-sky/60 text-kc-navy", onClick: () => handleViewReportCards(child) },
              { label: "Exam results", description: "CBT exam scores", Icon: GraduationCap, tone: "bg-kc-sky/60 text-kc-navy", onClick: () => handleViewExamResults(child) },
              {
                label: "School fees",
                description: "Bills and payments",
                Icon: Wallet,
                tone: "bg-amber-50 text-amber-700",
                onClick: () => {
                  setSelectedStudent(child);
                  setShowFees(true);
                },
              },
            ];

            return (
              <div className="space-y-6">
                {/* Child switcher */}
                {students.length > 1 && (
                  <div className="flex gap-3 overflow-x-auto pb-1" role="tablist" aria-label="Choose a child">
                    {students.map((s) => {
                      const selected = s._id === child._id;
                      return (
                        <button
                          key={s._id}
                          type="button"
                          role="tab"
                          aria-selected={selected}
                          onClick={() => setCurrentChildId(s._id)}
                          className={`flex shrink-0 items-center gap-3 rounded-xl border px-4 py-3 text-left transition ${
                            selected ? "border-kc-navy bg-kc-sky/60 shadow-sm" : "border-slate-200 bg-white hover:border-kc-navy/20"
                          }`}
                        >
                          {s.picture ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={s.picture} alt="" className="h-10 w-10 rounded-full object-cover" />
                          ) : (
                            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-kc-sky text-sm font-semibold text-kc-navy">
                              {s.firstName?.charAt(0)}{s.lastName?.charAt(0)}
                            </span>
                          )}
                          <span>
                            <span className="block text-sm font-semibold text-kc-ink">{s.firstName} {s.lastName}</span>
                            <span className="block text-xs text-slate-500">
                              {s.class?.name || "No class"}
                              {hasSeveralSchools && s.school?.name ? ` · ${s.school.name}` : ""}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="grid gap-6 lg:grid-cols-5">
                  {/* Profile + actions */}
                  <div className="space-y-6 lg:col-span-3">
                    <div className="rounded-2xl border border-slate-100 bg-white p-6 shadow-sm">
                      <div className="flex items-center gap-4">
                        {child.picture ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={child.picture} alt="" className="h-16 w-16 rounded-full object-cover" />
                        ) : (
                          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-kc-navy to-[#2a78d6] font-display text-xl font-semibold text-white">
                            {initials}
                          </span>
                        )}
                        <div className="min-w-0">
                          <h2 className="font-display text-2xl font-semibold text-kc-ink">{child.firstName} {child.lastName}</h2>
                          <p className="text-sm text-slate-600">
                            {child.class?.name || "No class"}
                            {child.school?.name ? ` · ${child.school.name}` : ""}
                          </p>
                        </div>
                      </div>

                      <dl className="mt-5 grid gap-4 border-t border-slate-100 pt-5 text-sm sm:grid-cols-2">
                        <div className="flex items-start gap-2">
                          <Hash className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                          <div>
                            <dt className="text-slate-500">Enrollment no.</dt>
                            <dd className="font-medium text-kc-ink">{child.enrollmentNo || "—"}</dd>
                          </div>
                        </div>
                        <div className="flex items-start gap-2">
                          <Clock className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                          <div>
                            <dt className="text-slate-500">Admitted</dt>
                            <dd className="font-medium text-kc-ink">
                              {child.admissionDate ? new Date(child.admissionDate).toLocaleDateString() : "—"}
                            </dd>
                          </div>
                        </div>
                        <div className="flex items-start gap-2">
                          <School className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                          <div>
                            <dt className="text-slate-500">Gender</dt>
                            <dd className="font-medium capitalize text-kc-ink">{child.gender || "—"}</dd>
                          </div>
                        </div>
                        <div className="flex min-w-0 items-start gap-2">
                          <Mail className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                          <div className="min-w-0">
                            <dt className="text-slate-500">Email</dt>
                            <dd className="truncate font-medium text-kc-ink">{child.email || "Not provided"}</dd>
                          </div>
                        </div>
                      </dl>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      {actions.map(({ label, description, Icon, tone, onClick }) => (
                        <button
                          key={label}
                          type="button"
                          onClick={onClick}
                          className="group flex items-center gap-3 rounded-2xl border border-slate-100 bg-white p-4 text-left shadow-sm transition hover:border-kc-navy/20 hover:shadow-md"
                        >
                          <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${tone}`}>
                            <Icon className="h-5 w-5" aria-hidden="true" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-semibold text-kc-ink">{label}</span>
                            <span className="block text-xs text-slate-500">{description}</span>
                          </span>
                          <ChevronRight className="h-4 w-4 shrink-0 text-slate-300 transition group-hover:text-kc-navy" aria-hidden="true" />
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Notebook */}
                  <div className="rounded-2xl border border-slate-100 bg-white p-6 shadow-sm lg:col-span-2">
                    <StudentNotebookGallery
                      key={child._id}
                      studentId={child._id}
                      studentName={`${child.firstName} ${child.lastName}`}
                      userId={userId}
                    />
                  </div>
                </div>
              </div>
            );
          })()
        )}
      </div>

      {/* Student Details Modal */}
      {showDetailsModal && selectedStudent && (
        <StudentDetailsModal
          studentId={selectedStudent._id}
          schoolId={schoolIdOf(selectedStudent)}
          userId={userId}
          focus={detailsFocus}
          onClose={() => setShowDetailsModal(false)}
        />
      )}

      {/* Feedback Panel Modal */}
      {showFeedback && selectedStudent && (
        <StudentFeedbackPanel
          studentId={selectedStudent._id}
          studentName={`${selectedStudent.firstName} ${selectedStudent.lastName}`}
          schoolId={schoolIdOf(selectedStudent)}
          userId={userId}
          initialFeedback={feedbackData}
          feedbackLoading={feedbackLoadingFeedback}
          onClose={() => setShowFeedback(false)}
        />
      )}

      {/* Report Cards Panel Modal */}
      {showReportCards && selectedStudent && (
        <StudentReportCardsPanel
          studentId={selectedStudent._id}
          studentName={`${selectedStudent.firstName} ${selectedStudent.lastName}`}
          schoolId={schoolIdOf(selectedStudent)}
          userId={userId}
          schoolName={selectedStudent.school?.name || localStorage.getItem("schoolName") || ""}
          schoolLogo={selectedStudent.school?.logo || localStorage.getItem("schoolLogo") || ""}
          onClose={() => setShowReportCards(false)}
        />
      )}

      {/* School Fees Panel Modal */}
      {showFees && selectedStudent && (
        <StudentFeesPanel
          studentId={selectedStudent._id}
          studentName={`${selectedStudent.firstName} ${selectedStudent.lastName}`}
          onClose={() => setShowFees(false)}
        />
      )}

      {/* Exam Results Panel Modal */}
      {showExamResults && selectedStudent && (
        <StudentExamResultsPanel
          studentId={selectedStudent._id}
          studentName={`${selectedStudent.firstName} ${selectedStudent.lastName}`}
          schoolId={schoolIdOf(selectedStudent)}
          userId={userId}
          onClose={() => setShowExamResults(false)}
        />
      )}
    </div>
  );
}
