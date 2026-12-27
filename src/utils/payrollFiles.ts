import { money, periodLabel, REMIT_LABEL, REMIT_TO, type BankRow, type Payslip, type RemitKind, type RemitRow } from "./payroll";

/**
 * Payroll files, built in the browser (and in tests):
 *  - the bank payment file (CSV or Excel) for uploading to the school's bank: full account numbers
 *  - the payroll Excel file, for the school's records: account numbers ending only
 */

const ROLE_NAME: Record<string, string> = { "school-leader": "School leader", "learning-specialist": "Learning specialist", teacher: "Teacher", staff: "Staff", bursar: "Bursar / Accountant" };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const sumLines = (lines?: { amount: number }[]) => money((lines || []).reduce((t, l) => t + money(l.amount), 0));

/** "Salary Dec 2026": short, so it fits every bank's narration field. */
export const salaryNarration = (period: string) => {
  const [y, m] = period.split("-").map(Number);
  return `Salary ${MONTHS[m - 1] || ""} ${y}`.trim();
};

const safeName = (s: string) => s.replace(/[^\w-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "") || "School";
export const bankFileName = (school: string, period: string, ext: "csv" | "xlsx") => `Bank-payment-${safeName(school)}-${period}.${ext}`;
export const payrollFileName = (school: string, period: string) => `Payroll-${safeName(school)}-${period}.xlsx`;

/** A CSV cell. Text that a spreadsheet would run as a formula gets a leading apostrophe. */
export function csvCell(v: string | number) {
  let s = String(v ?? "");
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const BANK_COLUMNS = ["Beneficiary name", "Account number", "Bank", "Bank code", "Amount", "Narration"] as const;

/** The bank payment file as CSV (amounts with two decimals, no ₦ or commas). */
export function bankCsv(rows: BankRow[], period: string) {
  const narration = salaryNarration(period);
  const lines = [BANK_COLUMNS.join(",")];
  for (const r of rows) lines.push([r.accountName || r.name, r.accountNumber, r.bankName, r.bankCode, money(r.amount).toFixed(2), narration].map(csvCell).join(","));
  return lines.join("\r\n") + "\r\n";
}

type Info = { schoolName: string; downloadedBy: string; downloadedOn: string };

const HEADER_FILL = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FF1E3A8A" } };
const MONEY = "#,##0.00";

async function workbook() {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Kiddies Check";
  wb.created = new Date();
  return wb;
}
type Workbook = Awaited<ReturnType<typeof workbook>>;
type Sheet = ReturnType<Workbook["addWorksheet"]>;

function header(ws: Sheet) {
  const row = ws.getRow(1);
  row.font = { bold: true, color: { argb: "FFFFFFFF" } };
  row.fill = HEADER_FILL;
  row.alignment = { vertical: "middle" };
  ws.views = [{ state: "frozen", ySplit: 1 }];
}

function aboutSheet(wb: Workbook, title: string, lines: [string, string][]) {
  const ws = wb.addWorksheet("About this file");
  ws.columns = [{ width: 22 }, { width: 80 }];
  ws.addRow([title]).font = { bold: true, size: 14, color: { argb: "FF1E3A8A" } };
  ws.addRow([]);
  for (const [k, v] of lines) {
    const r = ws.addRow([k, v]);
    r.getCell(1).font = { bold: true };
    r.getCell(2).alignment = { wrapText: true, vertical: "top" };
  }
}

/** The bank payment file as Excel: account numbers kept as text so leading zeros stay. */
export async function bankWorkbook(rows: BankRow[], skipped: { name: string; reason: string }[], run: { period: string; payDate: string }, info: Info) {
  const wb = await workbook();
  const narration = salaryNarration(run.period);
  const ws = wb.addWorksheet("Bank payment");
  ws.columns = [{ width: 32 }, { width: 16 }, { width: 22 }, { width: 11 }, { width: 16 }, { width: 20 }];
  ws.addRow([...BANK_COLUMNS]);
  header(ws);
  ws.getColumn(2).numFmt = "@";
  ws.getColumn(4).numFmt = "@";
  for (const r of rows) ws.addRow([r.accountName || r.name, r.accountNumber, r.bankName, r.bankCode, money(r.amount), narration]);
  ws.getColumn(5).numFmt = MONEY;
  // No total row: bank upload tools read every row as a payment

  if (skipped.length) {
    const s = wb.addWorksheet("Not in this file");
    s.columns = [{ width: 32 }, { width: 40 }];
    s.addRow(["Staff", "Why"]);
    header(s);
    for (const k of skipped) s.addRow([k.name, k.reason]);
  }

  const retries = rows.filter((r) => r.retry).length;
  aboutSheet(wb, `Bank payment file: ${periodLabel(run.period)}`, [
    ["School", info.schoolName],
    ["Month", periodLabel(run.period)],
    ["Pay day", run.payDate],
    ["Downloaded by", info.downloadedBy],
    ["Downloaded on", info.downloadedOn],
    ["Staff in this file", `${rows.length}${retries ? ` (${retries} paid again after a failed payment)` : ""}`],
    ["Total", `NGN ${money(rows.reduce((t, r) => t + r.amount, 0)).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`],
    ["", ""],
    ["Please note", "This file contains full bank account numbers. Upload it to your bank, then delete it. Don't email or share it."],
    ["", "Staff already marked as paid aren't in this file, so nobody is paid twice."],
    ["", "Bank codes are filled in for commercial banks. Check them, and the column order, against your bank's bulk payment template."],
  ]);
  return wb.xlsx.writeBuffer();
}

/** Someone in a payroll, as the dashboard has them (see itemShape in src/app/server/lib/payrollRuns.ts). */
export type PayrollFileItem = {
  name: string;
  role: string;
  gradeName: string;
  included: boolean;
  note: string;
  bank: { name: string; accountLast4: string };
  payslip: Payslip | null;
  payment?: { status: "pending" | "paid" | "failed"; reason: string };
};
export type PayrollFileRun = {
  period: string;
  status: "draft" | "approved";
  payDate: string;
  approvedBy: string;
  approvedAt: string | null;
  paidAt?: string | null;
  totals: Record<string, number | undefined>;
};

const PAYMENT_NAME = { pending: "Not yet paid", paid: "Paid", failed: "Failed" } as const;
const PAYROLL_COLUMNS: [string, number, boolean?][] = [
  ["Staff", 28], ["Role", 18], ["Grade", 16], ["Basic pay", 14, true], ["Allowances", 14, true], ["Bonus / overtime", 14, true],
  ["Unpaid days", 10], ["Unpaid days deduction", 14, true], ["Gross pay", 14, true], ["PAYE", 12, true], ["Pension (staff)", 13, true],
  ["NHF", 11, true], ["Other deductions", 14, true], ["Total deductions", 14, true], ["Take-home pay", 15, true],
  ["Pension (school)", 13, true], ["School's cost", 15, true], ["Bank", 18], ["Account", 13], ["Payment", 14], ["Note", 30],
];

export function payrollRow(i: PayrollFileItem, approved: boolean) {
  const p = i.payslip;
  const status = i.payment?.status || "pending";
  return [
    i.name,
    ROLE_NAME[i.role] || i.role,
    i.gradeName,
    money(p?.basic ?? 0),
    sumLines(p?.allowances),
    sumLines(p?.bonuses),
    p?.unpaidDays ?? 0,
    money(p?.unpaidDeduction ?? 0),
    money(p?.gross ?? 0),
    money(p?.paye ?? 0),
    money(p?.pension ?? 0),
    money(p?.nhf ?? 0),
    money(sumLines(p?.otherDeductions) + sumLines(p?.oneOffDeductions)),
    money(p?.totalDeductions ?? 0),
    money(p?.net ?? 0),
    money(p?.employerPension ?? 0),
    money(p?.employerCost ?? 0),
    i.bank.name,
    i.bank.accountLast4 ? `ending ${i.bank.accountLast4}` : "No account",
    approved ? `${PAYMENT_NAME[status]}${status === "failed" && i.payment?.reason ? `: ${i.payment.reason}` : ""}` : "Draft",
    i.note,
  ];
}

/** The payroll for the school's records: one row per person paid, totals, and a summary tab. */
export async function payrollWorkbook(run: PayrollFileRun, items: PayrollFileItem[], info: Info) {
  const wb = await workbook();
  const approved = run.status === "approved";
  const paid = items.filter((i) => i.included);
  const left = items.filter((i) => !i.included);
  const t = run.totals;

  const sum = wb.addWorksheet("Summary");
  sum.columns = [{ width: 30 }, { width: 22 }];
  sum.addRow([`${periodLabel(run.period)} payroll`]).font = { bold: true, size: 14, color: { argb: "FF1E3A8A" } };
  sum.addRow([]);
  const add = (k: string, v: string | number, isMoney = false) => {
    const r = sum.addRow([k, v]);
    r.getCell(1).font = { bold: true };
    if (isMoney) r.getCell(2).numFmt = MONEY;
  };
  add("School", info.schoolName);
  add("Status", approved ? (run.paidAt ? "Approved and paid" : "Approved") : "Draft (not final)");
  if (approved) add("Approved", `${run.approvedBy || "—"}, ${run.approvedAt ? new Date(run.approvedAt).toLocaleDateString("en-GB") : ""}`);
  add("Pay day", run.payDate);
  add("Staff paid", paid.length);
  sum.addRow([]);
  add("Gross pay", money(t.gross ?? 0), true);
  add("Take-home pay", money(t.net ?? 0), true);
  add("School's cost", money(t.employerCost ?? 0), true);
  sum.addRow([]);
  sum.addRow(["To pay to the government"]).font = { bold: true, color: { argb: "FF1E3A8A" } };
  add("PAYE", money(t.paye ?? 0), true);
  add("Pension (staff + school)", money((t.pension ?? 0) + (t.employerPension ?? 0)), true);
  add("NHF", money(t.nhf ?? 0), true);
  if (approved) {
    sum.addRow([]);
    const n = { pending: 0, paid: 0, failed: 0 };
    for (const i of paid) n[i.payment?.status || "pending"]++;
    add("Marked paid", n.paid);
    add("Failed", n.failed);
    add("Not yet paid", n.pending);
  }
  sum.addRow([]);
  add("Downloaded by", info.downloadedBy);
  add("Downloaded on", info.downloadedOn);
  sum.addRow(["Please note", "Contains staff pay. Store it safely and share it only with people who need it."]).getCell(1).font = { bold: true };

  const ws = wb.addWorksheet("Payroll");
  ws.columns = PAYROLL_COLUMNS.map(([, width]) => ({ width }));
  ws.addRow(PAYROLL_COLUMNS.map(([h]) => h));
  header(ws);
  ws.getRow(1).alignment = { vertical: "middle", wrapText: true };
  ws.getRow(1).height = 32;
  for (const i of paid) ws.addRow(payrollRow(i, approved));
  const totals = PAYROLL_COLUMNS.map(([, , isMoney], c) => (c === 0 ? "Total" : isMoney ? money(paid.reduce((s, i) => s + Number(payrollRow(i, approved)[c] || 0), 0)) : ""));
  ws.addRow(totals).font = { bold: true };
  PAYROLL_COLUMNS.forEach(([, , isMoney], c) => {
    if (isMoney) ws.getColumn(c + 1).numFmt = MONEY;
  });
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: PAYROLL_COLUMNS.length } };

  if (left.length) {
    const l = wb.addWorksheet("Left out this month");
    l.columns = [{ width: 28 }, { width: 18 }, { width: 40 }];
    l.addRow(["Staff", "Role", "Note"]);
    header(l);
    for (const i of left) l.addRow([i.name, ROLE_NAME[i.role] || i.role, i.note]);
  }
  return wb.xlsx.writeBuffer();
}

