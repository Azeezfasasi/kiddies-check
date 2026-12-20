"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2, Loader, ImagePlus, X, BookMarked, PenLine, ListChecks } from "lucide-react";
import toast from "react-hot-toast";
import { type BankItem, DIFFICULTY, type Difficulty, TopicsInput } from "./bankUi";
import QuestionBankPicker from "./QuestionBankPicker";
import { useSchoolFeatures } from "@/context/SchoolFeaturesContext";
import { TERM_OPTIONS, useAcademicTerms } from "./useAcademicTerms";
import { cachedFetch } from "@/utils/clientCache";

type OptionDraft = { _id?: string; text: string; isCorrect: boolean };

type QuestionDraft = {
  _id?: string;
  text: string;
  imageUrl: string | null;
  imagePublicId: string | null;
  type: string;
  marks: number | string;
  options: OptionDraft[];
  // Theory questions: the model answer or points to look for (staff only)
  markingGuide?: string;
  difficulty?: Difficulty | null;
  topics?: string[];
  // Set when the question came from (or was saved to) the school's question bank
  bankItemId?: string | null;
  bankSnapshot?: string;
  bankCanEdit?: boolean;
  updateBank?: boolean;
};

/** What a question looked like when it came from the bank, to tell whether it's been edited. */
export const bankSnapshotOf = (q: { text: string; type: string; options: { text: string; isCorrect: boolean }[]; imagePublicId?: string | null; markingGuide?: string }) =>
  JSON.stringify([q.text.trim(), q.type, q.options.map((o) => [o.text.trim(), !!o.isCorrect]), q.imagePublicId || null, q.type === "theory" ? (q.markingGuide || "").trim() : ""]);

const emptyOption = (): OptionDraft => ({ text: "", isCorrect: false });

const emptyQuestion = (): QuestionDraft => ({
  text: "",
  imageUrl: null,
  imagePublicId: null,
  type: "single-choice",
  marks: 1,
  options: [emptyOption(), emptyOption(), emptyOption(), emptyOption()],
  difficulty: null,
  topics: [],
});

const theoryQuestion = (): QuestionDraft => ({ ...emptyQuestion(), type: "theory", marks: 5, options: [], markingGuide: "" });

const trueFalseOptions = () => [
  { text: "True", isCorrect: true },
  { text: "False", isCorrect: false },
];

export type ExamFormValues = {
  classId: string;
  subjectId: string;
  title: string;
  term: string;
  academicYear: string;
  durationMinutes: number | string;
  instructions: string;
  format: "objective" | "mixed";
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  questions: QuestionDraft[];
};

type ExamFormProps = {
  initialValues?: Partial<ExamFormValues>;
  submitLabel: string;
  // Students have attempted the exam: questions/options can be corrected but not added,
  // removed or retyped, and class/subject are fixed.
  lockStructure?: boolean;
  // Receives the payload (schoolId included); throw an Error to show a toast and stay on the page.
  onSubmit: (payload: ExamFormValues & { schoolId: string }, userId: string) => Promise<void>;
};

