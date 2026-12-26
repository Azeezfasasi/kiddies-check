import { TABS, type Column, type Row } from "./dataExport";

/**
 * Builds the school data Excel file from the downloaded rows (runs in the browser; also in tests).
 * An "About this file" tab first, then one tab per part, each with a coloured header row that
 * stays visible when scrolling, filters on every column, real dates and naira amounts.
 */

export type AboutInfo = { schoolName: string; downloadedBy: string; downloadedOn: string; period: string; parts: string[] };

const DATED_TABS = ["attendance", "attendance-summary", "staff-attendance", "payments"];

/** The order rows appear in each tab. */
const SORTS: Record<string, string[]> = {
  students: ["class", "lastName", "firstName"],
  "report-cards": ["session", "term", "class", "student"],
  "subject-scores": ["session", "term", "class", "student", "subject"],
  cbt: ["submittedOn", "exam", "student"],
  attendance: ["date", "class", "student"],
  "attendance-summary": ["class", "student"],
  "staff-attendance": ["date", "name"],
  payments: ["paidOn", "receiptNo"],
  bills: ["session", "term", "class", "student"],
};

const cmp = (a: Row[string], b: Row[string]) => {
  if (a === b) return 0;
  if (a === null || a === undefined || a === "") return 1;
  if (b === null || b === undefined || b === "") return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), "en", { numeric: true, sensitivity: "base" });
};
export function sortRows(tab: string, rows: Row[]) {
  const keys = SORTS[tab] || [];
  return [...rows].sort((x, y) => {
    for (const k of keys) {
      const d = cmp(x[k], y[k]);
      if (d) return d;
    }
    return 0;
  });
}

/** A YYYY-MM-DD date as an Excel date (midnight UTC, so it never shifts a day). */
const asDate = (v: Row[string]) => {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return v ?? null;
  const [y, m, d] = v.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};

const FORMAT: Partial<Record<NonNullable<Column["type"]>, string>> = { date: "dd/mm/yyyy", money: "#,##0.00", number: "0.##", percent: "0.0" };

export async function buildWorkbook(tabs: { key: string; rows: Row[] }[], about: AboutInfo) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Kiddies Check";
  wb.created = new Date();

  const info = wb.addWorksheet("About this file");
  info.columns = [{ width: 22 }, { width: 70 }];
  const lines: [string, string][] = [
    ["School", about.schoolName],
    ["Downloaded by", about.downloadedBy],
    ["Downloaded on", about.downloadedOn],
    ["Dates covered", about.period],
    ["What's included", about.parts.join(", ")],
    ["", ""],
    ["Please note", "This file contains children's and families' personal information. Store it safely and share it only with people who need it."],
    ["", "Students, results and the fees summary are complete. The dates above apply to student attendance, staff attendance and payments."],
  ];
  info.addRow(["Kiddies Check school data"]).font = { bold: true, size: 14, color: { argb: "FF1E3A8A" } };
  info.addRow([]);
  for (const [k, v] of lines) {
    const r = info.addRow([k, v]);
    r.getCell(1).font = { bold: true };
    r.getCell(2).alignment = { wrapText: true, vertical: "top" };
  }

  for (const { key, rows } of tabs) {
    const tab = TABS[key];
    if (!tab) continue;
    const ws = wb.addWorksheet(tab.name, { views: [{ state: "frozen", ySplit: 1 }] });
    ws.columns = tab.columns.map((col) => ({ header: col.header, key: col.key, width: col.width, style: FORMAT[col.type || "text"] ? { numFmt: FORMAT[col.type || "text"] } : {} }));
    const header = ws.getRow(1);
    header.font = { bold: true, color: { argb: "FFFFFFFF" } };
    header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A8A" } };
    header.height = 22;
    header.alignment = { vertical: "middle" };
    const dateKeys = tab.columns.filter((col) => col.type === "date").map((col) => col.key);
    const sorted = sortRows(key, rows);
    for (const r of sorted) {
      const out: Record<string, unknown> = {};
      for (const col of tab.columns) out[col.key] = dateKeys.includes(col.key) ? asDate(r[col.key]) : r[col.key] ?? null;
      ws.addRow(out);
    }
    if (sorted.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: tab.columns.length } };
    else ws.addRow([DATED_TABS.includes(key) && about.period !== "All dates" ? "No records for these dates." : "No records."]).font = { italic: true, color: { argb: "FF64748B" } };
  }
  return wb;
}
