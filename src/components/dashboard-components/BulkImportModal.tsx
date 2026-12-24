"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Loader2, Upload, X } from "lucide-react";
import { btn, inputClass } from "@/components/dashboard-ui";
import {
  ASSESSMENT_TYPES,
  COLUMNS,
  KIND_LABELS,
  MAX_ROWS,
  SCORE_SHEET_ID_COLUMNS,
  TOPIC_ROW_LABEL,
  isTopicRowLabel,
  cellText,
  normHeader,
  parseCsv,
  rowsToRecords,
  toCsv,
  type BulkKind,
  type BulkResult,
  type Column,
} from "@/utils/bulkImport";
import { cachedFetch } from "@/utils/clientCache";

type Named = { _id: string; name: string };
type StudentLite = { _id: string; firstName: string; lastName: string; enrollmentNo?: string };

const TITLES: Record<BulkKind, string> = {
  students: "Upload students",
  classes: "Upload classes",
  subjects: "Upload subjects",
  assessments: "Upload scores",
};

const today = () => new Date().toISOString().slice(0, 10);

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** An exceljs cell value as plain data (text, number or date). */
function plainCell(v: unknown): unknown {
  if (v === null || v === undefined) return "";
  if (v instanceof Date || typeof v === "number" || typeof v === "string" || typeof v === "boolean") return v;
  const o = v as Record<string, unknown>;
  if (Array.isArray(o.richText)) return (o.richText as { text: string }[]).map((t) => t.text).join("");
  if ("result" in o) return plainCell(o.result);
  if ("text" in o) return plainCell(o.text);
  if ("hyperlink" in o) return String(o.hyperlink).replace(/^mailto:/, "");
  return "";
}

/** The first worksheet that isn't the instructions, as rows of plain cells. */
async function readSheet(file: File): Promise<unknown[][]> {
  if (/\.csv$/i.test(file.name)) return parseCsv(await file.text());
  if (!/\.xlsx$/i.test(file.name)) throw new Error("Upload the template as .xlsx (Excel) or .csv. Older .xls files need to be saved as .xlsx first.");
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const ws = wb.worksheets.find((w) => w.state === "visible" && !/how to|instructions|lists/i.test(w.name)) || wb.worksheets[0];
  if (!ws) throw new Error("The file has no sheets");
  const rows: unknown[][] = [];
  ws.eachRow({ includeEmpty: true }, (row, n) => {
    const values = (row.values as unknown[]).slice(1).map(plainCell);
    rows[n - 1] = values;
  });
  return Array.from(rows, (r) => r || []);
}

interface TemplateSpec {
  filename: string;
  sheetName: string;
  headers: string[];
  rows: (string | number)[][];
  help: string[][];
  widths: number[];
  /** Column index → dropdown choices */
  lists: Record<number, string[]>;
  /** Columns that take a number from 0 to max, from `firstRow` (sheet row number) down */
  scoreColumns?: { from: number; to: number; max: number; firstRow?: number };
  /** Sheet row shown as a light "fill in if you like" row (the score sheet's Topic row) */
  noteRow?: number;
}

