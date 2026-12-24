/**
 * Bulk upload from a spreadsheet: shared by the template download, the upload preview and the
 * server, so column names and rules never drift apart.
 *
 * Students, classes and subjects use one row per record. Learning data uses a score sheet:
 * one row per student of a chosen class and one column per subject, with the assessment type,
 * date and maximum score picked in the upload window.
 */

export type BulkKind = "students" | "classes" | "subjects" | "assessments";

export const MAX_ROWS = 2000;

export interface Column {
  /** Header text in the template. Matching on upload ignores case, spaces and a trailing "*". */
  header: string;
  key: string;
  required?: boolean;
  /** Other header spellings accepted on upload. */
  aliases?: string[];
  /** Shown on the template's "How to fill this in" sheet. */
  help: string;
  example?: string;
  /** Fixed choices (a dropdown in the Excel template). */
  options?: readonly string[];
  width?: number;
}

export const GENDERS = ["Male", "Female"] as const;
export const CLASS_LEVELS = ["Primary", "Secondary"] as const;
export const SUBJECT_ASSESSMENT_TYPES = ["Formative", "Summative", "Both"] as const;
export const ASSESSMENT_TYPES = ["Assignment", "Classwork", "Test", "Project", "Participation", "Exam"] as const;

export const COLUMNS: Record<Exclude<BulkKind, "assessments">, Column[]> = {
  students: [
    { header: "First name", key: "firstName", required: true, help: "The student's first name.", example: "Ada", width: 16 },
    { header: "Last name", key: "lastName", required: true, aliases: ["surname"], help: "The student's last name.", example: "Okafor", width: 16 },
    { header: "Class", key: "className", required: true, help: "Must match a class already set up at your school (pick from the list).", example: "Primary 3", width: 16 },
    { header: "Gender", key: "gender", options: GENDERS, help: "Male or Female.", example: "Female", width: 10 },
    { header: "Date of birth", key: "dateOfBirth", aliases: ["dob", "birthday"], help: "A date, e.g. 2018-04-21 or 21/04/2018.", example: "2018-04-21", width: 14 },
    { header: "Enrolment number", key: "enrollmentNo", aliases: ["enrollment number", "enrolment no", "enrollment no", "admission number"], help: "Leave empty to number students automatically (KIDSTU-000123).", example: "", width: 18 },
    { header: "Student email", key: "email", aliases: ["email"], help: "Optional.", example: "", width: 22 },
    { header: "Guardian name", key: "guardianName", aliases: ["parent name"], help: "Optional.", example: "Mrs. Okafor", width: 18 },
    { header: "Guardian phone", key: "guardianPhone", aliases: ["parent phone"], help: "Optional.", example: "08031234567", width: 16 },
    { header: "Guardian email", key: "guardianEmail", aliases: ["parent email"], help: "Optional.", example: "", width: 22 },
    { header: "Guardian relationship", key: "guardianRelationship", aliases: ["relationship"], help: "Optional, e.g. Mother, Father, Aunt.", example: "Mother", width: 14 },
    { header: "Address", key: "street", aliases: ["street"], help: "Optional.", example: "", width: 24 },
    { header: "City", key: "city", help: "Optional.", example: "Ikeja", width: 12 },
    { header: "State", key: "state", help: "Optional.", example: "Lagos", width: 12 },
    { header: "Medical notes", key: "medicalInfo", aliases: ["medical info", "allergies"], help: "Optional: allergies or conditions staff should know about.", example: "", width: 22 },
  ],
  classes: [
    { header: "Class name", key: "name", required: true, aliases: ["class", "name"], help: "Must be unique at your school.", example: "Primary 3", width: 16 },
    { header: "Level", key: "level", required: true, options: CLASS_LEVELS, help: "Primary or Secondary (nursery classes use Primary).", example: "Primary", width: 12 },
    { header: "Section", key: "section", aliases: ["arm"], help: "Optional, e.g. A, B, Gold. Defaults to A.", example: "A", width: 10 },
    { header: "Class teacher email", key: "teacherEmail", aliases: ["teacher email", "class teacher"], help: "Optional. Must be a teacher at your school.", example: "", width: 24 },
    { header: "Description", key: "description", help: "Optional.", example: "", width: 26 },
  ],
  subjects: [
    { header: "Subject name", key: "name", required: true, aliases: ["subject", "name"], help: "Must be unique at your school.", example: "Mathematics", width: 22 },
    { header: "Code", key: "code", aliases: ["subject code"], help: "Optional, e.g. MTH.", example: "MTH", width: 10 },
    { header: "Classes", key: "classNames", aliases: ["class", "class names"], help: 'Optional. Class names separated by commas, or "All" for every class.', example: "Primary 1, Primary 2", width: 28 },
    { header: "Teacher email", key: "teacherEmail", aliases: ["teacher"], help: "Optional. Must be a teacher at your school.", example: "", width: 24 },
    { header: "Assessment type", key: "assessmentType", options: SUBJECT_ASSESSMENT_TYPES, help: "Formative, Summative or Both. Defaults to Formative.", example: "Formative", width: 16 },
    { header: "Description", key: "description", help: "Optional.", example: "", width: 26 },
  ],
};

