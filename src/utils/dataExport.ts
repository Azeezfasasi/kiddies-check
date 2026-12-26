/**
 * School data export: what can be downloaded, the columns of each Excel tab, and the date range.
 * Shared by the server (which sends the rows in batches) and the page (which builds the file).
 */

export type ExportGroup = "students" | "results" | "attendance" | "staff-attendance" | "payments";
export type ExportSection = "students" | "report-cards" | "cbt" | "attendance" | "staff-attendance" | "payments" | "bills";

/** What the school ticks on the page, and the parts each one downloads. */
export const EXPORT_GROUPS: { key: ExportGroup; label: string; description: string; sections: ExportSection[]; dated: boolean }[] = [
  { key: "students", label: "Students", description: "Every student, including those who left or transferred, with parent and guardian details", sections: ["students"], dated: false },
  { key: "results", label: "Results", description: "Report card scores and comments, and CBT exam scores", sections: ["report-cards", "cbt"], dated: false },
  { key: "attendance", label: "Student attendance", description: "Each day's mark for each student, and a summary per student", sections: ["attendance"], dated: true },
  { key: "staff-attendance", label: "Teacher and staff attendance", description: "Sign-in and sign-out times, late and away days", sections: ["staff-attendance"], dated: true },
  { key: "payments", label: "Payments", description: "Every payment with its receipt number, and each bill's fees, discount, paid and balance", sections: ["payments", "bills"], dated: true },
];

export const EXPORT_SECTIONS: ExportSection[] = ["students", "report-cards", "cbt", "attendance", "staff-attendance", "payments", "bills"];
export const isExportSection = (v: unknown): v is ExportSection => typeof v === "string" && (EXPORT_SECTIONS as string[]).includes(v);
export const isExportGroup = (v: unknown): v is ExportGroup => typeof v === "string" && EXPORT_GROUPS.some((g) => g.key === v);

/** Sections a bursar may download; school leaders and platform admins get them all. */
export const BURSAR_SECTIONS: ExportSection[] = ["students", "payments", "bills"];
/** Sections that only cover the chosen dates (the rest are always complete). */
export const DATED_SECTIONS: ExportSection[] = ["attendance", "staff-attendance", "payments"];

/** Rows per batch: small enough for Vercel's time and size limits, big enough to be quick. */
export const PAGE_SIZE: Record<ExportSection, number> = {
  students: 1000,
  "report-cards": 150,
  cbt: 1000,
  attendance: 3000,
  "staff-attendance": 3000,
  payments: 800,
  bills: 1000,
};

export type ColumnType = "text" | "number" | "money" | "date" | "time" | "percent";
export type Column = { key: string; header: string; width: number; type?: ColumnType };
export type Row = Record<string, string | number | null>;

const c = (key: string, header: string, width = 16, type: ColumnType = "text"): Column => ({ key, header, width, type });