async function downloadXlsx(spec: TemplateSpec) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "KiddiesCheck";
  const ws = wb.addWorksheet(spec.sheetName, { views: [{ state: "frozen", ySplit: 1 }] });
  ws.addRow(spec.headers);
  spec.rows.forEach((r) => ws.addRow(r));
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A8A" } };
  ws.getRow(1).height = 22;
  spec.widths.forEach((w, i) => (ws.getColumn(i + 1).width = w));

  // Dropdowns, from a hidden sheet so long lists (all your classes) work
  const listSheet = wb.addWorksheet("Lists", { state: "hidden" });
  let listCol = 1;
  const lastRow = Math.max(500, spec.rows.length + 200);
  for (const [colIdx, choices] of Object.entries(spec.lists)) {
    if (!choices.length) continue;
    choices.forEach((c, i) => (listSheet.getCell(i + 1, listCol).value = c));
    const letter = listSheet.getColumn(listCol).letter;
    const col = ws.getColumn(Number(colIdx) + 1).letter;
    for (let r = 2; r <= lastRow; r++) {
      ws.getCell(`${col}${r}`).dataValidation = {
        type: "list",
        allowBlank: true,
        formulae: [`Lists!$${letter}$1:$${letter}$${choices.length}`],
        showErrorMessage: true,
        errorTitle: "Pick from the list",
        error: "Choose one of the options in the list.",
      };
    }
    listCol++;
  }
  if (spec.noteRow) {
    const r = ws.getRow(spec.noteRow);
    r.font = { italic: true, color: { argb: "FF475569" } };
    r.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F5F9" } };
  }
  if (spec.scoreColumns) {
    const { from, to, max, firstRow = 2 } = spec.scoreColumns;
    for (let c = from; c <= to; c++) {
      for (let r = firstRow; r <= spec.rows.length + 1; r++) {
        ws.getCell(r, c + 1).dataValidation = {
          type: "decimal",
          operator: "between",
          allowBlank: true,
          formulae: [0, max],
          showErrorMessage: true,
          errorTitle: "Score out of range",
          error: `Enter a number from 0 to ${max}.`,
        };
      }
    }
  }

  const help = wb.addWorksheet("How to fill this in");
  spec.help.forEach((r) => help.addRow(r));
  help.getRow(1).font = { bold: true };
  help.columns = [{ width: 24 }, { width: 12 }, { width: 70 }, { width: 22 }];
  // Keep the data sheet first and active
  wb.views = [{ x: 0, y: 0, width: 12000, height: 8000, firstSheet: 0, activeTab: 0, visibility: "visible" }];

  const buf = await wb.xlsx.writeBuffer();
  saveBlob(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `${spec.filename}.xlsx`);
}

function downloadCsv(spec: TemplateSpec) {
  saveBlob(new Blob([toCsv([spec.headers, ...spec.rows])], { type: "text/csv;charset=utf-8" }), `${spec.filename}.csv`);
}

