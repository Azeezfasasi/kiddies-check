"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  FileText,
  FolderOpen,
  GraduationCap,
  Hand,
  Info,
  Loader2,
  MessageSquarePlus,
  NotebookPen,
  RotateCcw,
  School,
  Sparkles,
  Table2,
  UserX,
  X,
} from "lucide-react";
import { toast } from "react-hot-toast";
import { btn, inputClass } from "@/components/dashboard-ui";
import TopicPicker, { type TopicChip } from "@/components/TopicPicker";
import { ASSESSMENT_TYPES, DEFAULT_MAX_SCORES, gradeBandFor, resolveGradeScale, resolveMaxScores, WAEC_SCALE, type GradeBand, type MaxScores } from "@/utils/assessmentScoring";
import { isMultiCellPaste, parsePastedColumn, parseScoreCell, sheetPercent, summarizeSheet, SHEET_REMARK_MAX, SHEET_TITLE_MAX } from "@/utils/scoreSheet";

// The sheet lists the six types in this order
const TYPE_ORDER = ["classwork", "assignment", "test", "exam", "project", "participation"] as const;
const TYPE_ICONS = { classwork: NotebookPen, assignment: ClipboardList, test: FileText, exam: GraduationCap, project: Sparkles, participation: Hand };
const typeLabel = (v: string) => ASSESSMENT_TYPES.find((t) => t.value === v)?.label || v;

export const SHEET_DRAFT_PREFIX = "kc_scoresheet_draft:";
const draftKey = (userId: string, schoolId: string) => `${SHEET_DRAFT_PREFIX}${userId || "me"}:${schoolId}`;

const today = () => new Date().toISOString().slice(0, 10);
const formatDay = (d: string) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : "");
/** A new id for the sheet, made here so a retried first save can't create a second sheet. */
const newObjectId = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Math.floor(Date.now() / 1000).toString(16).padStart(8, "0") + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
};
const newSaveId = () => (crypto.randomUUID ? crypto.randomUUID() : newObjectId());

type Subject = { _id: string; name: string; teacher?: { _id?: string } | string | null };
type Klass = { _id: string; name: string; section?: string };
type Row = { studentId: string; name: string; enrollmentNo: string; leftClass: boolean; score: string; absent: boolean; remark: string; showRemark: boolean };
type Setup = { classId: string; subjectId: string; topics: TopicChip[]; assessmentType: string; title: string; date: string; maxScore: string };
type SheetHeader = { _id: string; classId: string; subjectId: string; assessmentType: string; title: string; date: string; maxScore: number; version: number; createdBy: string; updatedBy: string; updatedAt: string | null };
type Draft = { setup: Setup; rows: Row[]; sheetId: string; baseVersion: number; step: Step; savedAt: number; maxTouched: boolean };
type Step = "setup" | "scores" | "review" | "done";

const blankSetup = (): Setup => ({ classId: "", subjectId: "", topics: [], assessmentType: "test", title: "", date: today(), maxScore: String(DEFAULT_MAX_SCORES.test) });

/**
 * Enter one assessment for a whole class on one screen: set it up, type (or paste) each
 * student's score, review the class figures, and save it all as one group.
 */
