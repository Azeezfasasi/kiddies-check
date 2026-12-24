"use client";

import { useEffect, useState } from "react";
import { BookOpenCheck, ClipboardList, Info, FileText, GraduationCap, Hand, Loader2, NotebookPen, PenLine, Sparkles, X } from "lucide-react";
import toast from "react-hot-toast";
import { btn, inputClass } from "@/components/dashboard-ui";
import { ASSESSMENT_TYPES, DEFAULT_MAX_SCORES, gradeBandFor, percentOf, resolveGradeScale, resolveMaxScores, WAEC_SCALE, type GradeBand, type MaxScores } from "@/utils/assessmentScoring";
import { isoWeek } from "@/utils/bulkImport";
import TopicPicker, { type TopicChip } from "@/components/TopicPicker";
import { useAuth } from "@/context/AuthContext";

const today = () => new Date().toISOString().split("T")[0];

const TYPE_ICONS = { classwork: NotebookPen, assignment: ClipboardList, test: FileText, exam: GraduationCap, project: Sparkles, participation: Hand };

/** Colours for a percentage (the grade and remark come from the school's scale). */
function gradeLook(pct: number) {
  if (pct >= 75) return { word: "Excellent", badge: "bg-emerald-100 text-emerald-800", bar: "#0aac23" };
  if (pct >= 65) return { word: "Very good", badge: "bg-sky-100 text-sky-800", bar: "#257de0" };
  if (pct >= 50) return { word: "Good", badge: "bg-amber-100 text-amber-800", bar: "#f2a600" };
  if (pct >= 40) return { word: "Fair", badge: "bg-orange-100 text-orange-800", bar: "#f47230" };
  return { word: "Needs support", badge: "bg-red-100 text-red-800", bar: "#dc3c3d" };
}

/**
 * Record or edit one assessment. The teacher sets what it's scored out of; it starts from the
 * school's usual total for the assessment type. Grade = percentage, so 8 out of 10 is an A1.
 */