export default function BulkImportModal({
  kind,
  schoolId,
  onClose: closeModal,
  onDone,
}: {
  kind: BulkKind;
  schoolId: string;
  onClose: () => void;
  /** Called when the window closes after rows were added, so the page can reload its list. */
  onDone: () => void;
}) {
  // Reload the page's list only once the window closes: pages show a full-page spinner while
  // loading, which would otherwise unmount this window before the summary is seen
  const added = useRef(false);
  const onClose = useCallback(() => {
    closeModal();
    if (added.current) onDone();
  }, [closeModal, onDone]);
  const labels = KIND_LABELS[kind];
  const [classes, setClasses] = useState<Named[]>([]);
  const [loadingLists, setLoadingLists] = useState(true);
  // Score sheet settings
  const [classId, setClassId] = useState("");
  const [assessmentType, setAssessmentType] = useState<string>("Test");
  const [date, setDate] = useState(today());
  const [maxScore, setMaxScore] = useState("100");
  // The school's usual total for each assessment type fills "Scored out of" until it's edited
  const [schoolMax, setSchoolMax] = useState<Record<string, number> | null>(null);
  const [maxTouched, setMaxTouched] = useState(false);
  const [classStudents, setClassStudents] = useState<StudentLite[]>([]);
  const [classSubjects, setClassSubjects] = useState<Named[]>([]);

  const [busy, setBusy] = useState<"" | "template" | "reading" | "checking" | "importing">("");
  const [error, setError] = useState("");
  const [fileName, setFileName] = useState("");
  const [payload, setPayload] = useState<Record<string, unknown> | null>(null);
  const [preview, setPreview] = useState<BulkResult | null>(null);
  const [done, setDone] = useState<BulkResult | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [busy, onClose]);

  useEffect(() => {
    if (kind === "classes") {
      setLoadingLists(false);
      return;
    }
    cachedFetch(`/api/teacher/classes?schoolId=${schoolId}`)
      .then((r) => r.json())
      .then((d) => setClasses((d.classes || []).map((c) => ({ _id: c._id, name: c.name }))))
      .catch(() => setClasses([]))
      .finally(() => setLoadingLists(false));
  }, [kind, schoolId]);

  useEffect(() => {
    if (kind !== "assessments") return;
    fetch(`/api/teacher/assessments/settings?schoolId=${schoolId}`)
      .then((r) => r.json())
      .then((d) => d.success && setSchoolMax(d.maxScores))
      .catch(() => {});
  }, [kind, schoolId]);

  useEffect(() => {
    if (!schoolMax || maxTouched) return;
    const v = schoolMax[assessmentType.toLowerCase()];
    if (v) setMaxScore(String(v));
  }, [schoolMax, assessmentType, maxTouched]);

  // The chosen class's students and subjects fill the score sheet
  useEffect(() => {
    if (kind !== "assessments" || !classId) return;
    setClassStudents([]);
    setClassSubjects([]);
    Promise.all([
      fetch(`/api/teacher/students?schoolId=${schoolId}&classId=${classId}`).then((r) => r.json()),
      fetch(`/api/teacher/subjects?schoolId=${schoolId}&classId=${classId}`).then((r) => r.json()),
    ])
      .then(([s, sub]) => {
        setClassStudents(s.data || []);
        setClassSubjects((sub.subjects || []).map((x) => ({ _id: x._id, name: x.name })));
      })
      .catch(() => setError("Couldn't load the class's students and subjects"));
  }, [kind, schoolId, classId]);

  const className = classes.find((c) => c._id === classId)?.name || "";
  const scoreSettingsReady = kind !== "assessments" || (classId && date && Number(maxScore) > 0);

  const template = useMemo<TemplateSpec | null>(() => {
    if (kind === "assessments") {
      if (!classId) return null;
      const subjects = classSubjects.map((s) => s.name);
      const max = Number(maxScore) || 100;
      return {
        filename: `scores-${className.replace(/\s+/g, "-").toLowerCase() || "class"}-${date}`,
        sheetName: "Scores",
        headers: [...SCORE_SHEET_ID_COLUMNS, ...subjects],
        // Row 2 (optional): the topics each subject column covers
        rows: [
          [TOPIC_ROW_LABEL, "Optional: topics, e.g. Fractions; Decimals", ...subjects.map(() => "")],
          ...classStudents.map((s) => [s.enrollmentNo || "", `${s.firstName} ${s.lastName}`.trim(), ...subjects.map(() => "")]),
        ],
        noteRow: 2,
        widths: [18, 26, ...subjects.map((s) => Math.min(24, Math.max(10, s.length + 2)))],
        lists: {},
        scoreColumns: subjects.length ? { from: 2, to: 1 + subjects.length, max, firstRow: 3 } : undefined,
        help: [
          ["What", "", "How to fill it in", ""],
          ["Class", "", className, ""],
          ["Assessment", "", `${assessmentType} on ${date}, scored out of ${max}`, ""],
          ["Scores", "", `Type each student's score under the subject (0 to ${max}). Leave a cell empty to skip it.`, ""],
          ["Topics (optional)", "", "On the Topic row (row 2), type the topics each subject covered, separated by ; (e.g. Fractions; Decimals). New topics are added to the subject's list. You can leave the row empty or delete it.", ""],
          ["Students and subjects", "", "Keep the Enrolment number column as it is. You can delete subject columns you're not recording.", ""],
        ],
      };
    }
    const cols: Column[] = COLUMNS[kind];
    const lists: Record<number, string[]> = {};
    cols.forEach((c, i) => {
      if (c.options) lists[i] = [...c.options];
      if (kind === "students" && c.key === "className") lists[i] = classes.map((x) => x.name);
    });
    return {
      filename: `${kind}-template`,
      sheetName: kind[0].toUpperCase() + kind.slice(1),
      headers: cols.map((c) => (c.required ? `${c.header} *` : c.header)),
      rows: [],
      widths: cols.map((c) => c.width || 16),
      lists,
      help: [
        ["Column", "Required", "What to enter", "Example"],
        ...cols.map((c) => [c.header, c.required ? "Yes" : "", c.options ? `${c.help} Choices: ${c.options.join(", ")}.` : c.help, c.example || ""]),
        [],
        ["Tips", "", `One ${labels.noun} per row, starting on row 2. Columns marked * are required. Up to ${MAX_ROWS} rows per upload.`, ""],
        ...(kind === "students" ? [["", "", `Your classes: ${classes.map((c) => c.name).join(", ") || "none yet. Add classes first."}`, ""]] : []),
      ],
    };
  }, [kind, classId, classSubjects, classStudents, className, date, maxScore, assessmentType, classes, labels.noun]);

  const getTemplate = async (format: "xlsx" | "csv") => {
    if (!template) return;
    setError("");
    setBusy("template");
    try {
      if (format === "xlsx") await downloadXlsx(template);
      else downloadCsv(template);
    } catch {
      setError("Couldn't build the template. Please try again.");
    } finally {
      setBusy("");
    }
  };

  const send = async (body: Record<string, unknown>, dryRun: boolean): Promise<BulkResult> => {
    const res = await fetch("/api/teacher/bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, kind, schoolId, dryRun }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) throw new Error(data.message || "The upload couldn't be checked");
    return data;
  };

  const onFile = async (file: File) => {
    setError("");
    setPreview(null);
    setPayload(null);
    setFileName(file.name);
    setBusy("reading");
    try {
      const sheet = await readSheet(file);
      let body: Record<string, unknown>;
      if (kind === "assessments") {
        const [header = [], ...rest] = sheet;
        const h = header.map((x) => normHeader(x));
        const enrolIdx = h.findIndex((x) => /^(enrol+ment|admission) (number|no)$/.test(x));
        const nameIdx = h.findIndex((x) => x === "student name" || x === "name");
        if (enrolIdx < 0 && nameIdx < 0) throw new Error('The first row needs an "Enrolment number" or "Student name" column. Download the template for this class and fill that in.');
        const subjectIdx = header.map((_, i) => i).filter((i) => i !== enrolIdx && i !== nameIdx && cellText(header[i]) !== "");
        // Optional Topic row straight under the header (older files don't have it)
        const first = rest[0] || [];
        const hasTopicRow = isTopicRowLabel(enrolIdx >= 0 ? first[enrolIdx] : "") || isTopicRowLabel(nameIdx >= 0 ? first[nameIdx] : "");
        const topics = hasTopicRow ? subjectIdx.map((j) => cellText(first[j])) : undefined;
        const rows = rest
          .map((cells, i) => ({
            row: i + 2,
            enrollmentNo: enrolIdx >= 0 ? cellText(cells?.[enrolIdx]) : "",
            studentName: nameIdx >= 0 ? cellText(cells?.[nameIdx]) : "",
            scores: subjectIdx.map((j) => cellText(cells?.[j])),
          }))
          .filter((r) => !(hasTopicRow && r.row === 2) && (r.enrollmentNo || r.studentName));
        if (rows.length > MAX_ROWS) throw new Error(`The file has ${rows.length} rows. Upload at most ${MAX_ROWS} at a time.`);
        body = { sheet: { classId, assessmentType, date, maxScore: Number(maxScore), subjects: subjectIdx.map((j) => cellText(header[j])), ...(topics?.some(Boolean) ? { topics } : {}), rows } };
      } else {
        const { records, missing } = rowsToRecords(sheet, COLUMNS[kind]);
        if (missing.length) throw new Error(`The file is missing ${missing.join(", ")}. Download the template and copy your data into it.`);
        if (!records.length) throw new Error("The file has no rows to add. Put one " + labels.noun + " on each row, starting on row 2.");
        if (records.length > MAX_ROWS) throw new Error(`The file has ${records.length} rows. Upload at most ${MAX_ROWS} at a time.`);
        body = { records };
      }
      setBusy("checking");
      setPreview(await send(body, true));
      setPayload(body);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't read the file");
    } finally {
      setBusy("");
    }
  };

  const confirmImport = async () => {
    if (!payload) return;
    setBusy("importing");
    setError("");
    try {
      const result = await send(payload, false);
      setDone(result);
      if (result.created > 0) added.current = true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "The upload failed");
    } finally {
      setBusy("");
    }
  };

  const issues = preview ? [...preview.errors.map((x) => ({ ...x, kind: "error" as const })), ...preview.skipped.map((x) => ({ ...x, kind: "skip" as const }))].sort((a, b) => a.row - b.row) : [];
  const step = "flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-kc-navy text-sm font-semibold text-white";

  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="bulk-title">
      <div className="kc-anim-fade absolute inset-0 bg-kc-ink/50 backdrop-blur-[2px]" onClick={() => !busy && onClose()} />
      <div className="kc-anim-drop relative flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-kc-sky text-kc-navy">
              <FileSpreadsheet className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 id="bulk-title" className="font-display text-xl font-semibold text-kc-ink">
                {TITLES[kind]}
              </h2>
              <p className="truncate text-sm text-slate-500">Fill in a spreadsheet, then upload it here.</p>
            </div>
          </div>
          <button type="button" onClick={onClose} disabled={!!busy} className={btn.icon} aria-label="Close">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">
          {done ? (
            <div className="py-6 text-center">
              <CheckCircle2 className="mx-auto h-12 w-12 text-kc-leaf" aria-hidden="true" />
              <p className="mt-3 font-display text-xl font-semibold text-kc-ink">
                Added {done.created} {done.created === 1 ? labels.noun : labels.plural}
              </p>
              {(done.skipped.length > 0 || done.errors.length > 0) && (
                <p className="mt-1 text-sm text-slate-500">
                  {done.skipped.length > 0 && `${done.skipped.length} row${done.skipped.length === 1 ? " was" : "s were"} skipped. `}
                  {done.errors.length > 0 && `${done.errors.length} row${done.errors.length === 1 ? "" : "s"} with problems ${done.errors.length === 1 ? "was" : "were"} left out.`}
                </p>
              )}
              {!!done.parentsLinked && (
                <p className="mt-1 text-sm text-slate-500">
                  {done.parentsLinked} {done.parentsLinked === 1 ? "child was" : "children were"} linked to a parent account by the guardian email.
                </p>
              )}
            </div>
          ) : (
            <>
              {/* Step 1 */}
              <section>
                <div className="flex items-center gap-3">
                  <span className={step}>1</span>
                  <h3 className="font-semibold text-kc-ink">{kind === "assessments" ? "Choose the class and assessment" : "Download the template"}</h3>
                </div>
                <div className="mt-3 space-y-3 pl-10">
                  {kind === "assessments" && (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label htmlFor="bulk-class" className="block text-sm font-medium text-slate-700">
                          Class
                        </label>
                        <select id="bulk-class" value={classId} onChange={(e) => { setClassId(e.target.value); setPreview(null); }} className={`${inputClass} mt-1`} disabled={loadingLists}>
                          <option value="">{loadingLists ? "Loading…" : "Choose a class"}</option>
                          {classes.map((c) => (
                            <option key={c._id} value={c._id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label htmlFor="bulk-type" className="block text-sm font-medium text-slate-700">
                          Assessment type
                        </label>
                        <select id="bulk-type" value={assessmentType} onChange={(e) => { setAssessmentType(e.target.value); setPreview(null); }} className={`${inputClass} mt-1`}>
                          {ASSESSMENT_TYPES.map((t) => (
                            <option key={t}>{t}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label htmlFor="bulk-date" className="block text-sm font-medium text-slate-700">
                          Date
                        </label>
                        <input id="bulk-date" type="date" value={date} max={today()} onChange={(e) => { setDate(e.target.value); setPreview(null); }} className={`${inputClass} mt-1`} />
                      </div>
                      <div>
                        <label htmlFor="bulk-max" className="block text-sm font-medium text-slate-700">
                          Scored out of
                        </label>
                        <input id="bulk-max" type="number" min={1} max={1000} value={maxScore} onChange={(e) => { setMaxTouched(true); setMaxScore(e.target.value); setPreview(null); }} className={`${inputClass} mt-1`} />
                      </div>
                      {classId && (
                        <p className="text-xs text-slate-500 sm:col-span-2">
                          The template lists the {classStudents.length} student{classStudents.length === 1 ? "" : "s"} in {className} with a column for each of its{" "}
                          {classSubjects.length} subject{classSubjects.length === 1 ? "" : "s"}.
                          {classSubjects.length === 0 && " Link subjects to this class first (Subjects page)."}
                        </p>
                      )}
                    </div>
                  )}
                  {kind !== "assessments" && (
                    <p className="text-sm text-slate-500">
                      One {labels.noun} per row. The Excel template has drop-down lists{kind === "students" ? " (including your classes)" : ""} and a sheet explaining each column.
                    </p>
                  )}
                  {kind === "students" && !loadingLists && classes.length === 0 && (
                    <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">Add your classes first: every student needs a class.</p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => getTemplate("xlsx")} disabled={!template || !scoreSettingsReady || !!busy} className={btn.secondary}>
                      {busy === "template" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Download className="h-4 w-4" aria-hidden="true" />} Excel template
                    </button>
                    <button type="button" onClick={() => getTemplate("csv")} disabled={!template || !scoreSettingsReady || !!busy} className={btn.ghost}>
                      <Download className="h-4 w-4" aria-hidden="true" /> CSV template
                    </button>
                  </div>
                </div>
              </section>

              {/* Step 2 */}
              <section>
                <div className="flex items-center gap-3">
                  <span className={step}>2</span>
                  <h3 className="font-semibold text-kc-ink">Upload the filled-in file</h3>
                </div>
                <div className="mt-3 pl-10">
                  <button
                    type="button"
                    onClick={() => fileInput.current?.click()}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      const f = e.dataTransfer.files?.[0];
                      if (f && scoreSettingsReady) onFile(f);
                    }}
                    disabled={!scoreSettingsReady || !!busy}
                    className="flex w-full flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center transition hover:border-kc-navy/40 hover:bg-kc-sky/40 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {busy === "reading" || busy === "checking" ? (
                      <Loader2 className="h-6 w-6 animate-spin text-kc-navy" aria-hidden="true" />
                    ) : (
                      <Upload className="h-6 w-6 text-kc-navy" aria-hidden="true" />
                    )}
                    <span className="text-sm font-semibold text-kc-ink">
                      {busy === "reading" ? "Reading the file…" : busy === "checking" ? "Checking every row…" : fileName || "Choose a file or drop it here"}
                    </span>
                    <span className="text-xs text-slate-500">Excel (.xlsx) or CSV, up to {MAX_ROWS} rows</span>
                  </button>
                  <input
                    ref={fileInput}
                    type="file"
                    accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      if (f) onFile(f);
                    }}
                  />
                </div>
              </section>

              {error && (
                <p className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> {error}
                </p>
              )}

              {/* Step 3: preview */}
              {preview && (
                <section aria-live="polite">
                  <div className="flex items-center gap-3">
                    <span className={step}>3</span>
                    <h3 className="font-semibold text-kc-ink">Check and confirm</h3>
                  </div>
                  <div className="mt-3 space-y-3 pl-10">
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="rounded-xl bg-emerald-50 p-3">
                        <p className="text-2xl font-semibold text-emerald-700">{preview.ready}</p>
                        <p className="text-xs text-emerald-800">ready to add</p>
                      </div>
                      <div className="rounded-xl bg-slate-50 p-3">
                        <p className="text-2xl font-semibold text-slate-700">{preview.skipped.length}</p>
                        <p className="text-xs text-slate-600">skipped</p>
                      </div>
                      <div className="rounded-xl bg-red-50 p-3">
                        <p className="text-2xl font-semibold text-red-700">{preview.errors.length}</p>
                        <p className="text-xs text-red-800">need fixing</p>
                      </div>
                    </div>
                    {!!preview.notes?.length && (
                      <ul className="space-y-1 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900">
                        {preview.notes.map((n) => (
                          <li key={n}>{n}</li>
                        ))}
                      </ul>
                    )}
                    {issues.length > 0 && (
                      <div className="max-h-56 overflow-y-auto rounded-xl border border-slate-200">
                        <ul className="divide-y divide-slate-100 text-sm">
                          {issues.slice(0, 200).map((x, i) => (
                            <li key={`${x.row}-${i}`} className="flex gap-3 px-3 py-2">
                              <span className={`shrink-0 font-semibold ${x.kind === "error" ? "text-red-700" : "text-slate-500"}`}>Row {x.row}</span>
                              <span className={x.kind === "error" ? "text-red-700" : "text-slate-600"}>{x.message}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {preview.errors.length > 0 && (
                      <p className="text-xs text-slate-500">
                        Rows that need fixing are left out. Fix them in the file and upload it again{preview.ready > 0 ? ", or add the rest now" : ""}. Rows already added are skipped next time.
                      </p>
                    )}
                  </div>
                </section>
              )}
            </>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3">
          {done ? (
            <button type="button" onClick={onClose} className={btn.primary}>
              Done
            </button>
          ) : (
            <>
              <button type="button" onClick={onClose} disabled={!!busy} className={btn.secondary}>
                Cancel
              </button>
              <button type="button" onClick={confirmImport} disabled={!preview || preview.ready === 0 || !!busy} className={btn.primary}>
                {busy === "importing" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Upload className="h-4 w-4" aria-hidden="true" />}
                {preview && preview.ready > 0 ? `Add ${preview.ready} ${preview.ready === 1 ? labels.noun : labels.plural}` : "Add"}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