// ---- Remittance schedules -------------------------------------------------------------------

export const remitFileName = (kind: RemitKind, school: string, period: string) => `${REMIT_LABEL[kind]}-schedule-${safeName(school)}-${period}.xlsx`;
export const yearFileName = (school: string, year: number) => `Yearly-PAYE-pension-${safeName(school)}-${year}.xlsx`;
const MISSING = "MISSING";
const idOr = (v: string) => v || MISSING;
/** A tab name Excel accepts: 31 characters, none of : \ / ? * [ ] */
export const tabName = (s: string, used: Set<string>) => {
  const base = (s.replace(/[:\\/?*[\]]/g, " ").trim() || "Unknown PFA").slice(0, 28);
  let name = base;
  for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base.slice(0, 25)} (${n})`;
  used.add(name.toLowerCase());
  return name;
};

function scheduleSheet(wb: Workbook, title: string, cols: [string, number, boolean?][], rows: (string | number)[][]) {
  const ws = wb.addWorksheet(title);
  ws.columns = cols.map(([, width]) => ({ width }));
  ws.addRow(cols.map(([h]) => h));
  header(ws);
  rows.forEach((r, i) => {
    const row = ws.addRow([i + 1, ...r]);
    row.eachCell((cell) => {
      if (cell.value === MISSING) cell.font = { bold: true, color: { argb: "FFB91C1C" } };
    });
  });
  const totals = cols.map(([, , isMoney], c) => (c === 1 ? "Total" : isMoney ? money(rows.reduce((t, r) => t + Number(r[c - 1] || 0), 0)) : ""));
  ws.addRow(totals).font = { bold: true };
  cols.forEach(([, , isMoney], c) => {
    if (isMoney) ws.getColumn(c + 1).numFmt = MONEY;
    else if (c > 0) ws.getColumn(c + 1).numFmt = "@";
  });
  return ws;
}

/** Only people with something to pay over for that kind. */
export const remitRowsFor = (kind: RemitKind, rows: RemitRow[]) =>
  rows.filter((r) => (kind === "paye" ? r.paye > 0 : kind === "pension" ? r.pension + r.employerPension > 0 : r.nhf > 0));

/** A month's PAYE, pension or NHF schedule. Pension has a tab per PFA, each paid separately. */
export async function remitWorkbook(kind: RemitKind, rows: RemitRow[], run: { period: string; payDate: string }, info: Info) {
  const wb = await workbook();
  const list = remitRowsFor(kind, rows);
  const month = periodLabel(run.period);
  let total = 0;
  if (kind === "paye") {
    scheduleSheet(wb, "PAYE", [["S/N", 6], ["Staff", 30], ["Tax ID (TIN)", 18], ["Gross pay", 15, true], ["PAYE", 14, true]], list.map((r) => [r.name, idOr(r.taxId), r.gross, r.paye]));
    total = list.reduce((t, r) => t + r.paye, 0);
  } else if (kind === "nhf") {
    scheduleSheet(wb, "NHF", [["S/N", 6], ["Staff", 30], ["NHF number", 18], ["Basic pay", 15, true], ["NHF (2.5%)", 14, true]], list.map((r) => [r.name, idOr(r.nhfNumber), r.basic, r.nhf]));
    total = list.reduce((t, r) => t + r.nhf, 0);
  } else {
    const cols: [string, number, boolean?][] = [["S/N", 6], ["Staff", 30], ["RSA PIN", 20], ["PFA", 26], ["Staff share", 14, true], ["School share", 14, true], ["Total", 14, true]];
    const line = (r: RemitRow) => [r.name, idOr(r.pensionPin), idOr(r.pfa), r.pension, r.employerPension, money(r.pension + r.employerPension)];
    const byPfa = new Map<string, RemitRow[]>();
    for (const r of list) byPfa.set(r.pfa || "", [...(byPfa.get(r.pfa || "") || []), r]);
    const sum = wb.addWorksheet("By PFA");
    sum.columns = [{ width: 32 }, { width: 10 }, { width: 16 }];
    sum.addRow(["PFA", "Staff", "Amount"]);
    header(sum);
    const pfas = [...byPfa.keys()].sort((a, b) => (a ? (b ? a.localeCompare(b) : -1) : 1));
    for (const p of pfas) sum.addRow([p || "No PFA recorded", byPfa.get(p)!.length, money(byPfa.get(p)!.reduce((t, r) => t + r.pension + r.employerPension, 0))]);
    sum.getColumn(3).numFmt = MONEY;
    scheduleSheet(wb, "All staff", cols, list.map(line));
    const used = new Set(["by pfa", "all staff", "about this file"]);
    for (const p of pfas) scheduleSheet(wb, tabName(p || "No PFA", used), cols, byPfa.get(p)!.map(line));
    total = list.reduce((t, r) => t + r.pension + r.employerPension, 0);
  }
  const missing = list.filter((r) => (kind === "paye" ? !r.taxId : kind === "nhf" ? !r.nhfNumber : !r.pensionPin || !r.pfa)).length;
  aboutSheet(wb, `${REMIT_LABEL[kind]} schedule: ${month}`, [
    ["School", info.schoolName],
    ["Month", month],
    ["Pay day", run.payDate],
    ["Pay to", REMIT_TO[kind]],
    ["Staff", String(list.length)],
    ["Total", `NGN ${money(total).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`],
    ["Downloaded by", info.downloadedBy],
    ["Downloaded on", info.downloadedOn],
    ["", ""],
    ...(missing ? ([["Missing IDs", `${missing} staff have no ${kind === "paye" ? "tax ID" : kind === "nhf" ? "NHF number" : "RSA PIN or PFA"} (marked MISSING). Add it under Staff pay.`]] as [string, string][]) : []),
    ["Please note", "Contains staff tax and pension IDs. Share it only with the office you're paying."],
    ["", "IDs are as they are in each person's pay details today."],
  ]);
  return wb.xlsx.writeBuffer();
}

type YearRow = RemitRow & { months: string[] };

/** A year's totals per person: for the annual PAYE return. */
export async function yearWorkbook(year: number, rows: YearRow[], periods: string[], info: Info) {
  const wb = await workbook();
  scheduleSheet(
    wb,
    `${year} totals`,
    [["S/N", 6], ["Staff", 30], ["Tax ID (TIN)", 18], ["RSA PIN", 20], ["PFA", 24], ["NHF number", 16], ["Months paid", 11], ["Gross pay", 15, true], ["PAYE", 14, true], ["Pension (staff)", 14, true], ["Pension (school)", 14, true], ["NHF", 12, true]],
    rows.map((r) => [r.name, idOr(r.taxId), r.pensionPin, r.pfa, r.nhfNumber, String(r.months.length), r.gross, r.paye, r.pension, r.employerPension, r.nhf])
  );
  aboutSheet(wb, `${year} PAYE and pension summary`, [
    ["School", info.schoolName],
    ["Year", String(year)],
    ["Months included", periods.map(periodLabel).join(", ")],
    ["Staff", String(rows.length)],
    ["Downloaded by", info.downloadedBy],
    ["Downloaded on", info.downloadedOn],
    ["", ""],
    ["Please note", "Approved payroll only. Use it for the employer's annual PAYE return to the State Internal Revenue Service (usually due by 31 January)."],
    ["", "Contains staff tax and pension IDs. Share it only with the office you're filing with."],
  ]);
  return wb.xlsx.writeBuffer();
}

/** Saves a file from the browser. */
export function saveFile(data: BlobPart, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
export const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
