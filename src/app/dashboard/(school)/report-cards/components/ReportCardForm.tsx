"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { toast } from "react-hot-toast";
import html2canvas from "html2canvas";
import { jsPDF } from "jspdf";
import { signoffForCard } from "@/utils/reportCardSignoff";
import NurseryReportCard from "@/components/dashboard-components/report-cards/NurseryReportCard";
import PrimaryReportCard from "@/components/dashboard-components/report-cards/PrimaryReportCard";
import ScaledPreview from "@/components/dashboard-components/report-cards/ScaledPreview";
import Link from "next/link";
import { ArrowLeft, Eye, FileCheck2, Loader2, Save, X } from "lucide-react";
import { btn, LoadingBlock, PageHeader } from "@/components/dashboard-ui";
import { NURSERY_QUESTIONS, fieldOn, groupOn, resolveTypeConfig, visibleRatingRows, type TypeConfig } from "@/utils/reportCardConfig";
import type { Loose } from "@/types/loose";
import { canApproveReportCards, reviewStatus } from "@/utils/reportCardReview";
import { cachedFetch } from "@/utils/clientCache";

const nurseryTemplate = {
  childName: "",
  className: "",
  teacher: "",
  term: "First Term",
  academicYear: "",
  ratingData: [],
  generalComments: ["", "", ""],
};

const primaryTemplate = {
  childName: "",
  className: "",
  teacher: "",
  term: "First Term",
  academicYear: "",
  attendance: [],
  conduct: {},
  physical: {},
  subjects: [],
  sports: {},
  clubs: [],
  footer: {},
};


const defaultPrimarySubjects = [
  "English Language",
  "Mathematics",
  "Verbal Reasoning",
  "Basic Science and Tech.",
  "Vocational Studies",
  "National Value",
  "Nigerian Language",
  "Creative Arts",
  "Physical & Health Educ.",
  "Phonics",
  "Practical Agric.",
  "Home Economics",
  "French",
  "Music",
  "Computer Studies",
  "Writing",
];

export type ReportCardPayload = {
  schoolId: string;
  studentId: string;
  classId: string;
  cardType: string;
  term: string;
  academicYear: string;
  nurseryData: Loose | null;
  primaryData: Loose | null;
  secondaryData: Loose | null;
  notes: string;
  status: string;
};

type ReportCardFormProps = {
  title: string;
  description: string;
  submitLabel: string;
  // An existing report card (as returned by GET /api/report-cards/[id]) to edit.
  // Its student, class and card type are fixed; everything else can be changed.
  initialCard?: Loose | null;
  // Throw an Error to show a toast and stay on the page.
  onSubmit: (payload: ReportCardPayload) => Promise<void>;
};

const cardDataFor = (card) =>
  (card?.cardType === "nursery" ? card?.nurseryData : card?.cardType === "secondary" ? card?.secondaryData : card?.primaryData) || {};