export default function ClassScoreSheet({
  schoolId,
  userId,
  userRole,
  classes,
  openSheetId,
  onClose,
  onSaved,
}: {
  schoolId: string;
  userId: string;
  userRole?: string;
  classes: Klass[];
  openSheetId?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [step, setStep] = useState<Step>("setup");
  const [setup, setSetup] = useState<Setup>(blankSetup);
  const [maxTouched, setMaxTouched] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [sheetId, setSheetId] = useState(newObjectId);
  const [baseVersion, setBaseVersion] = useState(0);
  const [defaults, setDefaults] = useState<MaxScores>(DEFAULT_MAX_SCORES);
  const [scale, setScale] = useState<GradeBand[]>(WAEC_SCALE);
  const [schoolName, setSchoolName] = useState("");
  const [classSubjects, setClassSubjects] = useState<Subject[]>([]);
  const [recent, setRecent] = useState<SheetHeader[]>([]);
  const [subjectTeacher, setSubjectTeacher] = useState<{ set: boolean; isYou: boolean } | null>(null);
  const [duplicate, setDuplicate] = useState<SheetHeader | null>(null);
  const [conflict, setConflict] = useState<{ message: string } | null>(null);
  const [saveError, setSaveError] = useState("");
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<"" | "loading" | "checking" | "saving" | "opening">(openSheetId ? "opening" : "");
  const [loadError, setLoadError] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saved, setSaved] = useState<{ scored: number; absent: number; blank: number; removed: number } | null>(null);
  const saveIdRef = useRef<{ id: string; payload: string } | null>(null);
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  // True once "scored out of" was typed, or came from a draft or a saved sheet.
  // A late settings reply reads this, not the stale state it closed over.
  const keepMax = useRef(false);
  const key = draftKey(userId, schoolId);
  const editing = baseVersion > 0;
  const max = Number(setup.maxScore);
  const maxOk = Number.isFinite(max) && max > 0 && max <= 1000;
  const className = classes.find((c) => c._id === setup.classId);
  const subjectName = classSubjects.find((s) => s._id === setup.subjectId)?.name || "";

  // School settings: usual "scored out of" per type, and the grading scale
  useEffect(() => {
    fetch(`/api/teacher/assessments/settings?schoolId=${schoolId}`)
      .then((r) => r.json())
      .then((d) => {
        if (!d.success) return;
        const m = resolveMaxScores(d.maxScores);
        setDefaults(m);
        setScale(resolveGradeScale(d.gradeScale));
        setSetup((s) => (keepMax.current ? s : { ...s, maxScore: String(m[s.assessmentType] ?? 100) }));
      })
      .catch(() => {});
    fetch(`/api/score-sheets?schoolId=${schoolId}`)
      .then((r) => r.json())
      .then((d) => d.success && setSchoolName(d.schoolName || ""))
      .catch(() => {});
  }, [schoolId]);

  // An unsaved sheet from before on this device
  useEffect(() => {
    if (openSheetId) return;
    try {
      const raw = localStorage.getItem(key);
      if (raw) setDraft(JSON.parse(raw));
    } catch {
      localStorage.removeItem(key);
    }
  }, [key, openSheetId]);

  // Keep the work on this device until it is saved
  useEffect(() => {
    // Not while an earlier draft is waiting to be continued or discarded
    if (draft || step === "done" || (!rows.length && !setup.classId)) return;
    const t = setTimeout(() => {
      try {
        localStorage.setItem(key, JSON.stringify({ setup, rows, sheetId, baseVersion, step, savedAt: Date.now(), maxTouched } satisfies Draft));
      } catch {
        /* storage full or blocked: the sheet still works */
      }
    }, 400);
    return () => clearTimeout(t);
  }, [key, setup, rows, sheetId, baseVersion, step, maxTouched, draft]);

  // The class's subjects
  useEffect(() => {
    setClassSubjects([]);
    if (!setup.classId) return;
    let live = true;
    fetch(`/api/teacher/subjects?schoolId=${schoolId}&classId=${setup.classId}`)
      .then((r) => r.json())
      .then((d) => live && setClassSubjects(d.subjects || []))
      .catch(() => live && setLoadError("Couldn't load the class's subjects"));
    return () => {
      live = false;
    };
  }, [schoolId, setup.classId]);

  // Recent sheets and the subject's teacher, once class and subject are chosen
  useEffect(() => {
    setRecent([]);
    setSubjectTeacher(null);
    if (!setup.classId) return;
    let live = true;
    fetch(`/api/score-sheets?schoolId=${schoolId}&classId=${setup.classId}${setup.subjectId ? `&subjectId=${setup.subjectId}` : ""}`)
      .then((r) => r.json())
      .then((d) => {
        if (!live || !d.success) return;
        setRecent(d.recent || []);
        setSubjectTeacher(d.subjectTeacher || null);
        if (d.schoolName) setSchoolName(d.schoolName);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [schoolId, setup.classId, setup.subjectId]);

  const openSheet = useCallback(
    async (id: string) => {
      setBusy("opening");
      setLoadError("");
      setDuplicate(null);
      setConflict(null);
      setSaveError("");
      setServerErrors({});
      try {
        const res = await fetch(`/api/score-sheets/${id}?schoolId=${schoolId}`);
        const d = await res.json().catch(() => ({}));
        if (!res.ok || !d.success) throw new Error(d.message || "Couldn't open the sheet");
        const h: SheetHeader = d.sheet;
        setSheetId(h._id);
        setBaseVersion(h.version);
        setMaxTouched(true);
        keepMax.current = true;
        setSetup({ classId: h.classId, subjectId: h.subjectId, topics: d.topics || [], assessmentType: h.assessmentType, title: h.title, date: h.date, maxScore: String(h.maxScore) });
        setRows((d.rows || []).map((r: Omit<Row, "showRemark">) => ({ ...r, showRemark: !!r.remark })));
        if (d.schoolName) setSchoolName(d.schoolName);
        saveIdRef.current = null;
        setStep("scores");
      } catch (e) {
        setLoadError(e instanceof Error ? e.message : "Couldn't open the sheet");
      } finally {
        setBusy("");
      }
    },
    [schoolId]
  );

  useEffect(() => {
    if (openSheetId) openSheet(openSheetId);
  }, [openSheetId, openSheet]);

  const resumeDraft = () => {
    if (!draft) return;
    setSetup(draft.setup);
    setRows(draft.rows);
    setSheetId(draft.sheetId);
    setBaseVersion(draft.baseVersion);
    setMaxTouched(draft.maxTouched);
    keepMax.current = true;
    setStep(draft.step === "done" ? "setup" : draft.step);
    setDraft(null);
  };
  const discardDraft = () => {
    localStorage.removeItem(key);
    setDraft(null);
  };

  const set = <K extends keyof Setup>(k: K, v: Setup[K]) =>
    setSetup((s) => {
      const next = { ...s, [k]: v };
      if (k === "assessmentType" && !maxTouched) next.maxScore = String(defaults[v as string] ?? 100);
      if (k === "classId") {
        next.subjectId = "";
        next.topics = [];
      }
      if (k === "subjectId" && v !== s.subjectId) next.topics = [];
      return next;
    });

  const setupProblem = !setup.classId
    ? "Choose a class"
    : !setup.subjectId
      ? "Choose a subject"
      : !setup.date
        ? "Choose the date"
        : setup.date > today()
          ? "The date can't be in the future"
          : !maxOk
            ? "Enter what it's scored out of (1 to 1000)"
            : "";

  /** Set-up done: check for a matching sheet, then list the class's students. */
  const toScores = async () => {
    if (setupProblem) return toast.error(setupProblem);
    setBusy("checking");
    setLoadError("");
    setDuplicate(null);
    try {
      const q = new URLSearchParams({ schoolId, classId: setup.classId, subjectId: setup.subjectId, assessmentType: setup.assessmentType, title: setup.title, date: setup.date, exceptId: sheetId });
      const res = await fetch(`/api/score-sheets?${q}`);
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.success) throw new Error(d.message || "Couldn't load the class");
      if (d.schoolName) setSchoolName(d.schoolName);
      if (d.duplicate) {
        setDuplicate(d.duplicate);
        return;
      }
      // Keep what was already entered (going back to change the set-up doesn't lose scores)
      const had = new Map(rows.map((r) => [r.studentId, r]));
      const roster: Row[] = (d.students || []).map((s: { _id: string; name: string; enrollmentNo: string }) => {
        const r = had.get(s._id);
        return r ? { ...r, leftClass: false } : { studentId: s._id, name: s.name, enrollmentNo: s.enrollmentNo, leftClass: false, score: "", absent: false, remark: "", showRemark: false };
      });
      const leftOnes = rows.filter((r) => r.leftClass);
      setRows([...roster, ...leftOnes]);
      setStep("scores");
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Couldn't load the class");
    } finally {
      setBusy("");
    }
  };

  const editable = useMemo(() => rows.map((r, i) => ({ r, i })).filter((x) => !x.r.leftClass), [rows]);
  const summary = useMemo(() => summarizeSheet(editable.map((x) => x.r), maxOk ? max : 0), [editable, max, maxOk]);
  const cells = useMemo(() => rows.map((r) => parseScoreCell(r.score, maxOk ? max : 0, r.absent)), [rows, max, maxOk]);

  const setRow = (i: number, patch: Partial<Row>) => {
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
    const id = rows[i]?.studentId;
    if (id && serverErrors[id]) setServerErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => k !== id)));
  };

  const focusRow = (i: number) => {
    const el = inputs.current[i];
    if (el) {
      el.focus();
      el.select();
    }
  };
  const nextEditable = (from: number, dir: 1 | -1) => {
    for (let j = from + dir; j >= 0 && j < rows.length; j += dir) if (!rows[j].leftClass) return j;
    return -1;
  };

  const onScoreKey = (i: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === "ArrowDown") {
      e.preventDefault();
      const j = nextEditable(i, 1);
      if (j >= 0) focusRow(j);
      else if (e.key === "Enter") document.getElementById("sheet-review-btn")?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const j = nextEditable(i, -1);
      if (j >= 0) focusRow(j);
    }
  };

  /** A column pasted from Excel or Google Sheets fills this row and the ones below. */
  const onScorePaste = (i: number, e: React.ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData("text/plain");
    if (!isMultiCellPaste(text)) return;
    e.preventDefault();
    const values = parsePastedColumn(text);
    const targets: number[] = [];
    for (let j = i; j < rows.length && targets.length < values.length; j++) if (!rows[j].leftClass) targets.push(j);
    setRows((rs) => {
      const next = [...rs];
      targets.forEach((j, k) => {
        const v = values[k];
        const absent = /^(a|ab|abs|absent)$/i.test(v);
        next[j] = { ...next[j], score: absent ? "" : v, absent };
      });
      return next;
    });
    const extra = values.length - targets.length;
    toast.success(`Pasted ${targets.length} score${targets.length === 1 ? "" : "s"}${extra > 0 ? `; ${extra} more than the students below were left out` : ""}`);
  };

  const payload = () => ({
    schoolId,
    sheetId,
    baseVersion,
    classId: setup.classId,
    subjectId: setup.subjectId,
    topicIds: setup.topics.map((t) => t._id),
    assessmentType: setup.assessmentType,
    title: setup.title,
    date: setup.date,
    maxScore: max,
    rows: editable.map(({ r }) => ({ studentId: r.studentId, score: r.score, absent: r.absent, remark: r.remark })),
  });

  const save = async () => {
    if (busy === "saving") return; // a second click while saving does nothing
    if (summary.invalid) return toast.error("Fix the scores marked in red first");
    const body = payload();
    const text = JSON.stringify(body);
    // The same sheet sent again (e.g. "Try again" after a lost connection) reuses its save id, so it can't be saved twice
    if (!saveIdRef.current || saveIdRef.current.payload !== text) saveIdRef.current = { id: newSaveId(), payload: text };
    setBusy("saving");
    setSaveError("");
    setConflict(null);
    setDuplicate(null);
    try {
      const res = await fetch("/api/score-sheets", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, saveId: saveIdRef.current.id }) });
      const d = await res.json().catch(() => ({}));
      if (res.ok && d.success) {
        setBaseVersion(d.sheet.version);
        setSaved(d.counts);
        saveIdRef.current = null;
        localStorage.removeItem(key);
        setStep("done");
        toast.success(editing ? "Score sheet updated" : "Score sheet saved");
        onSaved();
        return;
      }
      if (d.rowErrors?.length) {
        setServerErrors(Object.fromEntries(d.rowErrors.map((x: { studentId: string; message: string }) => [x.studentId, x.message])));
        setStep("scores");
        toast.error(d.message || "Some rows need fixing. Nothing was saved.");
        return;
      }
      if (d.duplicate) {
        setDuplicate(d.duplicate);
        setStep("setup");
        return;
      }
      if (d.conflict) {
        setConflict({ message: d.message });
        return;
      }
      setSaveError(d.message || "The sheet couldn't be saved. Nothing was saved; please try again.");
    } catch {
      setSaveError("The connection dropped before the sheet was saved. Your scores are still here; try again.");
    } finally {
      setBusy("");
    }
  };

  const startAnother = () => {
    setStep("setup");
    setRows([]);
    setSheetId(newObjectId());
    setBaseVersion(0);
    setSaved(null);
    setSetup((s) => ({ ...s, title: "", topics: [] }));
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && busy !== "saving" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const label = "mb-1.5 block text-sm font-medium text-slate-700";
  const details = [className?.name, subjectName, typeLabel(setup.assessmentType), setup.title, formatDay(setup.date), maxOk ? `out of ${max}` : ""].filter(Boolean).join(" · ");
  const pctTone = (p: number) => (p >= 75 ? "text-emerald-700" : p >= 50 ? "text-amber-700" : "text-rose-700");

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
      <div className="kc-anim-fade absolute inset-0 bg-kc-ink/50 backdrop-blur-[2px]" onClick={() => busy !== "saving" && onClose()} />
      <div className="kc-anim-drop relative flex h-[96vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:h-auto sm:max-h-[94vh] sm:rounded-2xl">
        {/* Header */}
        <div className="border-b border-slate-100 bg-gradient-to-br from-kc-sky/70 via-white to-kc-cream/60 px-4 py-3 sm:px-5 sm:py-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <span className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-kc-navy text-white shadow-md shadow-kc-navy/20 sm:flex">
                <Table2 className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h2 id="sheet-title" className="font-display text-lg font-semibold text-kc-ink sm:text-xl">
                  {editing ? "Edit class score sheet" : "Class score sheet"}
                </h2>
                <p className="flex items-center gap-1 truncate text-xs text-slate-500 sm:text-sm">
                  <School className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{schoolName || "Your school"}</span>
                </p>
              </div>
            </div>
            <button type="button" onClick={onClose} disabled={busy === "saving"} className={btn.icon} aria-label="Close (your unsaved sheet stays on this device)">
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          <ol className="mt-3 flex gap-1 text-xs font-semibold" aria-label="Steps">
            {[
              ["setup", "1. Set up"],
              ["scores", "2. Scores"],
              ["review", "3. Review and save"],
            ].map(([k, l]) => {
              const on = step === k || (step === "done" && k === "review");
              return (
                <li key={k} aria-current={on ? "step" : undefined} className={`flex-1 rounded-full px-2 py-1 text-center ${on ? "bg-kc-navy text-white" : "bg-white/80 text-slate-500 ring-1 ring-slate-200"}`}>
                  {l}
                </li>
              );
            })}
          </ol>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5">
          {busy === "opening" ? (
            <p className="flex items-center gap-2 py-12 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Opening the sheet…
            </p>
          ) : (
            <>
              {loadError && (
                <p className="mb-3 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> {loadError}
                </p>
              )}

              {draft && step === "setup" && (
                <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-3 py-3 text-sm text-amber-900" role="status">
                  <p className="font-semibold">You have an unsaved score sheet on this device</p>
                  <p className="mt-0.5 text-xs">
                    {[classes.find((c) => c._id === draft.setup.classId)?.name, typeLabel(draft.setup.assessmentType), draft.setup.title, formatDay(draft.setup.date)].filter(Boolean).join(" · ")} — last changed{" "}
                    {new Date(draft.savedAt).toLocaleString(undefined, { hour: "numeric", minute: "2-digit", day: "numeric", month: "short" })}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button type="button" onClick={resumeDraft} className={btn.primary}>
                      Continue it
                    </button>
                    <button type="button" onClick={discardDraft} className={btn.secondary}>
                      Discard it
                    </button>
                  </div>
                </div>
              )}

              {/* Step 1: set-up */}
              {step === "setup" && (
                <div className="space-y-4">
                  {duplicate && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-3 text-sm text-amber-900" role="alert">
                      <p className="font-semibold">This sheet already exists</p>
                      <p className="mt-0.5 text-xs">
                        A {typeLabel(duplicate.assessmentType).toLowerCase()} {duplicate.title ? `called “${duplicate.title}” ` : ""}on {formatDay(duplicate.date)} was saved
                        {duplicate.updatedBy ? ` by ${duplicate.updatedBy}` : ""}. Open it to edit those scores, or change the title or date to start a different one.
                      </p>
                      <button type="button" onClick={() => openSheet(duplicate._id)} className={`${btn.primary} mt-2`}>
                        <FolderOpen className="h-4 w-4" aria-hidden="true" /> Open it
                      </button>
                    </div>
                  )}

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="sheet-class" className={label}>
                        Class
                      </label>
                      <select id="sheet-class" value={setup.classId} onChange={(e) => set("classId", e.target.value)} disabled={editing} className={inputClass}>
                        <option value="">Choose a class</option>
                        {classes.map((c) => (
                          <option key={c._id} value={c._id}>
                            {c.name}
                            {c.section ? ` ${c.section}` : ""}
                          </option>
                        ))}
                      </select>
                      {editing && <p className="mt-1 text-xs text-slate-500">A saved sheet keeps its class.</p>}
                    </div>
                    <div>
                      <label htmlFor="sheet-subject" className={label}>
                        Subject
                      </label>
                      <select id="sheet-subject" value={setup.subjectId} onChange={(e) => set("subjectId", e.target.value)} disabled={!setup.classId} className={inputClass}>
                        <option value="">{setup.classId ? "Choose a subject" : "Choose a class first"}</option>
                        {classSubjects.map((s) => (
                          <option key={s._id} value={s._id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                      {setup.classId && !classSubjects.length && <p className="mt-1 text-xs text-slate-500">This class has no subjects yet. Ask your school leader to add them.</p>}
                    </div>
                  </div>

                  {subjectTeacher && !subjectTeacher.isYou && userRole === "teacher" && (
                    <p className="flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900" role="note">
                      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      {subjectTeacher.set
                        ? "You aren't set as this subject's teacher. You can still record; ask your school leader to update the subject's teacher if this should be you."
                        : "This subject has no teacher set yet. You can still record; ask your school leader to set you as its teacher."}
                    </p>
                  )}

                  <TopicPicker id="sheet-topics" schoolId={schoolId} subjectId={setup.subjectId} classId={setup.classId} value={setup.topics} onChange={(t) => set("topics", t)} />

                  <div>
                    <p id="sheet-type-label" className={label}>
                      Type of assessment
                    </p>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup" aria-labelledby="sheet-type-label">
                      {TYPE_ORDER.map((t) => {
                        const Icon = TYPE_ICONS[t];
                        const on = setup.assessmentType === t;
                        return (
                          <button
                            key={t}
                            type="button"
                            role="radio"
                            aria-checked={on}
                            onClick={() => set("assessmentType", t)}
                            className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-left text-sm transition ${
                              on ? "border-kc-navy bg-kc-sky/70 font-semibold text-kc-navy ring-2 ring-kc-navy/15" : "border-slate-200 bg-white text-slate-700 hover:border-kc-navy/30 hover:bg-slate-50"
                            }`}
                          >
                            <Icon className={`h-4 w-4 shrink-0 ${on ? "text-kc-navy" : "text-slate-400"}`} aria-hidden="true" />
                            <span className="min-w-0 flex-1 leading-tight">
                              <span className="block truncate">{typeLabel(t)}</span>
                              <span className={`block text-[11px] font-normal tabular-nums ${on ? "text-kc-navy/70" : "text-slate-400"}`}>out of {defaults[t]}</span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-[1fr_10rem_8rem]">
                    <div>
                      <label htmlFor="sheet-title-input" className={label}>
                        Title <span className="font-normal text-slate-400">(optional)</span>
                      </label>
                      <input id="sheet-title-input" value={setup.title} maxLength={SHEET_TITLE_MAX} onChange={(e) => set("title", e.target.value)} placeholder="e.g. Week 3 test" className={inputClass} />
                    </div>
                    <div>
                      <label htmlFor="sheet-date" className={label}>
                        Date
                      </label>
                      <input id="sheet-date" type="date" value={setup.date} max={today()} onChange={(e) => set("date", e.target.value)} className={inputClass} />
                    </div>
                    <div>
                      <label htmlFor="sheet-max" className={label}>
                        Scored out of
                      </label>
                      <input
                        id="sheet-max"
                        type="number"
                        inputMode="decimal"
                        min={1}
                        max={1000}
                        value={setup.maxScore}
                        onChange={(e) => {
                          setMaxTouched(true);
                          keepMax.current = true;
                          set("maxScore", e.target.value);
                        }}
                        aria-invalid={!maxOk}
                        className={`${inputClass} text-center font-semibold`}
                      />
                    </div>
                  </div>
                  <p className="-mt-2 text-xs text-slate-500">
                    School default for {typeLabel(setup.assessmentType)}: out of {defaults[setup.assessmentType] ?? 100}.
                    {Number(setup.maxScore) !== (defaults[setup.assessmentType] ?? 100) && (
                      <>
                        {" "}
                        <button
                          type="button"
                          className="font-semibold text-kc-navy hover:underline"
                          onClick={() => {
                            setMaxTouched(false);
                            keepMax.current = false;
                            set("maxScore", String(defaults[setup.assessmentType] ?? 100));
                          }}
                        >
                          Use {defaults[setup.assessmentType] ?? 100}
                        </button>
                      </>
                    )}
                  </p>

                  {!!recent.length && !editing && (
                    <div>
                      <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">Recent sheets for this class{subjectName ? ` in ${subjectName}` : ""}</p>
                      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                        {recent.slice(0, 5).map((r) => (
                          <li key={r._id} className="flex items-center gap-3 px-3 py-2 text-sm">
                            <span className="min-w-0 flex-1 truncate">
                              <span className="font-medium text-kc-ink">{r.title || typeLabel(r.assessmentType)}</span>
                              <span className="text-slate-500"> · {formatDay(r.date)}</span>
                            </span>
                            <button type="button" onClick={() => openSheet(r._id)} className={btn.ghost}>
                              <FolderOpen className="h-4 w-4" aria-hidden="true" /> Open
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {/* Step 2: scores */}
              {(step === "scores" || step === "review") && (
                <div className="mb-3 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">
                  <p className="truncate font-medium text-kc-ink">{details}</p>
                  {!!setup.topics.length && <p className="mt-0.5 truncate">Topics: {setup.topics.map((t) => t.name).join(", ")}</p>}
                </div>
              )}

              {step === "scores" && (
                <>
                  {!editable.length ? (
                    <div className="py-10 text-center">
                      <UserX className="mx-auto h-8 w-8 text-slate-300" aria-hidden="true" />
                      <p className="mt-2 text-sm font-semibold text-kc-ink">No active students in this class</p>
                      <p className="mt-1 text-sm text-slate-500">Add students to the class first, then come back to the sheet.</p>
                    </div>
                  ) : (
                    <>
                      <div className="sticky top-0 z-10 -mx-4 mb-2 bg-white/95 px-4 pb-2 pt-1 backdrop-blur sm:-mx-5 sm:px-5">
                        <div className="flex items-center justify-between gap-3 text-sm">
                          <p className="font-semibold text-kc-ink" aria-live="polite">
                            {summary.entered} of {summary.students} entered
                          </p>
                          {summary.invalid > 0 && (
                            <p className="text-xs font-semibold text-red-700" role="status">
                              {summary.invalid} to fix
                            </p>
                          )}
                        </div>
                        <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
                          <span className="block h-full rounded-full bg-kc-navy transition-[width]" style={{ width: `${summary.students ? (summary.entered / summary.students) * 100 : 0}%` }} />
                        </span>
                        <p className="mt-1 text-[11px] text-slate-500">Enter or ↓ moves to the next student. Paste a column from Excel or Google Sheets into the first box to fill the rest. Leave blank if not recorded.</p>
                      </div>

                      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                        {rows.map((r, i) => {
                          const c = cells[i];
                          const err = serverErrors[r.studentId] || (c.status === "invalid" ? c.message : "");
                          const pct = c.status === "scored" ? sheetPercent(c.score!, max) : null;
                          const scoreId = `sheet-score-${r.studentId}`;
                          return (
                            <li key={r.studentId} className={`px-3 py-2.5 ${err ? "bg-red-50/60" : r.leftClass ? "bg-slate-50" : ""}`}>
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                                <label htmlFor={scoreId} className="min-w-0 flex-[1_1_9rem]">
                                  <span className="block truncate text-sm font-semibold text-kc-ink">
                                    <span className="mr-1.5 tabular-nums text-slate-400">{i + 1}.</span>
                                    {r.name}
                                  </span>
                                  {(r.enrollmentNo || r.leftClass) && (
                                    <span className="block truncate text-[11px] text-slate-500">
                                      {r.enrollmentNo}
                                      {r.leftClass ? `${r.enrollmentNo ? " · " : ""}Has left the class (kept as saved)` : ""}
                                    </span>
                                  )}
                                </label>
                                <div className="flex items-center gap-2">
                                  <input
                                    id={scoreId}
                                    ref={(el) => {
                                      inputs.current[i] = el;
                                    }}
                                    type="text"
                                    inputMode="decimal"
                                    enterKeyHint="next"
                                    autoComplete="off"
                                    value={r.absent ? "" : r.score}
                                    placeholder={r.absent ? "Absent" : "—"}
                                    disabled={r.absent || r.leftClass}
                                    onChange={(e) => setRow(i, { score: e.target.value })}
                                    onKeyDown={(e) => onScoreKey(i, e)}
                                    onPaste={(e) => onScorePaste(i, e)}
                                    aria-invalid={!!err}
                                    aria-describedby={err ? `${scoreId}-err` : undefined}
                                    className={`w-20 rounded-xl border px-2 py-2 text-center text-base font-semibold tabular-nums text-kc-ink focus:outline-none focus:ring-2 disabled:bg-slate-100 disabled:text-slate-400 ${
                                      err ? "border-red-300 focus:ring-red-200" : "border-slate-200 focus:border-kc-navy focus:ring-kc-navy/15"
                                    }`}
                                  />
                                  <span className="w-[4.5rem] text-xs tabular-nums" aria-live="off">
                                    {pct !== null ? (
                                      <span className={`font-semibold ${pctTone(pct)}`}>
                                        {Math.round(pct)}% · {gradeBandFor(pct, scale).grade}
                                      </span>
                                    ) : r.absent ? (
                                      <span className="text-slate-500">Absent</span>
                                    ) : (
                                      <span className="text-slate-300">—</span>
                                    )}
                                  </span>
                                  <button
                                    type="button"
                                    aria-pressed={r.absent}
                                    disabled={r.leftClass}
                                    onClick={() => setRow(i, { absent: !r.absent, score: "" })}
                                    className={`rounded-lg border px-2 py-1.5 text-xs font-semibold transition ${
                                      r.absent ? "border-slate-700 bg-slate-700 text-white" : "border-slate-200 bg-white text-slate-600 hover:border-slate-400"
                                    }`}
                                    aria-label={`${r.name} absent`}
                                  >
                                    Absent
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setRow(i, { showRemark: !r.showRemark })}
                                    disabled={r.leftClass}
                                    className={`${btn.icon} ${r.remark ? "!text-kc-navy" : ""}`}
                                    aria-expanded={r.showRemark}
                                    aria-label={`${r.remark ? "Edit" : "Add"} remark for ${r.name}`}
                                    title="Remark"
                                  >
                                    <MessageSquarePlus className="h-4 w-4" aria-hidden="true" />
                                  </button>
                                </div>
                              </div>
                              {err && (
                                <p id={`${scoreId}-err`} className="mt-1 text-xs font-medium text-red-700">
                                  {err}
                                </p>
                              )}
                              {r.showRemark && (
                                <div className="mt-2">
                                  <label htmlFor={`${scoreId}-remark`} className="sr-only">
                                    Remark for {r.name}
                                  </label>
                                  <input
                                    id={`${scoreId}-remark`}
                                    value={r.remark}
                                    maxLength={SHEET_REMARK_MAX}
                                    onChange={(e) => setRow(i, { remark: e.target.value })}
                                    placeholder="Optional remark"
                                    className={`${inputClass} text-sm`}
                                  />
                                </div>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </>
                  )}
                </>
              )}

              {/* Step 3: review */}
              {step === "review" && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {[
                      { label: "Class average", value: summary.average !== null ? `${summary.average}%` : "—" },
                      { label: "Highest", value: summary.highest !== null ? `${summary.highest}%` : "—" },
                      { label: "Lowest", value: summary.lowest !== null ? `${summary.lowest}%` : "—" },
                      { label: "Scored", value: String(summary.scored) },
                      { label: "Absent", value: String(summary.absent) },
                      { label: "Blank (not recorded)", value: String(summary.blank) },
                    ].map((t) => (
                      <div key={t.label} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5">
                        <p className="text-xs text-slate-500">{t.label}</p>
                        <p className="font-display text-xl font-semibold tabular-nums text-kc-ink">{t.value}</p>
                      </div>
                    ))}
                  </div>
                  <p className="text-xs text-slate-500">Blank and absent students are not saved as scores and don&apos;t count in the average, highest or lowest. A score of 0 is saved as 0.</p>
                  {editing && <p className="text-xs text-slate-500">Saving replaces this sheet&apos;s scores. A student changed to blank or absent has their earlier score removed.</p>}
                  {summary.invalid > 0 && (
                    <p className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> {summary.invalid} score{summary.invalid === 1 ? "" : "s"} need fixing before you can save.{" "}
                      <button type="button" className="font-semibold underline" onClick={() => setStep("scores")}>
                        Fix them
                      </button>
                    </p>
                  )}
                  {!summary.scored && !summary.absent && <p className="text-sm text-amber-800">Nothing has been entered yet.</p>}
                </div>
              )}

              {/* Done */}
              {step === "done" && saved && (
                <div className="py-8 text-center" role="status">
                  <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" aria-hidden="true" />
                  <p className="mt-2 font-display text-lg font-semibold text-kc-ink">Score sheet saved</p>
                  <p className="mt-1 text-sm text-slate-600">
                    {saved.scored} score{saved.scored === 1 ? "" : "s"}, {saved.absent} absent, {saved.blank} blank{saved.removed ? `, ${saved.removed} earlier score(s) cleared` : ""}.
                  </p>
                  <p className="mt-1 text-xs text-slate-500">{details}</p>
                </div>
              )}

              {conflict && (
                <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-3 text-sm text-amber-900" role="alert">
                  <p className="font-semibold">This sheet has changed</p>
                  <p className="mt-0.5 text-xs">{conflict.message} Nothing of yours was saved.</p>
                  <button type="button" onClick={() => openSheet(sheetId)} className={`${btn.primary} mt-2`}>
                    <RotateCcw className="h-4 w-4" aria-hidden="true" /> Reload the sheet
                  </button>
                </div>
              )}
              {saveError && (
                <p className="mt-3 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> {saveError}
                </p>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-slate-100 bg-slate-50 px-4 py-3 sm:px-5">
          {step === "setup" ? (
            <>
              <button type="button" onClick={onClose} className={btn.secondary}>
                Cancel
              </button>
              <button type="button" onClick={toScores} disabled={!!busy || !!setupProblem} className={btn.primary} title={setupProblem || undefined}>
                {busy === "checking" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Continue to scores
              </button>
            </>
          ) : step === "scores" ? (
            <>
              <button type="button" onClick={() => setStep("setup")} className={btn.secondary}>
                <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Set-up
              </button>
              <button id="sheet-review-btn" type="button" onClick={() => setStep("review")} disabled={!editable.length} className={btn.primary}>
                Review ({summary.entered}/{summary.students})
              </button>
            </>
          ) : step === "review" ? (
            <>
              <button type="button" onClick={() => setStep("scores")} disabled={busy === "saving"} className={btn.secondary}>
                <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Scores
              </button>
              <button type="button" onClick={save} disabled={busy === "saving" || summary.invalid > 0 || (!summary.scored && !summary.absent && !editing)} className={btn.primary}>
                {busy === "saving" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                {saveError ? "Try again" : editing ? "Save changes" : "Save sheet"}
              </button>
            </>
          ) : (
            <>
              <button type="button" onClick={startAnother} className={btn.secondary}>
                New sheet
              </button>
              <button type="button" onClick={onClose} className={btn.primary}>
                Done
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