export default function ExamForm({ initialValues, submitLabel, lockStructure = false, onSubmit }: ExamFormProps) {
  const router = useRouter();
  const [schoolId, setSchoolId] = useState("");
  const [userId, setUserId] = useState("");
  const [classes, setClasses] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingIndex, setUploadingIndex] = useState<number | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  const [classId, setClassId] = useState(initialValues?.classId || "");
  const [subjectId, setSubjectId] = useState(initialValues?.subjectId || "");
  const [title, setTitle] = useState(initialValues?.title || "");
  const [term, setTerm] = useState(initialValues?.term || "First Term");
  const [academicYear, setAcademicYear] = useState(initialValues?.academicYear || "");
  const [durationMinutes, setDurationMinutes] = useState<number | string>(initialValues?.durationMinutes ?? 30);
  const [instructions, setInstructions] = useState(initialValues?.instructions || "");
  const [shuffleQuestions, setShuffleQuestions] = useState(initialValues?.shuffleQuestions ?? true);
  const [shuffleOptions, setShuffleOptions] = useState(initialValues?.shuffleOptions ?? true);
  const [format, setFormat] = useState<"objective" | "mixed">(initialValues?.format === "mixed" ? "mixed" : "objective");
  // Theory questions can be switched off for a school by KiddiesCheck
  const { levelFor } = useSchoolFeatures();
  const theoryAllowed = levelFor("cbt-theory") === "on";
  const mixed = format === "mixed";
  // Term and session come from the school's academic calendar. A new exam starts on the
  // current term; an older exam keeps its saved value even if the calendar no longer lists it.
  const calendar = useAcademicTerms();
  const termChoices = term && !TERM_OPTIONS.includes(term) ? [...TERM_OPTIONS, term] : TERM_OPTIONS;
  const yearChoices = academicYear && !calendar.sessions.includes(academicYear) ? [academicYear, ...calendar.sessions] : calendar.sessions;
  const currentTerm = calendar.current;
  useEffect(() => {
    if (!currentTerm || initialValues?.academicYear) return;
    if (!initialValues?.term) setTerm(currentTerm.term);
    setAcademicYear((y) => y || currentTerm.session);
  }, [currentTerm, initialValues?.academicYear, initialValues?.term]);
  const [questions, setQuestions] = useState<QuestionDraft[]>(
    initialValues?.questions?.length ? initialValues.questions : [emptyQuestion()]
  );

  // Images uploaded while this form is open and not yet saved. If they're removed or
  // replaced before saving, we delete them straight away. Images that were already
  // saved are cleaned up by the server when the exam is saved without them.
  const unsavedUploads = useRef(new Set<string>());

  useEffect(() => {
    const storedSchoolId = localStorage.getItem("activeSchoolId") || localStorage.getItem("schoolId");
    const storedUserId = localStorage.getItem("userId");
    const token = localStorage.getItem("token");

    if (!token || !storedSchoolId) {
      router.push(token ? "/dashboard/exams" : "/login");
      return;
    }

    setSchoolId(storedSchoolId);
    setUserId(storedUserId || "");

    const loadClasses = async () => {
      try {
        const res = await cachedFetch(`/api/teacher/classes?schoolId=${storedSchoolId}`, {
          headers: { "x-user-id": storedUserId },
        });
        const data = await res.json();
        setClasses(data.classes || []);
      } catch (error) {
        console.error(error);
      } finally {
        setLoading(false);
      }
    };

    loadClasses();
  }, [router]);

  useEffect(() => {
    if (!classId || !schoolId) {
      setSubjects([]);
      setSubjectId("");
      return;
    }

    const loadSubjects = async () => {
      try {
        const res = await fetch(`/api/teacher/subjects?schoolId=${schoolId}&classId=${classId}`, {
          headers: { "x-user-id": userId },
        });
        const data = await res.json();
        const loaded = data.subjects || [];
        setSubjects(loaded);
        // Keep the current subject (e.g. when editing) if it belongs to this class
        setSubjectId((current) => (loaded.some((s) => s._id === current) ? current : ""));
      } catch (error) {
        console.error(error);
        setSubjects([]);
      }
    };

    loadSubjects();
  }, [classId, schoolId, userId]);

  const discardUnsavedImage = (publicId: string | null) => {
    if (!publicId || !unsavedUploads.current.has(publicId)) return;
    unsavedUploads.current.delete(publicId);
    fetch("/api/cloudinary", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ publicId }),
    }).catch((error) => console.error("Failed to delete unused image", error));
  };

  const updateQuestion = (index, patch) => {
    setQuestions((prev) => prev.map((q, i) => (i === index ? { ...q, ...patch } : q)));
  };

  const readFileAsDataUrl = (file: File) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(new Error("Failed to read file"));
      reader.readAsDataURL(file);
    });

  const uploadQuestionImage = async (index: number, file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Please select a valid image file");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Image size must be less than 5MB");
      return;
    }

    setUploadingIndex(index);
    try {
      const fileData = await readFileAsDataUrl(file);
      const response = await fetch("/api/cloudinary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileData, folderName: "rayob/exam-questions" }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || data.message || "Upload failed");
      unsavedUploads.current.add(data.publicId);
      updateQuestion(index, { imageUrl: data.url, imagePublicId: data.publicId });
    } catch (error) {
      toast.error(error.message);
    } finally {
      setUploadingIndex(null);
    }
  };

  const removeQuestionImage = (index: number) => {
    discardUnsavedImage(questions[index]?.imagePublicId);
    updateQuestion(index, { imageUrl: null, imagePublicId: null });
  };

  const changeQuestionType = (index, type) => {
    updateQuestion(index, {
      type,
      options: type === "true-false" ? trueFalseOptions() : type === "theory" ? [] : [emptyOption(), emptyOption()],
      ...(type === "theory" ? { markingGuide: questions[index]?.markingGuide || "" } : {}),
    });
  };

  const chooseFormat = (next: "objective" | "mixed") => {
    if (next === "objective" && questions.some((q) => q.type === "theory")) {
      toast.error("Remove the theory questions first, or keep this exam as Objective + Theory");
      return;
    }
    setFormat(next);
  };

  const updateOption = (qIndex, oIndex, text) => {
    setQuestions((prev) =>
      prev.map((q, i) =>
        i !== qIndex ? q : { ...q, options: q.options.map((o, oi) => (oi === oIndex ? { ...o, text } : o)) }
      )
    );
  };

  const setCorrectOption = (qIndex, oIndex) => {
    setQuestions((prev) =>
      prev.map((q, i) =>
        i !== qIndex ? q : { ...q, options: q.options.map((o, oi) => ({ ...o, isCorrect: oi === oIndex })) }
      )
    );
  };

  const addOption = (qIndex) => {
    setQuestions((prev) => prev.map((q, i) => (i !== qIndex ? q : { ...q, options: [...q.options, emptyOption()] })));
  };

  const removeOption = (qIndex, oIndex) => {
    setQuestions((prev) =>
      prev.map((q, i) => (i !== qIndex || q.options.length <= 2 ? q : { ...q, options: q.options.filter((_, oi) => oi !== oIndex) }))
    );
  };

  const addQuestion = () => setQuestions((prev) => [...prev, emptyQuestion()]);
  const addTheoryQuestion = () => setQuestions((prev) => [...prev, theoryQuestion()]);

  // Questions picked from the bank become this exam's own copies
  const addFromBank = (items: BankItem[]) => {
    const drafts: QuestionDraft[] = items.map((i) => ({
      text: i.text,
      imageUrl: i.imageUrl,
      imagePublicId: i.imagePublicId,
      type: i.type,
      marks: i.marks,
      options: i.type === "theory" ? [] : i.options.map((o) => ({ text: o.text, isCorrect: o.isCorrect })),
      markingGuide: i.markingGuide || "",
      difficulty: i.difficulty,
      topics: i.topics,
      bankItemId: i._id,
      bankSnapshot: bankSnapshotOf(i),
      bankCanEdit: i.canEdit,
      updateBank: i.canEdit,
    }));
    setQuestions((prev) => {
      const blank = prev.length === 1 && !prev[0].text.trim() && prev[0].options.every((o) => !o.text.trim() || prev[0].type === "true-false") && !prev[0].imageUrl && !prev[0].markingGuide?.trim();
      return blank ? drafts : [...prev, ...drafts];
    });
    setPickerOpen(false);
    toast.success(`Added ${items.length} question${items.length === 1 ? "" : "s"} from the bank`);
  };
  const removeQuestion = (index) => {
    if (questions.length <= 1) return;
    discardUnsavedImage(questions[index]?.imagePublicId);
    setQuestions((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (uploadingIndex !== null) {
      toast.error("Please wait for the image upload to finish");
      return;
    }
    if (!classId || !subjectId || !title.trim() || !term.trim() || !academicYear.trim() || !durationMinutes) {
      toast.error("Please fill in class, subject, title, term, academic year and duration");
      return;
    }
    for (const [index, q] of questions.entries()) {
      if (!q.text.trim()) {
        toast.error(`Question ${index + 1} needs text`);
        return;
      }
      if (q.type === "theory") {
        if (!mixed) {
          toast.error(`Question ${index + 1} is a theory question. Choose "Objective + Theory" as the exam type.`);
          return;
        }
        continue;
      }
      if (q.options.filter((o) => o.isCorrect).length !== 1) {
        toast.error(`Question ${index + 1} needs exactly one correct option`);
        return;
      }
      if (q.options.some((o) => !o.text.trim())) {
        toast.error(`Question ${index + 1} has a blank option`);
        return;
      }
    }

    setSaving(true);
    try {
      await onSubmit(
        {
          schoolId,
          classId,
          subjectId,
          title,
          term,
          academicYear,
          durationMinutes: Number(durationMinutes),
          instructions,
          format,
          shuffleQuestions,
          shuffleOptions,
          questions,
        },
        userId
      );
      unsavedUploads.current.clear();
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center items-center h-64">
        <Loader className="h-8 w-8 animate-spin text-kc-navy" />
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5 pb-4">
      <section className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm sm:p-5 space-y-4">
      <h2 className="font-display text-xl font-semibold text-kc-ink">Exam details</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="mb-1.5 block text-sm font-medium text-slate-700">Class</label>
          <select value={classId} onChange={(e) => setClassId(e.target.value)} disabled={lockStructure} className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15 disabled:bg-slate-50 disabled:text-slate-500">
            <option value="">Select class</option>
            {classes.map((c) => (
              <option key={c._id} value={c._id}>{c.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1.5 block text-sm font-medium text-slate-700">Subject</label>
          <select value={subjectId} onChange={(e) => setSubjectId(e.target.value)} disabled={!classId || lockStructure} className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15 disabled:bg-slate-50 disabled:text-slate-500">
            <option value="">{classId ? "Select subject" : "Select a class first"}</option>
            {subjects.map((s) => (
              <option key={s._id} value={s._id}>{s.name}</option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label className="mb-1.5 block text-sm font-medium text-slate-700">Exam Title</label>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Mathematics Mid-Term CBT" className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15" />
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label className="mb-1.5 block text-sm font-medium text-slate-700">Term</label>
          <select value={term} onChange={(e) => setTerm(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15">
            {termChoices.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1.5 block text-sm font-medium text-slate-700">Academic Year</label>
          <select value={academicYear} onChange={(e) => setAcademicYear(e.target.value)} disabled={!calendar.loaded && !academicYear} className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15 disabled:bg-slate-50 disabled:text-slate-400">
            {!academicYear && <option value="">{calendar.loaded ? "Choose a session" : "Loading…"}</option>}
            {yearChoices.map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1.5 block text-sm font-medium text-slate-700">Duration (minutes)</label>
          <input type="number" min="1" value={durationMinutes} onChange={(e) => setDurationMinutes(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15" />
        </div>
      </div>

      <div>
        <label className="mb-1.5 block text-sm font-medium text-slate-700">Instructions (optional)</label>
        <textarea value={instructions} onChange={(e) => setInstructions(e.target.value)} rows={2} placeholder="Shown to students before they start" className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15" />
      </div>

      {(theoryAllowed || mixed) && (
        <fieldset>
          <legend className="mb-1.5 block text-sm font-medium text-slate-700">Exam type</legend>
          <div className="grid gap-3 sm:grid-cols-2" role="radiogroup">
            {[
              { value: "objective" as const, icon: ListChecks, title: "Objective only", text: "Multiple choice and True / False. Marked automatically the moment students submit." },
              { value: "mixed" as const, icon: PenLine, title: "Objective + Theory", text: "Add theory questions students answer in their own words. Teachers mark them, then the result is released." },
            ].map((o) => {
              const on = format === o.value;
              const disabled = lockStructure || (o.value === "mixed" && !theoryAllowed && !mixed);
              return (
                <label key={o.value} className={`flex items-start gap-3 rounded-xl border px-3.5 py-3 transition ${on ? "border-kc-navy/40 bg-kc-sky/50 ring-1 ring-kc-navy/20" : "border-slate-200 bg-white"} ${disabled ? "cursor-not-allowed opacity-70" : "cursor-pointer"}`}>
                  <input type="radio" name="exam-format" value={o.value} checked={on} disabled={disabled} onChange={() => chooseFormat(o.value)} className="mt-0.5 h-4 w-4 shrink-0 accent-kc-navy" />
                  <o.icon className={`mt-0.5 h-4 w-4 shrink-0 ${on ? "text-kc-navy" : "text-slate-400"}`} aria-hidden="true" />
                  <span>
                    <span className="block text-sm font-semibold text-kc-ink">{o.title}</span>
                    <span className="mt-0.5 block text-xs text-slate-500">{o.text}</span>
                  </span>
                </label>
              );
            })}
          </div>
          {lockStructure && <p className="mt-2 text-xs text-slate-500">Students have taken this exam, so its type can&apos;t change.</p>}
        </fieldset>
      )}

      <fieldset>
        <legend className="mb-1.5 block text-sm font-medium text-slate-700">Stop copying</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {[
            { on: shuffleQuestions, set: setShuffleQuestions, title: "Mix up the question order", text: "Each student gets the questions in a different order, so question numbers don't match the person beside them." },
            { on: shuffleOptions, set: setShuffleOptions, title: "Mix up the answer options", text: "Options appear in a different order for each student. True / False and \"All of the above\" stay in place." },
          ].map((s) => (
            <label key={s.title} className={`flex cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-3 transition ${s.on ? "border-kc-navy/30 bg-kc-sky/40" : "border-slate-200 bg-white"}`}>
              <input type="checkbox" checked={s.on} onChange={(e) => s.set(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-kc-navy focus:ring-kc-navy" />
              <span>
                <span className="block text-sm font-semibold text-kc-ink">{s.title}</span>
                <span className="mt-0.5 block text-xs text-slate-500">{s.text}</span>
              </span>
            </label>
          ))}
        </div>
        <p className="mt-2 text-xs text-slate-500">Each student keeps the same order if they reload. Marking isn&apos;t affected.</p>
      </fieldset>
      </section>

      <div className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-semibold text-kc-ink">Questions</h2>
            <p className="text-sm text-slate-500">
              {questions.length} question{questions.length === 1 ? "" : "s"} · {questions.reduce((n, q) => n + (Number(q.marks) || 0), 0)} marks in total.{" "}
              {mixed ? "Tick the correct answer for objective questions; theory questions are marked by a teacher." : "Tick the correct answer for each."}
            </p>
          </div>
          {!lockStructure && (
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setPickerOpen(true)} className="inline-flex items-center gap-1.5 rounded-full border border-kc-navy/20 bg-kc-sky px-4 py-2 text-sm font-semibold text-kc-navy transition hover:border-kc-navy/40">
                <BookMarked className="h-4 w-4" /> Add from question bank
              </button>
              <button type="button" onClick={addQuestion} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-kc-navy transition hover:border-kc-navy/30">
                <Plus className="h-4 w-4" /> {mixed ? "Objective question" : "Write a new question"}
              </button>
              {mixed && (
                <button type="button" onClick={addTheoryQuestion} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-kc-navy transition hover:border-kc-navy/30">
                  <PenLine className="h-4 w-4" /> Theory question
                </button>
              )}
            </div>
          )}
        </div>

        {questions.map((q, qIndex) => (
          <div key={qIndex} className={`rounded-2xl border bg-white p-4 shadow-sm sm:p-5 ${q.type === "theory" ? "border-violet-200" : "border-slate-200/70"}`}>
            <div className="mb-3 flex items-start justify-between gap-3">
              <span className="mt-1.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-kc-sky text-sm font-bold text-kc-navy">{qIndex + 1}</span>
              <textarea
                value={q.text}
                onChange={(e) => updateQuestion(qIndex, { text: e.target.value })}
                placeholder="Question text"
                rows={2}
                className="flex-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15"
              />
              {!lockStructure && (
                <button type="button" onClick={() => removeQuestion(qIndex)} disabled={questions.length <= 1} aria-label={`Remove question ${qIndex + 1}`} className="mt-1.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-red-500 transition hover:bg-red-50 disabled:opacity-30">
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="mb-3 pl-11">
              {q.imageUrl ? (
                <div className="relative inline-block">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={q.imageUrl} alt={`Diagram for question ${qIndex + 1}`} className="max-h-64 rounded-xl border border-slate-200" />
                  <button
                    type="button"
                    onClick={() => removeQuestionImage(qIndex)}
                    title="Remove diagram"
                    className="absolute -right-2 -top-2 rounded-full bg-red-500 p-1 text-white shadow hover:bg-red-600"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <label className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1 text-sm font-medium text-kc-navy transition hover:bg-kc-sky/60 ${uploadingIndex !== null ? "pointer-events-none opacity-60" : ""}`}>
                  {uploadingIndex === qIndex ? <Loader className="w-4 h-4 animate-spin" /> : <ImagePlus className="w-4 h-4" />}
                  {uploadingIndex === qIndex ? "Uploading..." : "Add diagram"}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    disabled={uploadingIndex !== null}
                    onChange={(e) => {
                      uploadQuestionImage(qIndex, e.target.files?.[0]);
                      e.target.value = "";
                    }}
                  />
                </label>
              )}
            </div>

            <div className="mb-3 flex flex-wrap items-center gap-3 pl-11">
              <label className="flex items-center gap-2 text-sm text-slate-500">
                Type
                <select value={q.type} onChange={(e) => changeQuestionType(qIndex, e.target.value)} disabled={lockStructure} className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm disabled:bg-slate-50">
                  <option value="single-choice">Single choice</option>
                  <option value="true-false">True / False</option>
                  {(mixed || q.type === "theory") && <option value="theory">Theory (marked by a teacher)</option>}
                </select>
              </label>
              <label className="flex items-center gap-2 text-sm text-slate-500">
                Marks
                <input type="number" min="1" value={q.marks} onChange={(e) => updateQuestion(qIndex, { marks: e.target.value })} className="w-16 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm" />
              </label>
              <label className="flex items-center gap-2 text-sm text-slate-500">
                Difficulty
                <select
                  value={q.difficulty || ""}
                  onChange={(e) => updateQuestion(qIndex, { difficulty: (e.target.value || null) as Difficulty | null })}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm"
                >
                  <option value="">Not set</option>
                  {(Object.keys(DIFFICULTY) as Difficulty[]).map((d) => (
                    <option key={d} value={d}>
                      {DIFFICULTY[d].label}
                    </option>
                  ))}
                </select>
              </label>
              {q.bankItemId && (
                <span className="inline-flex items-center gap-1 rounded-full bg-kc-sky px-2.5 py-1 text-xs font-semibold text-kc-navy" title="This question came from or is saved in your school's question bank">
                  <BookMarked className="h-3.5 w-3.5" aria-hidden="true" /> In the question bank
                </span>
              )}
            </div>

            <div className="mb-3 pl-11">
              <label className="mb-1 block text-xs font-medium text-slate-500" htmlFor={`topics-${qIndex}`}>
                Topics <span className="font-normal text-slate-400">(optional, helps teachers find it in the bank)</span>
              </label>
              <TopicsInput id={`topics-${qIndex}`} value={q.topics || []} onChange={(topics) => updateQuestion(qIndex, { topics })} />
            </div>

            {q.bankItemId && q.bankSnapshot && q.bankSnapshot !== bankSnapshotOf(q) && (
              <div className="mb-3 ml-11 rounded-xl border border-kc-navy/15 bg-kc-sky/40 px-3 py-2 text-sm text-slate-700">
                {q.bankCanEdit === false ? (
                  <p>You&apos;ve changed this bank question. Your version will be saved to the bank as a new question; the original stays as it is.</p>
                ) : (
                  <label className="flex items-start gap-2">
                    <input type="checkbox" checked={!!q.updateBank} onChange={(e) => updateQuestion(qIndex, { updateBank: e.target.checked })} className="mt-0.5 h-4 w-4 accent-kc-navy" />
                    <span>
                      <strong className="font-semibold">Also update the question bank&apos;s copy.</strong> Leave unticked to keep the original in the bank and save your version as a new question. Other exams always keep their own copies.
                    </span>
                  </label>
                )}
              </div>
            )}

            {q.type === "theory" && (
              <div className="pl-11">
                <label htmlFor={`guide-${qIndex}`} className="mb-1 block text-xs font-medium text-slate-500">
                  Marking guide <span className="font-normal text-slate-400">(optional; only teachers see it, when marking)</span>
                </label>
                <textarea
                  id={`guide-${qIndex}`}
                  value={q.markingGuide || ""}
                  onChange={(e) => updateQuestion(qIndex, { markingGuide: e.target.value })}
                  rows={3}
                  maxLength={4000}
                  placeholder="The model answer, or the points to look for and how many marks each is worth"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15"
                />
                <p className="mt-1.5 text-xs text-slate-500">Students type their answer in a text box.</p>
              </div>
            )}

            <div className={`space-y-2 pl-11 ${q.type === "theory" ? "hidden" : ""}`}>
              {q.options.map((option, oIndex) => (
                <div key={oIndex} className={`flex items-center gap-2 rounded-xl p-1 transition ${option.isCorrect ? "bg-emerald-50 ring-1 ring-emerald-200" : ""}`}>
                  <input
                    type="radio"
                    name={`correct-${qIndex}`}
                    checked={option.isCorrect}
                    onChange={() => setCorrectOption(qIndex, oIndex)}
                    title="Mark as correct answer"
                    aria-label={`Option ${oIndex + 1} is the correct answer`}
                    className="ml-1.5 h-4 w-4 shrink-0 accent-emerald-600"
                  />
                  <input
                    value={option.text}
                    onChange={(e) => updateOption(qIndex, oIndex, e.target.value)}
                    disabled={q.type === "true-false"}
                    placeholder={`Option ${oIndex + 1}`}
                    className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm disabled:bg-slate-50"
                  />
                  {q.type === "single-choice" && !lockStructure && (
                    <button type="button" onClick={() => removeOption(qIndex, oIndex)} disabled={q.options.length <= 2} aria-label={`Remove option ${oIndex + 1}`} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-red-500 transition hover:bg-red-50 disabled:opacity-30">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
              {q.type === "single-choice" && !lockStructure && (
                <button type="button" onClick={() => addOption(qIndex)} className="rounded-lg px-2 py-1 text-sm font-medium text-kc-navy hover:bg-kc-sky/60">
                  + Add option
                </button>
              )}
            </div>
          </div>
        ))}
        {!lockStructure && (
          <button
            type="button"
            onClick={addQuestion}
            className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 py-4 text-sm font-semibold text-kc-navy transition hover:border-kc-navy/40 hover:bg-white"
          >
            <Plus className="h-4 w-4" /> {mixed ? "Write another objective question" : "Write another question"}
          </button>
        )}
        {!lockStructure && mixed && (
          <button
            type="button"
            onClick={addTheoryQuestion}
            className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-violet-300 py-4 text-sm font-semibold text-violet-800 transition hover:border-violet-400 hover:bg-white"
          >
            <PenLine className="h-4 w-4" /> Write a theory question
          </button>
        )}
        {!lockStructure && (
          <button
            type="button"
            onClick={() => setPickerOpen(true)}
            className="flex w-full items-center justify-center gap-2 rounded-2xl border border-kc-navy/15 bg-kc-sky/40 py-3 text-sm font-semibold text-kc-navy transition hover:bg-kc-sky"
          >
            <BookMarked className="h-4 w-4" /> Add questions from the question bank
          </button>
        )}
      </div>

      {pickerOpen && schoolId && (
        <QuestionBankPicker
          schoolId={schoolId}
          subjectId={subjectId}
          exclude={questions.map((q) => q.bankItemId).filter(Boolean) as string[]}
          kind={mixed ? undefined : "objective"}
          onClose={() => setPickerOpen(false)}
          onAdd={addFromBank}
        />
      )}

      <div className="sticky bottom-0 z-30 -mx-3 border-t border-slate-200 bg-white/95 px-3 py-3 backdrop-blur md:-mx-6 md:px-6">
        <div className="flex items-center justify-between gap-3">
          <p className="hidden text-xs text-slate-500 sm:block">
            {questions.length} question{questions.length === 1 ? "" : "s"} · {questions.reduce((n, q) => n + (Number(q.marks) || 0), 0)} marks
          </p>
          <button
            type="submit"
            disabled={saving || uploadingIndex !== null}
            className="ml-auto inline-flex w-full items-center justify-center gap-2 rounded-full bg-kc-navy px-6 py-2.5 text-sm font-semibold text-white shadow-md shadow-kc-navy/20 transition hover:-translate-y-0.5 hover:bg-kc-ink disabled:opacity-60 sm:w-auto"
          >
            {saving ? <Loader className="h-4 w-4 animate-spin" /> : null}
            {saving ? "Saving…" : submitLabel}
          </button>
        </div>
      </div>
    </form>
  );
}