export default function AssessmentModal({ assessmentData, schoolId, userId, classes, students, subjects, onClose, onSave }) {
  const editing = !!assessmentData;
  const { user } = useAuth();
  const [defaults, setDefaults] = useState<MaxScores>(DEFAULT_MAX_SCORES);
  const [scale, setScale] = useState<GradeBand[]>(WAEC_SCALE);
  const [form, setForm] = useState({
    classId: assessmentData?.class?._id || "",
    studentId: assessmentData?.student?._id || "",
    subjectId: assessmentData?.subject?._id || "",
    assessmentType: assessmentData?.assessmentType || "classwork",
    date: assessmentData?.date ? String(assessmentData.date).split("T")[0] : today(),
    score: assessmentData ? String(assessmentData.score) : "",
    maxScore: assessmentData ? String(assessmentData.maxScore || 100) : String(DEFAULT_MAX_SCORES.classwork),
    remarks: assessmentData?.remarks || "",
  });
  const [topics, setTopics] = useState<TopicChip[]>(
    (assessmentData?.topics || []).filter((t) => t && t._id).map((t) => ({ _id: String(t._id), name: t.name || "Topic" }))
  );
  // Once the teacher types a total, switching type doesn't overwrite it
  const [maxTouched, setMaxTouched] = useState(editing);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!schoolId) return;
    fetch(`/api/teacher/assessments/settings?schoolId=${schoolId}`)
      .then((r) => r.json())
      .then((d) => {
        if (!d.success) return;
        const max = resolveMaxScores(d.maxScores);
        setDefaults(max);
        setScale(resolveGradeScale(d.gradeScale));
        if (!editing) setForm((f) => (maxTouched ? f : { ...f, maxScore: String(max[f.assessmentType] ?? 100) }));
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once per school
  }, [schoolId]);

  const set = (name: string, value: string) =>
    setForm((f) => {
      const next = { ...f, [name]: value };
      if (name === "assessmentType" && !maxTouched) next.maxScore = String(defaults[value] ?? 100);
      if (name === "classId") next.studentId = "";
      return next;
    });
  // Topics belong to a subject, so a new subject starts with none
  const setSubject = (value: string) => {
    if (value !== form.subjectId) setTopics([]);
    set("subjectId", value);
  };
  // Not blocking: a teacher who isn't the subject's teacher can still record, but is told how to fix it
  const chosenSubject = subjects.find((s) => s._id === form.subjectId);
  const subjectTeacherId = chosenSubject?.teacher?._id || chosenSubject?.teacher || "";
  const notSubjectTeacher = user?.role === "teacher" && !!chosenSubject && String(subjectTeacherId) !== String(user?._id || userId);

  const score = Number(form.score);
  const max = Number(form.maxScore);
  const valid = form.score !== "" && Number.isFinite(score) && Number.isFinite(max) && max > 0 && score >= 0 && score <= max;
  const pct = valid ? percentOf(score, max) : 0;
  const { week, year } = isoWeek(form.date || today());
  const typeLabel = ASSESSMENT_TYPES.find((t) => t.value === form.assessmentType)?.label || "this type";
  const schoolDefault = defaults[form.assessmentType] ?? 100;

  const studentsInClass = form.classId ? students.filter((s) => s.class?._id === form.classId) : students;
  const studentOptions = studentsInClass.length ? studentsInClass : students;

  const submit = async (e) => {
    e.preventDefault();
    if (!form.classId || !form.studentId || !form.subjectId) return toast.error("Choose the class, student and subject");
    if (!(max > 0 && max <= 1000)) return toast.error("Enter what it's scored out of (1 to 1000)");
    if (!valid) return toast.error(`Enter a score from 0 to ${max}`);
    setSaving(true);
    try {
      const res = await fetch(editing ? `/api/teacher/assessments/${assessmentData._id}?schoolId=${schoolId}` : "/api/teacher/assessments", {
        method: editing ? "PUT" : "POST",
        headers: { "Content-Type": "application/json", "x-user-id": userId },
        body: JSON.stringify({
          schoolId,
          classId: form.classId,
          studentId: form.studentId,
          subjectId: form.subjectId,
          assessmentType: form.assessmentType,
          date: form.date,
          week,
          year,
          score,
          maxScore: max,
          remarks: form.remarks,
          topicIds: topics.map((t) => t._id),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || data.message || "Couldn't save the assessment");
      toast.success(editing ? "Assessment updated" : "Assessment recorded");
      onSave();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't save the assessment");
    } finally {
      setSaving(false);
    }
  };

  const label = "mb-1.5 block text-sm font-medium text-slate-700";
  const look = gradeLook(pct);
  // The school's own grade and remark for this percentage
  const band = gradeBandFor(pct, scale);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="assessment-title">
      <div className="kc-anim-fade absolute inset-0 bg-kc-ink/50 backdrop-blur-[2px]" onClick={() => !saving && onClose()} />
      <div className="kc-anim-drop relative flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 bg-gradient-to-br from-kc-sky/70 via-white to-kc-cream/60 px-5 py-4">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-kc-navy text-white shadow-md shadow-kc-navy/20">
              <BookOpenCheck className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 id="assessment-title" className="font-display text-xl font-semibold text-kc-ink">
                {editing ? "Edit assessment" : "Record an assessment"}
              </h2>
              <p className="text-sm text-slate-500">Set what it&apos;s scored out of; the grade follows the percentage.</p>
            </div>
          </div>
          <button type="button" onClick={onClose} disabled={saving} className={btn.icon} aria-label="Close">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={submit} className="flex-1 space-y-4 overflow-y-auto px-5 py-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="as-class" className={label}>
                Class
              </label>
              <select id="as-class" value={form.classId} onChange={(e) => set("classId", e.target.value)} className={inputClass} required>
                <option value="">Choose a class</option>
                {classes.map((c) => (
                  <option key={c._id} value={c._id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="as-student" className={label}>
                Student
              </label>
              <select id="as-student" value={form.studentId} onChange={(e) => set("studentId", e.target.value)} className={inputClass} required>
                <option value="">Choose a student</option>
                {studentOptions.map((s) => (
                  <option key={s._id} value={s._id}>
                    {s.firstName} {s.lastName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="as-subject" className={label}>
                Subject
              </label>
              <select id="as-subject" value={form.subjectId} onChange={(e) => setSubject(e.target.value)} className={inputClass} required>
                <option value="">Choose a subject</option>
                {subjects.map((s) => (
                  <option key={s._id} value={s._id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="as-date" className={label}>
                Date
              </label>
              <input id="as-date" type="date" value={form.date} max={today()} onChange={(e) => set("date", e.target.value)} className={inputClass} />
              <p className="mt-1 text-xs text-slate-500">
                Week {week}, {year}
              </p>
            </div>
          </div>

          {notSubjectTeacher && (
            <p className="flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900" role="note">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {subjectTeacherId
                ? "You aren't set as this subject's teacher. You can still record; ask your school leader to update the subject's teacher if this should be you."
                : "This subject has no teacher set yet. You can still record; ask your school leader to set you as its teacher."}
            </p>
          )}

          <TopicPicker id="as-topics" schoolId={schoolId} subjectId={form.subjectId} classId={form.classId} value={topics} onChange={setTopics} disabled={saving} />

          <div>
            <p id="as-type-label" className={label}>
              Type of assessment
            </p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup" aria-labelledby="as-type-label">
              {ASSESSMENT_TYPES.map((t) => {
                const Icon = TYPE_ICONS[t.value];
                const on = form.assessmentType === t.value;
                return (
                  <button
                    key={t.value}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => set("assessmentType", t.value)}
                    className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-left text-sm transition ${
                      on ? "border-kc-navy bg-kc-sky/70 font-semibold text-kc-navy ring-2 ring-kc-navy/15" : "border-slate-200 bg-white text-slate-700 hover:border-kc-navy/30 hover:bg-slate-50"
                    }`}
                  >
                    <Icon className={`h-4 w-4 shrink-0 ${on ? "text-kc-navy" : "text-slate-400"}`} aria-hidden="true" />
                    <span className="min-w-0 flex-1 leading-tight">
                      <span className="block truncate">{t.label}</span>
                      <span className={`block text-[11px] font-normal tabular-nums ${on ? "text-kc-navy/70" : "text-slate-400"}`}>out of {defaults[t.value]}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Score out of a total the teacher sets */}
          <fieldset className="rounded-2xl border border-kc-navy/10 bg-gradient-to-br from-white to-kc-sky/40 p-4 shadow-sm">
            <legend className="flex items-center gap-1.5 px-1 text-sm font-medium text-slate-700">
              <PenLine className="h-4 w-4 text-kc-navy" aria-hidden="true" /> Score
            </legend>
            <div className="flex items-end gap-3">
              <div className="flex-1">
                <label htmlFor="as-score" className="mb-1 block text-xs font-medium text-slate-500">
                  Score
                </label>
                <input
                  id="as-score"
                  type="number"
                  inputMode="decimal"
                  step="0.5"
                  min={0}
                  max={max || undefined}
                  value={form.score}
                  onChange={(e) => set("score", e.target.value)}
                  placeholder="0"
                  className={`${inputClass} text-center text-2xl font-semibold`}
                  aria-invalid={form.score !== "" && !valid}
                  required
                />
              </div>
              <span className="pb-3 text-2xl font-light text-slate-300" aria-hidden="true">
                /
              </span>
              <div className="flex-1">
                <label htmlFor="as-max" className="mb-1 block text-xs font-medium text-slate-500">
                  Scored out of
                </label>
                <input
                  id="as-max"
                  type="number"
                  inputMode="decimal"
                  min={1}
                  max={1000}
                  value={form.maxScore}
                  onChange={(e) => {
                    setMaxTouched(true);
                    set("maxScore", e.target.value);
                  }}
                  className={`${inputClass} text-center text-2xl font-semibold`}
                  required
                />
              </div>
            </div>
            <div className="mt-4 flex items-center gap-3">
              <span className="relative h-2.5 flex-1 overflow-hidden rounded-full bg-white ring-1 ring-slate-200" aria-hidden="true">
                <span className="absolute inset-y-0 left-0 rounded-full transition-[width,background-color] duration-500" style={{ width: `${Math.min(100, pct)}%`, backgroundColor: look.bar }} />
              </span>
              <span aria-live="polite" className="shrink-0">
                {valid ? (
                  <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${look.badge}`}>
                    <span className="tabular-nums">{Math.round(pct)}%</span> · {band.grade}
                    {band.remark ? ` · ${band.remark}` : ""}
                  </span>
                ) : (
                  <span className="text-xs font-medium text-slate-400">{form.score !== "" ? `Enter 0 to ${max || "?"}` : "Enter a score"}</span>
                )}
              </span>
            </div>
            <p className="mt-2 text-xs text-slate-500">
              {Number(form.maxScore) === schoolDefault ? (
                <>School default for {typeLabel}: out of {schoolDefault}. You can change it for this assessment.</>
              ) : (
                <>
                  School default for {typeLabel} is {schoolDefault}.{" "}
                  <button
                    type="button"
                    className="font-semibold text-kc-navy hover:underline"
                    onClick={() => {
                      setMaxTouched(false);
                      set("maxScore", String(schoolDefault));
                    }}
                  >
                    Use {schoolDefault}
                  </button>
                </>
              )}
            </p>
          </fieldset>

          <div>
            <label htmlFor="as-remarks" className={label}>
              Remarks <span className="font-normal text-slate-400">(optional)</span>
            </label>
            <textarea id="as-remarks" rows={2} value={form.remarks} onChange={(e) => set("remarks", e.target.value)} placeholder="Add teacher remarks…" className={inputClass} />
          </div>
        </form>

        <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3">
          <button type="button" onClick={onClose} disabled={saving} className={btn.secondary}>
            Cancel
          </button>
          <button type="button" onClick={submit} disabled={saving} className={btn.primary}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {editing ? "Save changes" : "Record"}
          </button>
        </div>
      </div>
    </div>
  );
}
