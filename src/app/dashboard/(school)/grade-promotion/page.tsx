"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  GraduationCap,
  Loader,
  ChevronDown,
  ChevronUp,
  ArrowRight,
  History,
  CheckCircle,
  AlertCircle,
  RefreshCw,
  School,
  Users,
  Filter,
} from "lucide-react";
import toast from "react-hot-toast";
import { can } from "@/utils/roles";
import { ConfirmDialog } from "@/components/dashboard-ui";

export default function GradePromotionPage() {
  const router = useRouter();
  const [token, setToken] = useState("");
  const [userRole, setUserRole] = useState("");
  const [schools, setSchools] = useState([]);
  const [lockedSchoolName, setLockedSchoolName] = useState("");
  const [selectedSchool, setSelectedSchool] = useState("");
  const [academicSession, setAcademicSession] = useState("");
  const [academicSessions, setAcademicSessions] = useState([]);
  const [classGroups, setClassGroups] = useState([]);
  const [loading, setLoading] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [promoting, setPromoting] = useState(false);
  const [expandedClasses, setExpandedClasses] = useState(new Set());
  const [promotionMappings, setPromotionMappings] = useState({});
  const [retainedStudents, setRetainedStudents] = useState(new Set());
  const [showHistory, setShowHistory] = useState(false);
  const [historyRecords, setHistoryRecords] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historySession, setHistorySession] = useState("");
  const [previewMode, setPreviewMode] = useState(false);
  const [confirmRun, setConfirmRun] = useState(false);

  useEffect(() => {
    const t = localStorage.getItem("token");
    if (!t) {
      router.push("/login");
      return;
    }
    setToken(t);

    const role = localStorage.getItem("userRole") || "";
    setUserRole(role);
    fetchAcademicSessions(t);

    if (role === "admin") {
      fetchSchools(t);
    } else {
      // School-leaders and learning-specialists can only act on their own
      // school — lock the selection instead of offering every school.
      const ownSchoolId =
        localStorage.getItem("activeSchoolId") || localStorage.getItem("schoolId");
      if (ownSchoolId) {
        setSelectedSchool(ownSchoolId);
        lockToOwnSchool(t, ownSchoolId);
      }
    }
  }, [router]);

  const fetchSchools = async (t) => {
    try {
      const res = await fetch("/api/schools", {
        headers: { Authorization: `Bearer ${t}` },
      });
      const data = await res.json();
      if (data.success) {
        setSchools(data.schools || []);
      }
    } catch (error) {
      console.error(error);
    }
  };

  const lockToOwnSchool = async (t, schoolId) => {
    const cachedName = localStorage.getItem("schoolName");
    if (cachedName) setLockedSchoolName(cachedName);
    try {
      const res = await fetch(`/api/schools/${schoolId}`, {
        headers: { Authorization: `Bearer ${t}` },
      });
      const data = await res.json();
      if (data.success && data.school?.name) {
        setLockedSchoolName(data.school.name);
      }
    } catch (error) {
      console.error(error);
    }
  };

  const fetchAcademicSessions = async (t) => {
    try {
      const res = await fetch("/api/admin/academic-calendar", {
        headers: { Authorization: `Bearer ${t}` },
      });
      const data = await res.json();
      if (data.success) {
        const sessions = [...new Set<string>((data.terms || []).map((term) => term.session))].sort(
          (a, b) => b.localeCompare(a)
        );
        setAcademicSessions(sessions);
      }
    } catch (error) {
      console.error(error);
    }
  };

  const fetchEligibleStudents = async () => {
    if (!selectedSchool || !academicSession) {
      toast.error("Please select a school and academic session");
      return;
    }
    try {
      setFetching(true);
      const res = await fetch(
        `/api/admin/promotions?schoolId=${selectedSchool}&academicSession=${encodeURIComponent(
          academicSession
        )}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const data = await res.json();
      if (data.success) {
        setClassGroups(data.classGroups || []);
        setExpandedClasses(new Set());
        setPromotionMappings({});
        setRetainedStudents(new Set());
        setPreviewMode(false);
      } else {
        toast.error(data.message || "Failed to fetch students");
      }
    } catch (error) {
      console.error(error);
      toast.error("An error occurred");
    } finally {
      setFetching(false);
    }
  };

  const fetchHistory = async () => {
    try {
      setHistoryLoading(true);
      let url = `/api/admin/promotions/history?schoolId=${selectedSchool}&page=1&limit=100`;
      if (historySession) {
        url += `&academicSession=${encodeURIComponent(historySession)}`;
      }
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (data.success) {
        setHistoryRecords(data.records || []);
      } else {
        toast.error(data.message || "Failed to fetch history");
      }
    } catch (error) {
      console.error(error);
      toast.error("An error occurred");
    } finally {
      setHistoryLoading(false);
    }
  };

  const toggleClass = (classId) => {
    setExpandedClasses((prev) => {
      const next = new Set(prev);
      if (next.has(classId)) {
        next.delete(classId);
      } else {
        next.add(classId);
      }
      return next;
    });
  };

  const setTargetClass = (fromClassId, toClassId) => {
    setPromotionMappings((prev) => ({ ...prev, [fromClassId]: toClassId }));
  };

  const toggleRetainStudent = (studentId) => {
    setRetainedStudents((prev) => {
      const next = new Set(prev);
      if (next.has(studentId)) {
        next.delete(studentId);
      } else {
        next.add(studentId);
      }
      return next;
    });
  };

  const getPreviewCounts = () => {
    let promoted = 0;
    let retained = 0;
    let graduated = 0;
    let unchanged = 0;

    classGroups.forEach((group) => {
      const fromClassId = group.class._id;
      const toClassId = promotionMappings[fromClassId];
      group.students.forEach((s) => {
        if (s.alreadyPromoted) return;
        if (!toClassId) {
          unchanged++;
        } else if (retainedStudents.has(s._id)) {
          retained++;
        } else if (toClassId === "graduate") {
          graduated++;
        } else {
          promoted++;
        }
      });
    });

    return { promoted, retained, graduated, unchanged };
  };

  const handleRunPromotion = async () => {
    const mappings = [];
    classGroups.forEach((group) => {
      const fromClassId = group.class._id;
      const toClassId = promotionMappings[fromClassId];
      const retainedIds = group.students
        .filter((s) => retainedStudents.has(s._id) && !s.alreadyPromoted)
        .map((s) => s._id);

      if (toClassId) {
        mappings.push({
          fromClassId,
          toClassId: toClassId === "graduate" ? null : toClassId,
          retainedStudentIds: retainedIds,
        });
      }
    });

    if (mappings.length === 0) {
      toast.error("No promotions configured");
      return;
    }

    try {
      setPromoting(true);
      const res = await fetch("/api/admin/promotions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          schoolId: selectedSchool,
          academicSession,
          mappings,
          remarks: `End of session promotion for ${academicSession}`,
        }),
      });
      const data = await res.json();
      if (data.success) {
        toast.success(data.message);
        setConfirmRun(false);
        fetchEligibleStudents();
      } else {
        toast.error(data.message || "Failed to run promotion");
      }
    } catch (error) {
      console.error(error);
      toast.error("An error occurred");
    } finally {
      setPromoting(false);
    }
  };

  const preview = getPreviewCounts();
  // View-only roles can load students and see history but not run a promotion.
  const canRunPromotion =
    ["admin", "learning-specialist", "school-leader"].includes(userRole) || can(userRole, "promotion", "edit");
  const hasConfiguredMappings = Object.keys(promotionMappings).length > 0;

  return (
    <div>
      <div className="max-w-7xl mx-auto">
        <div className="flex flex-col md:flex-row md:justify-between md:items-center gap-4 mb-8">
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight text-kc-ink sm:text-3xl">
              Grade Promotion
            </h1>
            <p className="text-slate-600 mt-1">
              Promote pupils to the next class at the end of an academic session
            </p>
          </div>
          <button
            onClick={() => {
              setShowHistory(!showHistory);
              if (!showHistory) fetchHistory();
            }}
            className="flex justify-center items-center gap-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 px-5 py-2.5 rounded-lg font-semibold transition-colors shadow-sm"
          >
            <History className="w-5 h-5" />
            {showHistory ? "Hide History" : "View History"}
          </button>
        </div>

        {showHistory ? (
          <div className="bg-white rounded-xl shadow-sm border border-slate-100 p-6">
            <div className="flex flex-col md:flex-row md:items-center gap-4 mb-6">
              <h2 className="text-lg font-bold text-kc-ink flex items-center gap-2">
                <History className="w-5 h-5 text-kc-navy" />
                Promotion History
              </h2>
              <div className="flex gap-3 ml-auto">
                <input
                  type="text"
                  placeholder="Filter by session e.g. 2026/2027"
                  value={historySession}
                  onChange={(e) => setHistorySession(e.target.value)}
                  className="border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-kc-navy/20"
                />
                <button
                  onClick={fetchHistory}
                  className="bg-kc-navy hover:bg-kc-navy text-white px-4 py-2 rounded-full text-sm font-medium transition-colors"
                >
                  <Filter className="w-4 h-4 inline mr-1" />
                  Filter
                </button>
              </div>
            </div>

            {historyLoading ? (
              <div className="flex items-center justify-center py-12">
                <Loader className="w-8 h-8 text-kc-navy animate-spin" />
              </div>
            ) : historyRecords.length === 0 ? (
              <div className="text-center py-12 text-slate-500">
                <GraduationCap className="w-12 h-12 mx-auto mb-3 text-slate-300" />
                <p>No promotion records found</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 border-b">
                    <tr>
                      <th className="px-4 py-3 text-left font-semibold text-slate-700">
                        Student
                      </th>
                      <th className="px-4 py-3 text-left font-semibold text-slate-700">
                        From Class
                      </th>
                      <th className="px-4 py-3 text-left font-semibold text-slate-700">
                        To Class
                      </th>
                      <th className="px-4 py-3 text-left font-semibold text-slate-700">
                        Session
                      </th>
                      <th className="px-4 py-3 text-left font-semibold text-slate-700">
                        Status
                      </th>
                      <th className="px-4 py-3 text-left font-semibold text-slate-700">
                        Date
                      </th>
                      <th className="px-4 py-3 text-left font-semibold text-slate-700">
                        Promoted By
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {historyRecords.map((record) => (
                      <tr key={record._id} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <div className="font-medium text-kc-ink">
                            {record.student?.firstName} {record.student?.lastName}
                          </div>
                          <div className="text-xs text-slate-500">
                            {record.student?.enrollmentNo || "—"}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          {record.fromClass?.name || "—"}
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          {record.status === "retained"
                            ? "—"
                            : record.toClass?.name || "Graduated"}
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          {record.academicSession}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium ${
                              record.status === "promoted"
                                ? "bg-emerald-100 text-emerald-700"
                                : record.status === "retained"
                                ? "bg-yellow-100 text-yellow-700"
                                : "bg-kc-sky text-kc-navy"
                            }`}
                          >
                            <CheckCircle className="w-3 h-3" />
                            {record.status.charAt(0).toUpperCase() +
                              record.status.slice(1)}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {new Date(record.promotionDate).toLocaleDateString()}
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {record.promotedBy?.firstName}{" "}
                          {record.promotedBy?.lastName}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="bg-white rounded-xl shadow-sm border border-slate-100 p-6 mb-6">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    School <span className="text-red-500">*</span>
                  </label>
                  {userRole === "admin" ? (
                    <select
                      value={selectedSchool}
                      onChange={(e) => {
                        setSelectedSchool(e.target.value);
                        setClassGroups([]);
                      }}
                      className="w-full border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-kc-navy/20 bg-white"
                    >
                      <option value="">Select school</option>
                      {schools.map((s) => (
                        <option key={s._id} value={s._id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="w-full border border-slate-200 rounded-lg px-3 py-2 bg-slate-50 text-slate-700">
                      {lockedSchoolName || "Loading your school…"}
                    </div>
                  )}
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Academic Session <span className="text-red-500">*</span>
                  </label>
                  <select
                    value={academicSession}
                    onChange={(e) => {
                      setAcademicSession(e.target.value);
                      setClassGroups([]);
                    }}
                    className="w-full border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-kc-navy/20 bg-white"
                  >
                    <option value="">
                      {academicSessions.length === 0 ? "No academic sessions configured" : "Select session"}
                    </option>
                    {academicSessions.map((session) => (
                      <option key={session} value={session}>
                        {session}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-end">
                  <button
                    onClick={fetchEligibleStudents}
                    disabled={fetching || !selectedSchool || !academicSession}
                    className="w-full bg-kc-navy hover:bg-kc-navy disabled:bg-slate-300 text-white px-4 py-2 rounded-full font-semibold transition-colors flex items-center justify-center gap-2"
                  >
                    {fetching ? (
                      <Loader className="w-4 h-4 animate-spin" />
                    ) : (
                      <Users className="w-4 h-4" />
                    )}
                    Load Students
                  </button>
                </div>
              </div>
            </div>

            {classGroups.length > 0 && (
              <>
                {!canRunPromotion && (
                  <div className="bg-kc-sky/60 border border-kc-navy/20 rounded-xl p-4 mb-6 text-sm text-kc-navy">
                    You have view-only access to grade promotion. You can review classes, pupils and history, but
                    promotions must be run by an admin, school leader, learning specialist, school director or support staff.
                  </div>
                )}
                <div className="bg-white rounded-xl shadow-sm border border-slate-100 p-6 mb-6">
                  <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-4">
                    <h2 className="text-lg font-bold text-kc-ink flex items-center gap-2">
                      <School className="w-5 h-5 text-kc-navy" />
                      Promotion Configuration
                    </h2>
                    <button
                      onClick={() => setPreviewMode(!previewMode)}
                      className="text-sm text-kc-navy hover:text-kc-navy font-medium"
                    >
                      {previewMode ? "Hide Preview" : "Show Preview"}
                    </button>
                  </div>

                  {(previewMode || hasConfiguredMappings) && (
                    <div className="bg-kc-sky/60 rounded-lg p-4 mb-4 grid grid-cols-2 gap-4 text-center sm:grid-cols-4">
                      <div>
                        <div className="text-2xl font-bold text-emerald-600">
                          {preview.promoted}
                        </div>
                        <div className="text-sm text-slate-600">To Promote</div>
                      </div>
                      <div>
                        <div className="text-2xl font-bold text-yellow-600">
                          {preview.retained}
                        </div>
                        <div className="text-sm text-slate-600">To Retain</div>
                      </div>
                      <div>
                        <div className="text-2xl font-bold text-kc-navy">
                          {preview.graduated}
                        </div>
                        <div className="text-sm text-slate-600">To Graduate</div>
                      </div>
                      <div>
                        <div className="text-2xl font-bold text-slate-500">
                          {preview.unchanged}
                        </div>
                        <div className="text-sm text-slate-600">Staying put</div>
                      </div>
                    </div>
                  )}

                  <div className="space-y-4">
                    {classGroups.map((group) => {
                      const fromId = group.class._id;
                      const isExpanded = expandedClasses.has(fromId);
                      const targetClass = promotionMappings[fromId];
                      const allClasses = classGroups.map((g) => g.class);

                      return (
                        <div
                          key={fromId}
                          className="border border-slate-200 rounded-lg overflow-hidden"
                        >
                          <div className="flex w-full flex-col gap-2 bg-slate-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                            <button
                              type="button"
                              onClick={() => toggleClass(fromId)}
                              aria-expanded={isExpanded}
                              className="flex min-w-0 flex-wrap items-center gap-3 text-left"
                            >
                              {isExpanded ? (
                                <ChevronUp className="w-4 h-4 text-slate-500" />
                              ) : (
                                <ChevronDown className="w-4 h-4 text-slate-500" />
                              )}
                              <span className="font-semibold text-kc-ink">
                                {group.class.name}
                              </span>
                              <span className="text-sm text-slate-500">
                                ({group.studentCount} students)
                              </span>
                              {targetClass && (
                                <span className="text-xs bg-kc-sky text-kc-navy px-2 py-0.5 rounded-full">
                                  {targetClass === "graduate"
                                    ? "Graduate"
                                    : `To: ${
                                        allClasses.find(
                                          (c) => c._id === targetClass
                                        )?.name || ""
                                      }`}
                                </span>
                              )}
                            </button>
                            <select
                              aria-label={`Where ${group.class.name} goes next`}
                              value={targetClass || ""}
                              onChange={(e) => setTargetClass(fromId, e.target.value || null)}
                              className="text-sm border border-slate-200 rounded-lg px-2 py-1 focus:outline-none focus:ring-2 focus:ring-kc-navy/20 bg-white"
                            >
                              <option value="">Leave as they are</option>
                              {allClasses
                                .filter((c) => c._id !== fromId)
                                .map((c) => (
                                  <option key={c._id} value={c._id}>
                                    Promote to {c.name}
                                  </option>
                                ))}
                              <option value="graduate">Graduate (leave the school)</option>
                            </select>
                          </div>

                          {isExpanded && (
                            <div className="p-4">
                              {group.students.length === 0 ? (
                                <p className="text-slate-500 text-sm text-center py-4">
                                  No students in this class
                                </p>
                              ) : (
                                <div className="space-y-2">
                                  {group.students.map((student) => {
                                    const isRetained = retainedStudents.has(
                                      student._id
                                    );
                                    const isPromoted = student.alreadyPromoted;
                                    return (
                                      <div
                                        key={student._id}
                                        className={`flex items-center justify-between p-3 rounded-lg border ${
                                          isPromoted
                                            ? "bg-emerald-50 border-emerald-200"
                                            : isRetained
                                            ? "bg-yellow-50 border-yellow-200"
                                            : "bg-white border-slate-200"
                                        }`}
                                      >
                                        <div className="flex items-center gap-3">
                                          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-kc-sky text-xs font-semibold text-kc-navy">
                                            {student.firstName?.charAt(0)}
                                            {student.lastName?.charAt(0)}
                                          </div>
                                          <div>
                                            <p className="font-medium text-kc-ink text-sm">
                                              {student.firstName}{" "}
                                              {student.lastName}
                                            </p>
                                            <p className="text-xs text-slate-500">
                                              {student.enrollmentNo || "—"}
                                            </p>
                                          </div>
                                        </div>
                                        <div className="flex items-center gap-3">
                                          {isPromoted ? (
                                            <span className="text-xs font-medium text-emerald-600 flex items-center gap-1">
                                              <CheckCircle className="w-3 h-3" />
                                              Already promoted
                                            </span>
                                          ) : (
                                            <label className="flex items-center gap-2 text-sm text-slate-600 cursor-pointer">
                                              <input
                                                type="checkbox"
                                                checked={isRetained}
                                                onChange={() =>
                                                  toggleRetainStudent(
                                                    student._id
                                                  )
                                                }
                                                className="w-4 h-4 text-yellow-600 border-slate-200 rounded focus:ring-yellow-500"
                                              />
                                              Retain
                                            </label>
                                          )}
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {hasConfiguredMappings && canRunPromotion && (
                    <div className="mt-6 flex flex-col sm:flex-row gap-3">
                      <button
                        onClick={() => setPreviewMode(true)}
                        className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 px-4 py-3 rounded-lg font-semibold transition-colors flex items-center justify-center gap-2"
                      >
                        <RefreshCw className="w-4 h-4" />
                        Refresh Preview
                      </button>
                      <button
                        onClick={() => setConfirmRun(true)}
                        disabled={promoting}
                        className="flex-1 bg-emerald-600 hover:bg-emerald-600 disabled:bg-slate-300 text-white px-4 py-3 rounded-full font-semibold transition-colors flex items-center justify-center gap-2"
                      >
                        {promoting ? (
                          <Loader className="w-4 h-4 animate-spin" />
                        ) : (
                          <GraduationCap className="w-4 h-4" />
                        )}
                        Run Promotion
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}
          </>
        )}
      </div>

      {confirmRun && (
        <ConfirmDialog
          title="Run this promotion?"
          message={
            <div className="space-y-2">
              <p>
                For <span className="font-semibold text-kc-ink">{academicSession}</span>: {preview.promoted} pupil{preview.promoted === 1 ? "" : "s"} move up,{" "}
                {preview.retained} stay back, {preview.graduated} graduate and leave their class, and {preview.unchanged} in classes without a target stay where they are.
              </p>
              <p>Pupils are moved straight away. Check the numbers before you continue.</p>
            </div>
          }
          confirmLabel={promoting ? "Running…" : "Run promotion"}
          tone="primary"
          busy={promoting}
          onConfirm={handleRunPromotion}
          onCancel={() => setConfirmRun(false)}
        />
      )}
    </div>
  );
}

