/**
 * Class score sheet rules, shared by the browser, the server and the tests (no imports).
 *
 *  - Blank means not recorded; Absent means absent. Neither is a score: no record is saved and
 *    neither counts in averages.
 *  - A real 0 is a score and is saved as 0.
 *  - A score is a number from 0 to the maximum, with up to 2 decimal places.
 */

export type CellStatus = "blank" | "absent" | "scored" | "invalid";
export type ParsedCell = { status: CellStatus; score?: number; message?: string };

const ABSENT_WORDS = /^(a|ab|abs|absent)$/i;

/** One score box (or one pasted cell). `absent` is the row's Absent option. */
export function parseScoreCell(raw: unknown, max: number, absent = false): ParsedCell {
  const text = String(raw ?? "").trim();
  if (absent) {
    return text === "" || ABSENT_WORDS.test(text) ? { status: "absent" } : { status: "invalid", message: "Marked absent, so leave the score empty" };
  }
  if (text === "") return { status: "blank" };
  if (ABSENT_WORDS.test(text)) return { status: "absent" };
  const clean = text.replace(/,/g, ".");
  if (/^-/.test(clean)) return { status: "invalid", message: "A score can't be negative" };
  if (!/^\d+(\.\d{1,2})?$/.test(clean) && !/^\.\d{1,2}$/.test(clean)) return { status: "invalid", message: "Not a number" };
  const score = Number(clean);
  if (!Number.isFinite(score)) return { status: "invalid", message: "Not a number" };
  if (score > max) return { status: "invalid", message: `Above the maximum (${max})` };
  return { status: "scored", score };
}

/**
 * A column copied from Excel or Google Sheets: one value per line (a trailing empty line is
 * dropped; empty lines in the middle stay, as blanks). Only the first column of each line is used.
 */
export function parsePastedColumn(text: string): string[] {
  const lines = String(text ?? "").replace(/\r\n?/g, "\n").split("\n");
  if (lines.length && lines[lines.length - 1] === "") lines.pop();
  return lines.map((l) => l.split("\t")[0].trim());
}

/** True when pasted text holds more than one value, so it should fill the rows below. */
export const isMultiCellPaste = (text: string) => /[\n\t]/.test(String(text ?? "").replace(/\r?\n$/, ""));

/** The percentage for a score (2 decimal places, like the rest of the app). */
export const sheetPercent = (score: number, max: number) => (max > 0 ? Math.round((score / max) * 10000) / 100 : 0);

export type SheetRowInput = { score: string; absent: boolean };

export type SheetSummary = {
  students: number;
  scored: number;
  absent: number;
  blank: number;
  invalid: number;
  /** Scored + absent: the students the teacher has dealt with */
  entered: number;
  /** Over scored students only, as percentages */
  average: number | null;
  highest: number | null;
  lowest: number | null;
};

/** Class figures before saving. Blank and absent students are not in the average, highest or lowest. */
export function summarizeSheet(rows: SheetRowInput[], max: number): SheetSummary {
  let scored = 0;
  let absent = 0;
  let blank = 0;
  let invalid = 0;
  const pcts: number[] = [];
  for (const r of rows) {
    const c = parseScoreCell(r.score, max, r.absent);
    if (c.status === "scored") {
      scored++;
      pcts.push(sheetPercent(c.score!, max));
    } else if (c.status === "absent") absent++;
    else if (c.status === "blank") blank++;
    else invalid++;
  }
  const round1 = (n: number) => Math.round(n * 10) / 10;
  return {
    students: rows.length,
    scored,
    absent,
    blank,
    invalid,
    entered: scored + absent,
    average: pcts.length ? round1(pcts.reduce((a, b) => a + b, 0) / pcts.length) : null,
    highest: pcts.length ? Math.max(...pcts) : null,
    lowest: pcts.length ? Math.min(...pcts) : null,
  };
}

/** What makes two sheets the same: class, subject, type, title (ignoring capitals and spaces) and day. */
export const sheetTitleKey = (title: unknown) => String(title ?? "").trim().replace(/\s+/g, " ").toLowerCase();

export const SHEET_TITLE_MAX = 80;
export const SHEET_REMARK_MAX = 300;
export const SHEET_MAX_STUDENTS = 200;