export default function ReportCardForm({ title, description, submitLabel, initialCard = null, onSubmit }: ReportCardFormProps) {
  const isEdit = Boolean(initialCard);
  const { user, token } = useAuth();
  // "Leaders approve report cards": a teacher's card goes to a leader before parents see it
  const [requireApproval, setRequireApproval] = useState(false);
  const mustAsk = requireApproval && !canApproveReportCards(user?.role);
  const cardState = initialCard ? initialCard.reviewStatus || reviewStatus(initialCard) : "draft";
  const isPublished = initialCard?.status === "published";
  const [schoolId, setSchoolId] = useState("");
  const [students, setStudents] = useState([]);
  const [classes, setClasses] = useState([]);
  const [schoolSubjects, setSchoolSubjects] = useState([]);
  const [selectedStudentId, setSelectedStudentId] = useState(initialCard?.student?._id || "");
  const [selectedClassId, setSelectedClassId] = useState(initialCard?.class?._id || "");
  const [cardType, setCardType] = useState(initialCard?.cardType || "nursery");
  const [formData, setFormData] = useState<Loose>(() =>
    initialCard
      ? {
          ...(initialCard.cardType === "nursery" ? nurseryTemplate : primaryTemplate),
          ...cardDataFor(initialCard),
          term: initialCard.term,
          academicYear: initialCard.academicYear,
        }
      : nurseryTemplate
  );
  const [notes, setNotes] = useState(initialCard?.notes || "");
  // Full-screen preview on phones and tablets
  const [previewOpen, setPreviewOpen] = useState(false);

  useEffect(() => {
    if (!previewOpen) return;
    const close = (e: KeyboardEvent) => e.key === "Escape" && setPreviewOpen(false);
    document.addEventListener("keydown", close);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", close);
      document.body.style.overflow = overflow;
    };
  }, [previewOpen]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [studentsLoading, setStudentsLoading] = useState(false);
  const [syncingAssessments, setSyncingAssessments] = useState(false);
  const [school, setSchool] = useState(null);
  // The school's report card settings (create), or the card's own saved setup (edit)
  const [schoolSettings, setSchoolSettings] = useState<Record<string, TypeConfig> | null>(null);
  const [schoolSignoff, setSchoolSignoff] = useState(null);
  const [academicSessions, setAcademicSessions] = useState([]);
  const previewRef = useRef(null);

  useEffect(() => {
    const storedSchoolId = localStorage.getItem("activeSchoolId") || localStorage.getItem("schoolId");
    if (storedSchoolId) setSchoolId(storedSchoolId);
  }, []);

  useEffect(() => {
    if (!schoolId || !token) return;

    const loadData = async () => {
      setLoading(true);
      try {
        const [classesRes, schoolRes, settingsRes, calendarRes] = await Promise.all([
          cachedFetch(`/api/teacher/classes?schoolId=${schoolId}`, {
            headers: {
              "x-user-id": user?._id || localStorage.getItem("userId") || "",
              Authorization: token ? `Bearer ${token}` : "",
            },
          }),
          fetch(`/api/schools/${schoolId}`, {
            headers: {
              "x-user-id": user?._id || localStorage.getItem("userId") || "",
              Authorization: token ? `Bearer ${token}` : "",
            },
          }),
          fetch(`/api/report-cards/settings?schoolId=${schoolId}`, {
            headers: { Authorization: token ? `Bearer ${token}` : "" },
          }),
          fetch(`/api/admin/academic-calendar`, {
            headers: { Authorization: token ? `Bearer ${token}` : "" },
          }),
        ]);
        const classesData = await classesRes.json();
        const schoolData = await schoolRes.json();
        const calendarData = await calendarRes.json();
        const settingsData = await settingsRes.json().catch(() => null);
        if (settingsData?.success && settingsData.settings) setSchoolSettings(settingsData.settings);
        if (settingsData?.success) setSchoolSignoff(settingsData.signoff || null);
        if (settingsData?.success) setRequireApproval(!!settingsData.requireApproval);

        if (classesData?.classes) setClasses(classesData.classes);
        if (schoolData?.success && schoolData.school) {
          setSchool(schoolData.school);
        } else if (schoolData?.data) {
          setSchool(schoolData.data);
        }
        if (calendarData?.success && Array.isArray(calendarData.terms)) {
          const sessions = Array.from(new Set(calendarData.terms.map((t) => t.session))).sort().reverse();
          setAcademicSessions(sessions);
        }
      } catch (error) {
        console.error(error);
      } finally {
        setLoading(false);
      }
    };

    loadData();
  }, [schoolId, token, user]);

  useEffect(() => {
    if (!schoolId || !token) return;

    if (!selectedClassId) {
      setStudents([]);
      setSelectedStudentId("");
      setSchoolSubjects([]);
      return;
    }

    const loadStudentsAndSubjects = async () => {
      setStudentsLoading(true);
      try {
        const [studentsRes, subjectsRes] = await Promise.all([
          cachedFetch(`/api/teacher/students?schoolId=${schoolId}&classId=${selectedClassId}`, {
            headers: { "x-user-id": user?._id || localStorage.getItem("userId") || "" },
          }),
          fetch(`/api/teacher/subjects?schoolId=${schoolId}&classId=${selectedClassId}`, {
            headers: { "x-user-id": user?._id || localStorage.getItem("userId") || "" },
          }),
        ]);
        const studentsData = await studentsRes.json();
        const subjectsData = await subjectsRes.json();

        const loadedStudents = studentsData?.data || [];
        setStudents(loadedStudents);
        setSchoolSubjects(subjectsData?.subjects || []);
        // Keep the selected student (e.g. when editing) if they're in this class
        setSelectedStudentId((current) => (loadedStudents.some((s) => s._id === current) ? current : ""));
      } catch (error) {
        console.error(error);
        setStudents([]);
        setSchoolSubjects([]);
      } finally {
        setStudentsLoading(false);
      }
    };

    loadStudentsAndSubjects();
  }, [schoolId, selectedClassId, token, user]);

  useEffect(() => {
    if (cardType === "nursery") {
      setFormData((prev) => ({ ...nurseryTemplate, ...prev, ratingData: prev.ratingData?.length ? prev.ratingData : NURSERY_QUESTIONS.map((q) => ({ ...q, rating: 0 })), generalComments: prev.generalComments?.length ? prev.generalComments : ["", "", ""] }));
    } else {
      const subjectRows = schoolSubjects.length
        ? schoolSubjects.map((s) => ({ subjectId: s._id, subject: s.name, continuousAssess: "", testScore: "", total: "" }))
        : defaultPrimarySubjects.map((subject) => ({ subject, continuousAssess: "", testScore: "", total: "" }));
      const schoolSubjectIds = schoolSubjects.map((s) => s._id).sort().join(",");

      setFormData((prev) => {
        const prevSubjectIds = (prev.subjects || []).map((s) => s.subjectId).filter(Boolean).sort().join(",");
        // When editing, keep the saved subject rows (and their scores) as they are
        const subjectsChanged =
          !prev.subjects?.length || (!isEdit && schoolSubjects.length > 0 && prevSubjectIds !== schoolSubjectIds);

        return {
          ...primaryTemplate,
          ...prev,
          attendance: prev.attendance?.length ? prev.attendance : [
            { label: "No. of Times School Opened/Activities Held", school: "", sports: "", activities: "" },
            { label: "No. of Times Present", school: "", sports: "", activities: "" },
            { label: "No. of Times Punctual", school: "", sports: "", activities: "" },
          ],
          subjects: subjectsChanged ? subjectRows : prev.subjects,
          clubs: prev.clubs?.length ? prev.clubs : [{ organization: "", office: "", contribution: "" }, { organization: "", office: "", contribution: "" }],
        };
      });
    }
    // Rebuild subject rows whenever the class's subject list changes, not on every formData edit.
     
  }, [cardType, schoolSubjects, isEdit]);

  const fieldConfig: TypeConfig | null = useMemo(() => {
    if (isEdit) return initialCard?.fieldConfig ? resolveTypeConfig(initialCard.cardType, initialCard.fieldConfig) : null;
    return resolveTypeConfig(cardType, schoolSettings?.[cardType]);
  }, [isEdit, initialCard, cardType, schoolSettings]);
  const on = (group: string, field?: string) => (field ? fieldOn(fieldConfig, group, field) : groupOn(fieldConfig, group));

  const selectedStudent = useMemo(() => students.find((student) => student._id === selectedStudentId) || null, [selectedStudentId, students]);
  const selectedClass = useMemo(() => classes.find((classItem) => classItem._id === selectedClassId) || null, [selectedClassId, classes]);

  // Academic Year options: sessions configured in the school calendar, plus a
  // small fallback range (and the currently selected value) so the dropdown
  // is never empty or silently drops a legacy freeform value.
  const academicYearOptions = useMemo(() => {
    const currentYear = new Date().getFullYear();
    const fallbackYears = [-1, 0, 1].map((offset) => `${currentYear + offset}/${currentYear + offset + 1}`);
    const options = new Set([...academicSessions, ...fallbackYears]);
    if (formData.academicYear) options.add(formData.academicYear);
    return Array.from(options).sort().reverse();
  }, [academicSessions, formData.academicYear]);

  const termOptions = ["First Term", "Second Term", "Third Term"];

  // Pre-fill CA / Exam / Total from recorded assessments once student, class, term and
  // year are all selected. Only fills blank fields — never overwrites a teacher's edits.
  // Not when editing: the card shows exactly what was saved, including blanks left on purpose.
  useEffect(() => {
    if (isEdit || cardType === "nursery") return;
    if (!schoolId || !selectedStudentId || !selectedClassId || !formData.term || !formData.academicYear) return;

    const controller = new AbortController();

    const syncFromAssessments = async () => {
      setSyncingAssessments(true);
      try {
        const params = new URLSearchParams({
          schoolId,
          studentId: selectedStudentId,
          term: formData.term,
          academicYear: formData.academicYear,
        });
        const res = await fetch(`/api/report-cards/assessment-summary?${params.toString()}`, {
          headers: { "x-user-id": user?._id || localStorage.getItem("userId") || "" },
          signal: controller.signal,
        });
        const data = await res.json();
        if (!data?.success || !Array.isArray(data.subjects) || !data.subjects.length) return;

        const bySubjectId = new Map<string, Loose>(data.subjects.map((s) => [s.subjectId, s]));
        let filledCount = 0;

        setFormData((prev) => ({
          ...prev,
          subjects: (prev.subjects || []).map((row) => {
            const summary = row.subjectId ? bySubjectId.get(row.subjectId) : null;
            if (!summary) return row;

            const next = { ...row };
            if (!next.continuousAssess && summary.continuousAssess !== null) next.continuousAssess = String(summary.continuousAssess);
            if (!next.testScore && summary.testScore !== null) next.testScore = String(summary.testScore);
            if (!next.total && summary.total !== null) next.total = String(summary.total);
            if (next.continuousAssess !== row.continuousAssess || next.testScore !== row.testScore || next.total !== row.total) filledCount += 1;
            return next;
          }),
        }));

        if (filledCount > 0) {
          toast.success(`Synced ${filledCount} subject${filledCount === 1 ? "" : "s"} from recorded assessments`);
        }
      } catch (error) {
        if (error.name !== "AbortError") console.error(error);
      } finally {
        setSyncingAssessments(false);
      }
    };

    syncFromAssessments();
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEdit, cardType, schoolId, selectedStudentId, selectedClassId, formData.term, formData.academicYear]);

  const handleDownloadPdf = async () => {
    if (!previewRef.current) {
      toast.error("Preview is not ready yet");
      return;
    }

    try {
      const canvas = await html2canvas(previewRef.current, {
        scale: 2,
        backgroundColor: "#ffffff",
        useCORS: true,
      });

      const imgData = canvas.toDataURL("image/png");
      const pdf = new jsPDF("p", "mm", "a4");
      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();
      const margin = 8;
      const imgWidth = pageWidth - margin * 2;
      const imgHeight = (canvas.height * imgWidth) / canvas.width;

      let heightLeft = imgHeight;
      let position = margin;

      pdf.addImage(imgData, "PNG", margin, position, imgWidth, imgHeight);
      heightLeft -= pageHeight - margin * 2;

      while (heightLeft > 0) {
        position = heightLeft - imgHeight + margin;
        pdf.addPage();
        pdf.addImage(imgData, "PNG", margin, position, imgWidth, imgHeight);
        heightLeft -= pageHeight - margin * 2;
      }

      const studentName = selectedStudent ? `${selectedStudent.firstName || ""} ${selectedStudent.lastName || ""}`.trim() : "student";
      const safeName = studentName.replace(/[^a-zA-Z0-9-_ ]/g, "").trim() || "student";
      pdf.save(`${cardType}-report-card-${safeName}.pdf`);
      toast.success("PDF download started");
    } catch (error) {
      console.error(error);
      toast.error("Unable to generate PDF right now");
    }
  };

  const handleChange = (path, value) => {
    setFormData((prev) => {
      const next = { ...prev };
      if (path.includes(".")) {
        const [first, second] = path.split(".");
        next[first] = { ...(next[first] || {}), [second]: value };
      } else {
        next[path] = value;
      }
      return next;
    });
  };

  const handleNurseryRatingChange = (index, value) => {
    setFormData((prev) => ({
      ...prev,
      ratingData: prev.ratingData.map((item, itemIndex) => (itemIndex === index ? { ...item, rating: value } : item)),
    }));
  };

  const handlePrimarySubjectChange = (index, field, value) => {
    setFormData((prev) => ({
      ...prev,
      subjects: prev.subjects.map((item, itemIndex) => {
        if (itemIndex !== index) return item;
        const next = { ...item, [field]: value };
        if (field === "continuousAssess" || field === "testScore") {
          const ca = next.continuousAssess === "" ? null : Number(next.continuousAssess);
          const exam = next.testScore === "" ? null : Number(next.testScore);
          const hasCa = ca !== null && Number.isFinite(ca);
          const hasExam = exam !== null && Number.isFinite(exam);
          next.total = hasCa || hasExam ? String(Math.round(((hasCa ? ca : 0) + (hasExam ? exam : 0)) * 10) / 10) : "";
        }
        return next;
      }),
    }));
  };

  // Which button submitted the form: publish (parents can see it) or keep as a draft
  const intentRef = useRef<"published" | "draft" | null>(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!selectedStudentId || !selectedClassId) {
      toast.error("Please choose a student and class");
      return;
    }
    if (!formData.term || !formData.academicYear) {
      toast.error("Please choose the term and academic year");
      return;
    }

    setSaving(true);
    try {
      await onSubmit({
        schoolId,
        studentId: selectedStudentId,
        classId: selectedClassId,
        cardType,
        term: formData.term,
        academicYear: formData.academicYear,
        nurseryData: cardType === "nursery" ? { ...formData, ratingData: visibleRatingRows(formData.ratingData || [], fieldConfig) } : null,
        primaryData: cardType === "primary" ? formData : null,
        secondaryData: cardType === "secondary" ? formData : null,
        notes,
        status: intentRef.current || initialCard?.status || "published",
      });
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSaving(false);
    }
  };

  const schoolName = school?.name || user?.schoolName || user?.school || localStorage.getItem("schoolName") || "School Name";
  const schoolLogo = school?.logo || user?.schoolLogo || localStorage.getItem("schoolLogo") || "";

  // A published card prints its own signed copy; a new card or a draft previews the school's current sign-off
  const signoff = signoffForCard(initialCard || { status: "draft" }, schoolSignoff);

  const previewCard =
    cardType === "nursery" ? (
      <NurseryReportCard
        data={formData}
        studentName={selectedStudent ? `${selectedStudent.firstName || ""} ${selectedStudent.lastName || ""}`.trim() : ""}
        className={selectedClass?.name || formData.className || ""}
        teacher={formData.teacher}
        term={formData.term}
        academicYear={formData.academicYear}
        schoolName={schoolName}
        schoolLogo={schoolLogo}
        config={fieldConfig}
        signoff={signoff}
      />
    ) : (
      <PrimaryReportCard
        data={formData}
        studentName={selectedStudent ? `${selectedStudent.firstName || ""} ${selectedStudent.lastName || ""}`.trim() : ""}
        className={selectedClass?.name || formData.className || ""}
        teacher={formData.teacher}
        term={formData.term}
        academicYear={formData.academicYear}
        schoolName={schoolName}
        schoolLogo={schoolLogo}
        config={fieldConfig}
        signoff={signoff}
      />
    );

  if (loading) return <LoadingBlock label="Loading the form…" />;

  return (
    <div className="mx-auto max-w-6xl overflow-x-hidden pb-24">
      <Link href="/dashboard/report-cards" className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-kc-navy">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> All report cards
      </Link>
      <PageHeader eyebrow="Report cards" title={title} subtitle={description} />
      <div>
        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm sm:p-5">
          <h2 className="mb-3 font-display text-xl font-semibold text-kc-ink">Student &amp; term</h2>
          <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700">Class</label>
              <select
                value={selectedClassId}
                onChange={(e) => {
                  setSelectedClassId(e.target.value);
                  setSelectedStudentId("");
                }}
                disabled={isEdit}
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500"
              >
                <option value="">Select class</option>
                {classes.map((classItem) => (
                  <option key={classItem._id} value={classItem._id}>{classItem.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700">Student</label>
              <select
                value={selectedStudentId}
                onChange={(e) => setSelectedStudentId(e.target.value)}
                disabled={isEdit || !selectedClassId || studentsLoading}
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500"
              >
                <option value="">{selectedClassId ? (studentsLoading ? "Loading students..." : "Select student") : "Select a class first"}</option>
                {students.map((student) => (
                  <option key={student._id} value={student._id}>{student.firstName} {student.lastName}</option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2 md:col-span-1">
              <label className="mb-1.5 block text-sm font-medium text-slate-700">Card Type</label>
              <select value={cardType} onChange={(e) => setCardType(e.target.value)} disabled={isEdit} className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500">
                <option value="nursery">Nursery</option>
                <option value="primary">Primary</option>
                <option value="secondary">Secondary</option>
              </select>
            </div>
          </div>

          {on("details", "teacher") && (
          <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700">Teacher / Observer</label>
              <input value={formData.teacher || ""} onChange={(e) => handleChange("teacher", e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15" />
            </div>
          </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700">Term</label>
              <select value={formData.term || ""} onChange={(e) => handleChange("term", e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15">
                <option value="">Select term</option>
                {termOptions.map((term) => (
                  <option key={term} value={term}>{term}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700">Academic Year</label>
              <select value={formData.academicYear || ""} onChange={(e) => handleChange("academicYear", e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15">
                <option value="">Select academic year</option>
                {academicYearOptions.map((year) => (
                  <option key={year} value={year}>{year}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-slate-700">Notes (optional)</label>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15" />
          </div>
          </div>
          </div>

          {cardType === "nursery" ? (
            <div className="space-y-4">
              {on("ratings") && (
              <div className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm sm:p-5">
                <h2 className="mb-3 font-display text-xl font-semibold text-kc-ink">Ratings</h2>
                <div className="space-y-2">
                  {(() => {
                    const visible = new Set(visibleRatingRows(formData.ratingData || [], fieldConfig));
                    return formData.ratingData?.map((item, index) => {
                      if (!visible.has(item)) return null;
                      if (item.type === "section" || item.type === "subsection") {
                        return (
                          <h3
                            key={`${item.label}-${index}`}
                            className={`pt-3 text-sm text-kc-navy ${item.type === "section" ? "font-bold uppercase tracking-wide" : "font-semibold italic"}`}
                          >
                            {item.label}
                          </h3>
                        );
                      }
                      return (
                        <div key={`${item.label}-${index}`} className="flex flex-col gap-2 rounded-xl border border-slate-100 bg-slate-50/50 p-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                          <span className="text-sm text-slate-700">{item.label}</span>
                          <select value={item.rating || 0} onChange={(e) => handleNurseryRatingChange(index, Number(e.target.value))} className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15 sm:w-auto">
                            <option value={0}>Excellent</option>
                            <option value={1}>Good</option>
                            <option value={2}>Fair</option>
                            <option value={3}>Poor</option>
                          </select>
                        </div>
                      );
                    });
                  })()}
                </div>
              </div>
              )}

              {on("generalComments") && (
              <div className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm sm:p-5">
                <h2 className="mb-3 font-display text-xl font-semibold text-kc-ink">General Comments</h2>
                {formData.generalComments?.map((comment, index) => (
                  <textarea key={index} value={comment} onChange={(e) => {
                    const nextComments = [...(formData.generalComments || [])];
                    nextComments[index] = e.target.value;
                    handleChange("generalComments", nextComments);
                  }} className="mb-3 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15" rows={2} />
                ))}
              </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {on("attendance") && (
              <div className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm sm:p-5">
                <h2 className="mb-3 font-display text-xl font-semibold text-kc-ink">Attendance</h2>
                {formData.attendance?.map((row, index) => !on("attendance", `row${index}`) ? null : (
                  <div key={row.label} className="mb-3 grid gap-2 rounded-xl border border-slate-100 p-2 sm:mb-2 sm:grid-cols-2 sm:border-0 sm:p-0 md:grid-cols-4">
                    <div className="sm:col-span-2 md:col-span-1">
                      <label className="mb-1 block text-xs font-medium text-slate-500">Criteria</label>
                      <input value={row.label} onChange={(e) => { const next = [...formData.attendance]; next[index].label = e.target.value; handleChange("attendance", next); }} className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15" />
                    </div>
                    {on("attendance", "school") && <div>
                      <label className="mb-1 block text-xs font-medium text-slate-500">School</label>
                      <input value={row.school} onChange={(e) => { const next = [...formData.attendance]; next[index].school = e.target.value; handleChange("attendance", next); }} className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15" />
                    </div>}
                    {on("attendance", "sports") && <div>
                      <label className="mb-1 block text-xs font-medium text-slate-500">Sports</label>
                      <input value={row.sports} onChange={(e) => { const next = [...formData.attendance]; next[index].sports = e.target.value; handleChange("attendance", next); }} className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15" />
                    </div>}
                    {on("attendance", "activities") && <div>
                      <label className="mb-1 block text-xs font-medium text-slate-500">Activities</label>
                      <input value={row.activities} onChange={(e) => { const next = [...formData.attendance]; next[index].activities = e.target.value; handleChange("attendance", next); }} className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15" />
                    </div>}
                  </div>
                ))}
              </div>
              )}

              {on("conduct") && (
              <div className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm sm:p-5">
                <h2 className="mb-3 font-display text-xl font-semibold text-kc-ink">Conduct</h2>
                <div className="grid gap-3 sm:grid-cols-2 sm:gap-4">
                  {on("conduct", "greenNumber") && <div>
                    <label className="mb-1 block text-xs font-medium text-slate-500">Green Number</label>
                    <input value={formData.conduct?.greenNumber || ""} onChange={(e) => handleChange("conduct.greenNumber", e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15" />
                  </div>}
                  {on("conduct", "redNumber") && <div>
                    <label className="mb-1 block text-xs font-medium text-slate-500">Red Number</label>
                    <input value={formData.conduct?.redNumber || ""} onChange={(e) => handleChange("conduct.redNumber", e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15" />
                  </div>}
                  {on("conduct", "greenDeed") && <div>
                    <label className="mb-1 block text-xs font-medium text-slate-500">Green Deed</label>
                    <input value={formData.conduct?.greenDeed || ""} onChange={(e) => handleChange("conduct.greenDeed", e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15" />
                  </div>}
                  {on("conduct", "redDeed") && <div>
                    <label className="mb-1 block text-xs font-medium text-slate-500">Red Deed</label>
                    <input value={formData.conduct?.redDeed || ""} onChange={(e) => handleChange("conduct.redDeed", e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15" />
                  </div>}
                  {on("conduct", "comments") && <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs font-medium text-slate-500">Comments</label>
                    <textarea value={formData.conduct?.comments || ""} onChange={(e) => handleChange("conduct.comments", e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15" rows={2} />
                  </div>}
                  {on("conduct", "remarks") && <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs font-medium text-slate-500">Remarks</label>
                    <textarea value={formData.conduct?.remarks || ""} onChange={(e) => handleChange("conduct.remarks", e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15" rows={2} />
                  </div>}
                </div>
              </div>
              )}

              {on("physical") && (
              <div className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm sm:p-5">
                <h2 className="mb-3 font-display text-xl font-semibold text-kc-ink">Physical Development</h2>
                <div className="grid gap-3 sm:grid-cols-2 sm:gap-4">
                  {on("physical", "height") && <div>
                    <label className="mb-1 block text-xs font-medium text-slate-500">Height (Start of Term)</label>
                    <input value={formData.physical?.heightStart || ""} onChange={(e) => handleChange("physical.heightStart", e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15" />
                  </div>}
                  {on("physical", "height") && <div>
                    <label className="mb-1 block text-xs font-medium text-slate-500">Height (End of Term)</label>
                    <input value={formData.physical?.heightEnd || ""} onChange={(e) => handleChange("physical.heightEnd", e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15" />
                  </div>}
                  {on("physical", "weight") && <div>
                    <label className="mb-1 block text-xs font-medium text-slate-500">Weight (Start of Term)</label>
                    <input value={formData.physical?.weightStart || ""} onChange={(e) => handleChange("physical.weightStart", e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15" />
                  </div>}
                  {on("physical", "weight") && <div>
                    <label className="mb-1 block text-xs font-medium text-slate-500">Weight (End of Term)</label>
                    <input value={formData.physical?.weightEnd || ""} onChange={(e) => handleChange("physical.weightEnd", e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15" />
                  </div>}
                  {on("physical", "illnessDays") && <div>
                    <label className="mb-1 block text-xs font-medium text-slate-500">Days Absent Due to Illness</label>
                    <input value={formData.physical?.illnessDays || ""} onChange={(e) => handleChange("physical.illnessDays", e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15" />
                  </div>}
                  {on("physical", "illnessNature") && <div>
                    <label className="mb-1 block text-xs font-medium text-slate-500">Nature of Illness</label>
                    <input value={formData.physical?.illnessNature || ""} onChange={(e) => handleChange("physical.illnessNature", e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15" />
                  </div>}
                  {on("physical", "cleanliness") && <div>
                    <label className="mb-1 block text-xs font-medium text-slate-500">Cleanliness Rating</label>
                    <input value={formData.physical?.cleanliness || ""} onChange={(e) => handleChange("physical.cleanliness", e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15" />
                  </div>}
                  {on("physical", "cleanlinessRemarks") && <div>
                    <label className="mb-1 block text-xs font-medium text-slate-500">Cleanliness Remarks</label>
                    <input value={formData.physical?.cleanlinessRemarks || ""} onChange={(e) => handleChange("physical.cleanlinessRemarks", e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15" />
                  </div>}
                </div>
              </div>
              )}

              {on("subjects") && (
              <div className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm sm:p-5">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <h2 className="font-display text-xl font-semibold text-kc-ink">Subject performance</h2>
                  {syncingAssessments && (
                    <span className="flex items-center gap-1 text-xs font-medium text-kc-navy"><Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> Syncing from assessments…</span>
                  )}
                </div>
                <p className="mb-3 -mt-1 text-xs text-slate-500">CA (out of 40) and Exam (out of 60) are pre-filled from this student&apos;s recorded assessments for the selected term — feel free to override any value. Total is calculated automatically out of 100.</p>
                <div className="space-y-2">
                  {formData.subjects?.map((subject, index) => (
                    <div key={`${subject.subject}-${index}`} className="grid gap-2 rounded-xl border border-slate-100 p-2 sm:grid-cols-2 sm:border-0 sm:p-0 md:grid-cols-4">
                      <div className="sm:col-span-2 md:col-span-1">
                        <label className="mb-1 block text-xs font-medium text-slate-500">Subject</label>
                        <input value={subject.subject} onChange={(e) => handlePrimarySubjectChange(index, "subject", e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15" />
                      </div>
                      {on("subjects", "continuousAssess") && <div>
                        <label className="mb-1 block text-xs font-medium text-slate-500">CA/Test (Max 40)</label>
                        <input type="number" min={0} max={40} step="0.5" value={subject.continuousAssess} onChange={(e) => handlePrimarySubjectChange(index, "continuousAssess", e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15" />
                      </div>}
                      {on("subjects", "testScore") && <div>
                        <label className="mb-1 block text-xs font-medium text-slate-500">Exam (Max 60)</label>
                        <input type="number" min={0} max={60} step="0.5" value={subject.testScore} onChange={(e) => handlePrimarySubjectChange(index, "testScore", e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15" />
                      </div>}
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-500">Total (Max 100)</label>
                        <input value={subject.total} readOnly title="Auto-calculated from CA + Exam" className="w-full cursor-not-allowed rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold text-slate-600" />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              )}

              {(on("sports") || on("clubs")) && (
              <div className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm sm:p-5">
                <h2 className="mb-3 font-display text-xl font-semibold text-kc-ink">{on("sports") && on("clubs") ? "Sports and Clubs" : on("sports") ? "Sports" : "Clubs"}</h2>
                <div className={`grid gap-4 ${on("sports") && on("clubs") ? "sm:grid-cols-2" : ""}`}>
                  {on("sports") && <div>
                    {on("sports", "level") && <>
                    <label className="mb-1 block text-xs font-medium text-slate-500">Sports Level</label>
                    <input value={formData.sports?.level || ""} onChange={(e) => handleChange("sports.level", e.target.value)} className="mb-3 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15" />
                    </>}
                    {on("sports", "comments") && <>
                    <label className="mb-1 block text-xs font-medium text-slate-500">Sports Comments</label>
                    <textarea value={formData.sports?.comments || ""} onChange={(e) => handleChange("sports.comments", e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15" rows={2} />
                    </>}
                  </div>}
                  {on("clubs") && <div className="space-y-3">
                    {formData.clubs?.map((club, index) => (
                      <div key={`${club.organization}-${index}`} className="rounded-xl border border-slate-100 bg-slate-50/50 p-3">
                        <label className="mb-1 block text-xs font-medium text-slate-500">Organization</label>
                        <input value={club.organization} onChange={(e) => { const next = [...formData.clubs]; next[index].organization = e.target.value; handleChange("clubs", next); }} className="mb-2 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15" />
                        <label className="mb-1 block text-xs font-medium text-slate-500">Office Held</label>
                        <input value={club.office} onChange={(e) => { const next = [...formData.clubs]; next[index].office = e.target.value; handleChange("clubs", next); }} className="mb-2 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15" />
                        <label className="mb-1 block text-xs font-medium text-slate-500">Contribution</label>
                        <textarea value={club.contribution} onChange={(e) => { const next = [...formData.clubs]; next[index].contribution = e.target.value; handleChange("clubs", next); }} className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15" rows={2} />
                      </div>
                    ))}
                  </div>}
                </div>
              </div>
              )}
            </div>
          )}

          {/* Live preview: shrunk to fit on phones, full size on wide screens */}
          <div className="rounded-2xl border border-slate-200/70 bg-kc-cream/60 p-3 shadow-sm sm:p-5">
            <div className="mb-3">
              <h2 className="font-display text-xl font-semibold text-kc-ink">Printable preview</h2>
              <p className="text-sm text-slate-500">Updates as you type. This is how the report card will look when it&apos;s saved.</p>
            </div>
            <div ref={previewRef} className="rounded-xl border border-slate-200 bg-white p-1 sm:p-2">
              <ScaledPreview>{previewCard}</ScaledPreview>
            </div>
          </div>

          <div className="sticky bottom-0 z-30 -mx-3 border-t border-slate-200 bg-white/95 px-3 py-3 backdrop-blur md:-mx-6 md:px-6">
            <div className="flex flex-col-reverse items-stretch gap-2 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-slate-500">
                {mustAsk
                  ? isPublished
                    ? "Parents keep seeing the approved card until a leader approves your changes."
                    : cardState === "awaiting"
                      ? "Waiting for a leader to approve it. Parents can't see it yet."
                      : "Drafts are only visible to staff. Submit it for approval when it's ready."
                  : isPublished
                    ? "This card is published: parents see changes as soon as you save."
                    : "Drafts are only visible to staff. Publish when it's ready for parents."}
              </p>
              <div className="flex gap-2">
                {!isPublished && (
                  <button type="submit" disabled={saving} onClick={() => (intentRef.current = "draft")} className={`${btn.secondary} flex-1 sm:flex-none`}>
                    {saving && intentRef.current === "draft" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Save className="h-4 w-4" aria-hidden="true" />}
                    Save as draft
                  </button>
                )}
                <button type="submit" disabled={saving} onClick={() => (intentRef.current = "published")} className={`${btn.primary} flex-1 sm:flex-none`}>
                  {saving && intentRef.current === "published" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <FileCheck2 className="h-4 w-4" aria-hidden="true" />}
                  {mustAsk ? (isPublished ? "Submit changes for approval" : cardState === "awaiting" ? "Save and keep in approval" : "Submit for approval") : isPublished ? submitLabel : "Publish"}
                </button>
              </div>
            </div>
          </div>
        </form>
      </div>

      {/* Phones and tablets: open the preview from anywhere in the form */}
      <button
        type="button"
        onClick={() => setPreviewOpen(true)}
        className="fixed bottom-24 left-4 z-40 flex items-center gap-2 rounded-full bg-kc-navy px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-kc-navy/30 hover:bg-kc-ink lg:hidden"
      >
        <Eye className="h-4 w-4" aria-hidden="true" /> Preview
      </button>

      {previewOpen && (
        <div className="fixed inset-0 z-50 flex flex-col bg-kc-cream lg:hidden" role="dialog" aria-modal="true" aria-label="Report card preview">
          <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3">
            <div className="min-w-0">
              <p className="font-display text-lg font-semibold text-kc-ink">Report card preview</p>
              <p className="truncate text-xs text-slate-500">Updates as you fill in the form</p>
            </div>
            <button
              type="button"
              onClick={() => setPreviewOpen(false)}
              className={`${btn.secondary} shrink-0 !px-3 !py-2`}
            >
              <X className="h-4 w-4" aria-hidden="true" /> Back to form
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-2">
            <div className="rounded-lg bg-white p-1 shadow-sm">
              <ScaledPreview>{previewCard}</ScaledPreview>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}