/** Each Excel tab: its name and columns. Dates arrive as YYYY-MM-DD, times as HH:MM (Lagos). */
export const TABS: Record<string, { name: string; columns: Column[] }> = {
  students: {
    name: "Students",
    columns: [
      c("admissionNo", "Admission no.", 16),
      c("firstName", "First name", 16),
      c("lastName", "Last name", 16),
      c("gender", "Gender", 9),
      c("dateOfBirth", "Date of birth", 13, "date"),
      c("class", "Class", 16),
      c("status", "Status", 9),
      c("leftDetails", "Left / transferred", 30),
      c("parentName", "Parent account", 22),
      c("parentEmail", "Parent email", 28),
      c("parentPhone", "Parent phone", 16),
      c("guardianName", "Guardian name", 22),
      c("guardianRelationship", "Relationship", 13),
      c("guardianPhone", "Guardian phone", 16),
      c("guardianEmail", "Guardian email", 28),
      c("address", "Address", 34),
      c("addedOn", "Added on", 12, "date"),
    ],
  },
  "report-cards": {
    name: "Report cards",
    columns: [
      c("admissionNo", "Admission no.", 16),
      c("student", "Student", 24),
      c("class", "Class", 16),
      c("session", "Session", 11),
      c("term", "Term", 12),
      c("cardType", "Card type", 11),
      c("status", "Status", 10),
      c("teacher", "Teacher", 20),
      c("subjects", "Subjects", 9, "number"),
      c("average", "Average (%)", 11, "number"),
      c("comments", "Comments", 50),
      c("updatedOn", "Last updated", 12, "date"),
    ],
  },
  "subject-scores": {
    name: "Subject scores",
    columns: [
      c("admissionNo", "Admission no.", 16),
      c("student", "Student", 24),
      c("class", "Class", 16),
      c("session", "Session", 11),
      c("term", "Term", 12),
      c("subject", "Subject", 24),
      c("ca", "CA / test (40)", 12, "number"),
      c("exam", "Exam (60)", 10, "number"),
      c("total", "Total (100)", 11, "number"),
      c("status", "Card status", 11),
    ],
  },
  cbt: {
    name: "CBT results",
    columns: [
      c("admissionNo", "Admission no.", 16),
      c("student", "Student", 24),
      c("class", "Class", 16),
      c("exam", "Exam", 30),
      c("subject", "Subject", 20),
      c("score", "Score", 8, "number"),
      c("maxScore", "Out of", 8, "number"),
      c("percent", "Score (%)", 10, "number"),
      c("submittedOn", "Submitted", 12, "date"),
    ],
  },
  attendance: {
    name: "Student attendance",
    columns: [
      c("date", "Date", 12, "date"),
      c("admissionNo", "Admission no.", 16),
      c("student", "Student", 24),
      c("class", "Class", 16),
      c("status", "Status", 10),
      c("markedVia", "Marked by", 11),
      c("note", "Note", 30),
    ],
  },
  "attendance-summary": {
    name: "Attendance summary",
    columns: [
      c("admissionNo", "Admission no.", 16),
      c("student", "Student", 24),
      c("class", "Class", 16),
      c("present", "Present", 9, "number"),
      c("late", "Late", 8, "number"),
      c("absent", "Absent", 8, "number"),
      c("days", "Days marked", 11, "number"),
      c("rate", "Attendance (%)", 13, "number"),
    ],
  },
  "staff-attendance": {
    name: "Staff attendance",
    columns: [
      c("date", "Date", 12, "date"),
      c("name", "Name", 24),
      c("role", "Role", 16),
      c("status", "Status", 10),
      c("signIn", "Signed in", 10, "time"),
      c("signOut", "Signed out", 10, "time"),
      c("minutesLate", "Minutes late", 11, "number"),
      c("awayReason", "Away reason", 12),
      c("recordedBy", "Recorded by", 12),
      c("note", "Note", 30),
    ],
  },
  payments: {
    name: "Payments",
    columns: [
      c("paidOn", "Date paid", 12, "date"),
      c("receiptNo", "Receipt no.", 20),
      c("admissionNo", "Admission no.", 16),
      c("student", "Student", 24),
      c("class", "Class", 16),
      c("session", "Session", 11),
      c("term", "Term", 9),
      c("amount", "Amount (₦)", 14, "money"),
      c("method", "Method", 14),
      c("reference", "Reference", 18),
      c("recordedBy", "Recorded by", 20),
      c("cancelled", "Cancelled", 10),
      c("cancelReason", "Why cancelled", 24),
      c("note", "Note", 24),
    ],
  },
  bills: {
    name: "Fees summary",
    columns: [
      c("admissionNo", "Admission no.", 16),
      c("student", "Student", 24),
      c("class", "Class", 16),
      c("session", "Session", 11),
      c("term", "Term", 9),
      c("fees", "Fees (₦)", 13, "money"),
      c("arrears", "Brought forward (₦)", 16, "money"),
      c("discount", "Discount (₦)", 13, "money"),
      c("total", "Total due (₦)", 14, "money"),
      c("paid", "Paid (₦)", 13, "money"),
      c("balance", "Balance (₦)", 13, "money"),
      c("status", "Status", 12),
      c("dueOn", "Due date", 12, "date"),
    ],
  },
};

/** The tabs each section fills (report cards and attendance each make two). */
export const TABS_FOR: Record<ExportSection, string[]> = {
  students: ["students"],
  "report-cards": ["report-cards", "subject-scores"],
  cbt: ["cbt"],
  attendance: ["attendance", "attendance-summary"],
  "staff-attendance": ["staff-attendance"],
  payments: ["payments"],
  bills: ["bills"],
};

const YMD = /^\d{4}-\d{2}-\d{2}$/;
export const isYmd = (v: unknown): v is string => typeof v === "string" && YMD.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));

/** A checked date range: both ends YYYY-MM-DD, from on or before to, at most 10 years. Empty means everything. */
export function parseRange(from: unknown, to: unknown): { from: string | null; to: string | null } | { error: string } {
  const f = from ? String(from) : "";
  const t = to ? String(to) : "";
  if (!f && !t) return { from: null, to: null };
  if ((f && !isYmd(f)) || (t && !isYmd(t))) return { error: "Dates must look like 2026-09-14" };
  if (f && t && f > t) return { error: "The start date is after the end date" };
  if (f && t && Date.parse(t) - Date.parse(f) > 3660 * 86_400_000) return { error: "Choose at most 10 years at a time" };
  return { from: f || null, to: t || null };
}

/** Student attendance summary from the day-by-day rows: one row per student. */
export function attendanceSummary(rows: Row[]): Row[] {
  type Sum = { admissionNo: Row[string]; student: Row[string]; class: Row[string]; present: number; late: number; absent: number };
  const by = new Map<string, Sum>();
  for (const r of rows) {
    const key = String(r.studentId || `${r.admissionNo}|${r.student}`);
    let s = by.get(key);
    if (!s) {
      s = { admissionNo: r.admissionNo, student: r.student, class: r.class, present: 0, late: 0, absent: 0 };
      by.set(key, s);
    }
    if (r.status === "Present") s.present++;
    else if (r.status === "Late") s.late++;
    else if (r.status === "Absent") s.absent++;
  }
  return [...by.values()]
    .map((s): Sum & { days: number; rate: number | null } => {
      const days = s.present + s.late + s.absent;
      // Late still counts as attending
      return { ...s, days, rate: days ? Math.round(((s.present + s.late) / days) * 1000) / 10 : null };
    })
    .sort((a, b) => String(a.class).localeCompare(String(b.class)) || String(a.student).localeCompare(String(b.student)));
}

/** "Holy Kids School – data – 26 Dec 2026.xlsx", safe for every operating system. */
export function exportFileName(schoolName: string, today: string) {
  const name = (schoolName || "School").replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60) || "School";
  const d = new Date(`${today}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  return `${name} – data – ${d}.xlsx`;
}
