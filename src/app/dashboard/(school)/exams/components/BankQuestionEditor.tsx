"use client";

import { useEffect, useRef, useState } from "react";
import { BookMarked, ImagePlus, Loader2, Plus, Trash2, X } from "lucide-react";
import toast from "react-hot-toast";
import { type BankItem, DIFFICULTY, type Difficulty, TopicsInput } from "./bankUi";
import { useSchoolFeatures } from "@/context/SchoolFeaturesContext";
import { TERM_OPTIONS, useAcademicTerms } from "./useAcademicTerms";
import { cachedFetch } from "@/utils/clientCache";

type QType = "single-choice" | "true-false" | "theory";

type Option = { _id: string; name: string; section?: string };
const field = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-kc-ink focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15";

/** Write a new bank question, or edit one (author and school leaders only; the server checks). */
export default function BankQuestionEditor({
  schoolId,
  item,
  topicSuggestions = [],
  onClose,
  onSaved,
}: {
  schoolId: string;
  item: BankItem | null;
  topicSuggestions?: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [subjects, setSubjects] = useState<Option[]>([]);
  const [classes, setClasses] = useState<Option[]>([]);
  const [subjectId, setSubjectId] = useState(item?.subject?._id || "");
  const [classId, setClassId] = useState(item?.class?._id || "");
  const [term, setTerm] = useState(item?.term || "");
  const [academicYear, setAcademicYear] = useState(item?.academicYear || "");
  const { sessions } = useAcademicTerms();
  const termChoices = term && !TERM_OPTIONS.includes(term) ? [...TERM_OPTIONS, term] : TERM_OPTIONS;
  const yearChoices = academicYear && !sessions.includes(academicYear) ? [academicYear, ...sessions] : sessions;
  const [text, setText] = useState(item?.text || "");
  const [type, setType] = useState<QType>(item?.type || "single-choice");
  const [options, setOptions] = useState(item?.options?.length ? item.options.map((o) => ({ ...o })) : [0, 1, 2, 3].map(() => ({ text: "", isCorrect: false })));
  const [markingGuide, setMarkingGuide] = useState(item?.markingGuide || "");
  const { levelFor } = useSchoolFeatures();
  const theoryAllowed = levelFor("cbt-theory") === "on";
  const [marks, setMarks] = useState<number | string>(item?.marks ?? 1);
  const [difficulty, setDifficulty] = useState<Difficulty | "">(item?.difficulty || "");
  const [topics, setTopics] = useState<string[]>(item?.topics || []);
  const [image, setImage] = useState<{ url: string | null; publicId: string | null }>({ url: item?.imageUrl || null, publicId: item?.imagePublicId || null });
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const uploaded = useRef(new Set<string>()); // uploaded here and not saved yet

  useEffect(() => {
    fetch(`/api/teacher/subjects?schoolId=${schoolId}`).then((r) => (r.ok ? r.json() : null)).then((d) => setSubjects(d?.subjects || [])).catch(() => {});
    cachedFetch(`/api/teacher/classes?schoolId=${schoolId}`).then((r) => (r.ok ? r.json() : null)).then((d) => setClasses(d?.classes || [])).catch(() => {});
  }, [schoolId]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const discard = (publicId: string | null) => {
    if (!publicId || !uploaded.current.has(publicId)) return;
    uploaded.current.delete(publicId);
    fetch("/api/cloudinary", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ publicId }) }).catch(() => {});
  };
  const close = () => {
    uploaded.current.forEach((id) => discard(id));
    onClose();
  };

  const upload = async (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) return toast.error("Choose an image file");
    if (file.size > 5 * 1024 * 1024) return toast.error("The image must be under 5MB");
    setUploading(true);
    try {
      const fileData = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result as string);
        r.onerror = () => reject(new Error("Couldn't read the file"));
        r.readAsDataURL(file);
      });
      const res = await fetch("/api/cloudinary", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fileData, folderName: "rayob/exam-questions" }) });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || d.message || "Upload failed");
      discard(image.publicId);
      uploaded.current.add(d.publicId);
      setImage({ url: d.url, publicId: d.publicId });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  const changeType = (t: QType) => {
    setType(t);
    setOptions(t === "true-false" ? [{ text: "True", isCorrect: true }, { text: "False", isCorrect: false }] : [0, 1, 2, 3].map(() => ({ text: "", isCorrect: false })));
    if (t === "theory" && Number(marks) === 1) setMarks(5);
  };

  const save = async () => {
    if (uploading) return toast.error("Wait for the image to finish uploading");
    setSaving(true);
    try {
      const body = { schoolId, subjectId, classId: classId || null, term, academicYear, text, type, options: type === "theory" ? [] : options, markingGuide: type === "theory" ? markingGuide : "", marks: Number(marks), difficulty: difficulty || null, topics, imageUrl: image.url, imagePublicId: image.publicId };
      const res = await fetch(item ? `/api/question-bank/${item._id}` : "/api/question-bank", {
        method: item ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.message || "Couldn't save the question");
      uploaded.current.clear();
      toast.success(item ? "Question updated. Exams that already use it keep their own copy." : "Question added to the bank");
      onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save the question");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="bq-title">
      <div className="absolute inset-0 bg-kc-ink/50 backdrop-blur-sm" onClick={close} aria-hidden="true" />
      <div className="kc-anim-drop relative flex max-h-[94vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl">
        <div className="flex items-start gap-3 border-b border-slate-100 bg-gradient-to-br from-kc-sky/70 via-white to-kc-cream/60 px-5 py-4">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-kc-navy text-white">
            <BookMarked className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="bq-title" className="font-display text-lg font-semibold text-kc-ink">
              {item ? "Edit bank question" : "New bank question"}
            </h2>
            <p className="text-sm text-slate-500">{item ? "Exams that already use this question keep their own copy." : "Ready to reuse in any exam at your school."}</p>
          </div>
          <button type="button" onClick={close} aria-label="Close" className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-medium text-kc-ink">
              Subject
              <select value={subjectId} onChange={(e) => setSubjectId(e.target.value)} className={`${field} mt-1`}>
                <option value="">Choose a subject</option>
                {subjects.map((s) => (
                  <option key={s._id} value={s._id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm font-medium text-kc-ink">
              Class <span className="font-normal text-slate-400">(optional)</span>
              <select value={classId} onChange={(e) => setClassId(e.target.value)} className={`${field} mt-1`}>
                <option value="">Any class</option>
                {classes.map((c) => (
                  <option key={c._id} value={c._id}>
                    {c.name}
                    {c.section ? ` ${c.section}` : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm font-medium text-kc-ink">
              Term <span className="font-normal text-slate-400">(optional)</span>
              <select value={term} onChange={(e) => setTerm(e.target.value)} className={`${field} mt-1`}>
                <option value="">Any term</option>
                {termChoices.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </label>
            <label className="text-sm font-medium text-kc-ink">
              Session <span className="font-normal text-slate-400">(optional)</span>
              <select value={academicYear} onChange={(e) => setAcademicYear(e.target.value)} className={`${field} mt-1`}>
                <option value="">Any session</option>
                {yearChoices.map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </label>
          </div>

          <label className="block text-sm font-medium text-kc-ink">
            Question
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} className={`${field} mt-1`} placeholder="Type the question" />
          </label>

          <div>
            {image.url ? (
              <div className="relative inline-block">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={image.url} alt="Question diagram" className="max-h-48 rounded-xl border border-slate-200" />
                <button
                  type="button"
                  onClick={() => {
                    discard(image.publicId);
                    setImage({ url: null, publicId: null });
                  }}
                  aria-label="Remove diagram"
                  className="absolute -right-2 -top-2 rounded-full bg-red-500 p-1 text-white shadow hover:bg-red-600"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <label className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1 text-sm font-medium text-kc-navy hover:bg-kc-sky/60 ${uploading ? "pointer-events-none opacity-60" : ""}`}>
                {uploading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <ImagePlus className="h-4 w-4" aria-hidden="true" />}
                {uploading ? "Uploading…" : "Add diagram"}
                <input type="file" accept="image/*" className="hidden" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
              </label>
            )}
          </div>

          <div className="flex flex-wrap gap-3">
            <label className="flex items-center gap-2 text-sm text-slate-600">
              Type
              <select value={type} onChange={(e) => changeType(e.target.value as QType)} className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm">
                <option value="single-choice">Single choice</option>
                <option value="true-false">True / False</option>
                {(theoryAllowed || type === "theory") && <option value="theory">Theory (marked by a teacher)</option>}
              </select>
            </label>
            <label className="flex items-center gap-2 text-sm text-slate-600">
              Marks
              <input type="number" min={1} max={100} value={marks} onChange={(e) => setMarks(e.target.value)} className="w-16 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm" />
            </label>
          </div>

          {type === "theory" && (
            <label className="block text-sm font-medium text-kc-ink">
              Marking guide <span className="font-normal text-slate-400">(optional; only teachers see it)</span>
              <textarea
                value={markingGuide}
                onChange={(e) => setMarkingGuide(e.target.value)}
                rows={4}
                maxLength={4000}
                className={`${field} mt-1`}
                placeholder="The model answer, or the points to look for and how many marks each is worth"
              />
            </label>
          )}

          <fieldset className={`space-y-2 ${type === "theory" ? "hidden" : ""}`}>
            <legend className="mb-1 text-sm font-medium text-kc-ink">Options: tick the correct answer</legend>
            {options.map((o, i) => (
              <div key={i} className={`flex items-center gap-2 rounded-xl p-1 ${o.isCorrect ? "bg-emerald-50 ring-1 ring-emerald-200" : ""}`}>
                <input
                  type="radio"
                  name="bq-correct"
                  checked={o.isCorrect}
                  onChange={() => setOptions((prev) => prev.map((x, xi) => ({ ...x, isCorrect: xi === i })))}
                  aria-label={`Option ${i + 1} is the correct answer`}
                  className="ml-1.5 h-4 w-4 shrink-0 accent-emerald-600"
                />
                <input
                  value={o.text}
                  disabled={type === "true-false"}
                  onChange={(e) => setOptions((prev) => prev.map((x, xi) => (xi === i ? { ...x, text: e.target.value } : x)))}
                  placeholder={`Option ${i + 1}`}
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm disabled:bg-slate-50"
                />
                {type === "single-choice" && (
                  <button
                    type="button"
                    disabled={options.length <= 2}
                    onClick={() => setOptions((prev) => prev.filter((_, xi) => xi !== i))}
                    aria-label={`Remove option ${i + 1}`}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-red-500 hover:bg-red-50 disabled:opacity-30"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            ))}
            {type === "single-choice" && options.length < 8 && (
              <button type="button" onClick={() => setOptions((prev) => [...prev, { text: "", isCorrect: false }])} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-medium text-kc-navy hover:bg-kc-sky/60">
                <Plus className="h-4 w-4" aria-hidden="true" /> Add option
              </button>
            )}
          </fieldset>

          <div className="grid gap-3 sm:grid-cols-[auto,1fr]">
            <fieldset>
              <legend className="mb-1 text-sm font-medium text-kc-ink">Difficulty</legend>
              <div className="flex gap-1.5" role="radiogroup" aria-label="Difficulty">
                {(["", "easy", "medium", "hard"] as const).map((d) => (
                  <button
                    key={d || "none"}
                    type="button"
                    role="radio"
                    aria-checked={difficulty === d}
                    onClick={() => setDifficulty(d)}
                    className={`rounded-full px-3 py-1.5 text-xs font-semibold ring-1 transition ${difficulty === d ? (d ? DIFFICULTY[d].className : "bg-slate-700 text-white ring-slate-700") : "bg-white text-slate-500 ring-slate-200"}`}
                  >
                    {d ? DIFFICULTY[d].label : "Not set"}
                  </button>
                ))}
              </div>
            </fieldset>
            <label className="block text-sm font-medium text-kc-ink" htmlFor="bq-topics">
              Topics <span className="font-normal text-slate-400">(up to 8)</span>
              <div className="mt-1">
                <TopicsInput id="bq-topics" value={topics} onChange={setTopics} suggestions={topicSuggestions} />
              </div>
            </label>
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3">
          <button type="button" onClick={close} className="rounded-full border border-slate-200 bg-white px-5 py-2 text-sm font-semibold text-kc-navy hover:border-kc-navy/30">
            Cancel
          </button>
          <button type="button" onClick={save} disabled={saving || uploading} className="inline-flex items-center gap-2 rounded-full bg-kc-navy px-5 py-2 text-sm font-semibold text-white shadow-md shadow-kc-navy/20 hover:bg-kc-ink disabled:opacity-60">
            {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {item ? "Save changes" : "Add to bank"}
          </button>
        </div>
      </div>
    </div>
  );
}