/** Score sheet columns before the subject columns. */
export const SCORE_SHEET_ID_COLUMNS = ["Enrolment number", "Student name"] as const;
/** The optional row under the header where each subject column lists its topics ("Fractions; Decimals"). */
export const TOPIC_ROW_LABEL = "Topic";
export const isTopicRowLabel = (v: unknown) => /^topics?\b/i.test(String(v ?? "").trim());

export const KIND_LABELS: Record<BulkKind, { noun: string; plural: string }> = {
  students: { noun: "student", plural: "students" },
  classes: { noun: "class", plural: "classes" },
  subjects: { noun: "subject", plural: "subjects" },
  assessments: { noun: "score", plural: "scores" },
};

// ---------------------------------------------------------------------------
// Reading cells and headers

export const normHeader = (h: unknown) =>
  String(h ?? "")
    .replace(/\*/g, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");

export const normName = (s: unknown) => String(s ?? "").trim().toLowerCase().replace(/\s+/g, " ");

export const cellText = (v: unknown) => {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).trim();
};

/** Map a sheet's header row to column keys. Returns the keys by position, plus required columns that are missing. */
export function mapHeaders(headers: unknown[], columns: Column[]) {
  const lookup = new Map<string, string>();
  for (const c of columns) {
    lookup.set(normHeader(c.header), c.key);
    for (const a of c.aliases || []) lookup.set(normHeader(a), c.key);
  }
  const keys = headers.map((h) => lookup.get(normHeader(h)) || null);
  const missing = columns.filter((c) => c.required && !keys.includes(c.key)).map((c) => c.header);
  return { keys, missing };
}

/** Pick a fixed option ignoring case ("female" → "Female"). Empty when it doesn't match. */
export const pickOption = (v: unknown, options: readonly string[]) => options.find((o) => o.toLowerCase() === normName(v)) || "";

/**
 * A calendar date (YYYY-MM-DD) from a cell: a real date, an Excel serial number,
 * YYYY-MM-DD, or DD/MM/YYYY (the usual format in Nigeria). Empty when it can't be read.
 */
export function parseDateCell(v: unknown): string {
  if (v === null || v === undefined || v === "") return "";
  const iso = (y: number, m: number, d: number) => {
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? dt.toISOString().slice(0, 10) : "";
  };
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  if (typeof v === "number" && v > 1000 && v < 80000) {
    // Excel serial date (days since 1899-12-30)
    return new Date(Math.round((v - 25569) * 86400 * 1000)).toISOString().slice(0, 10);
  }
  const s = String(v).trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (m) return iso(+m[3], +m[2], +m[1]);
  return "";
}

/** ISO week number and its year, for assessments. */
export function isoWeek(isoDate: string): { week: number; year: number } {
  const d = new Date(`${isoDate}T00:00:00Z`);
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return { week: Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7), year: d.getUTCFullYear() };
}

// ---------------------------------------------------------------------------
// CSV (Excel files are read with exceljs in the browser)

/** Parse CSV text into rows of cells (quotes, escaped quotes, CRLF and a leading BOM handled). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

export const toCsv = (rows: (string | number)[][]) =>
  "﻿" + rows.map((r) => r.map((c) => (/[",\n\r]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : String(c))).join(",")).join("\r\n");

/** Turn sheet rows (header first) into objects keyed by column, skipping blank rows. Row numbers match the sheet. */
export function rowsToRecords(sheet: unknown[][], columns: Column[]) {
  const [header = [], ...body] = sheet;
  const { keys, missing } = mapHeaders(header, columns);
  const records: { row: number; values: Record<string, unknown> }[] = [];
  body.forEach((cells, i) => {
    if (!cells || cells.every((c) => cellText(c) === "")) return;
    const values: Record<string, unknown> = {};
    keys.forEach((k, j) => {
      if (k) values[k] = cells[j] instanceof Date ? cells[j] : cellText(cells[j]) === "" ? "" : cells[j];
    });
    records.push({ row: i + 2, values });
  });
  return { records, missing };
}

// ---------------------------------------------------------------------------
// Server responses

export interface RowIssue {
  row: number;
  message: string;
}

export interface BulkResult {
  success: boolean;
  dryRun: boolean;
  /** Rows that will be (or were) added. */
  ready: number;
  created: number;
  /** Rows left out on purpose, e.g. the class already exists. */
  skipped: RowIssue[];
  /** Rows that need fixing before they can be imported. */
  errors: RowIssue[];
  message?: string;
  /** Extra information for the preview, e.g. topics that will be added. */
  notes?: string[];
  /** Students uploaded: how many were linked to a parent account by the guardian email. */
  parentsLinked?: number;
}
