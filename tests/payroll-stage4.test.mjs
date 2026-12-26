import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { createRequire } from "node:module";

// Let Node's TypeScript support follow "./x" imports to "./x.ts" (the app's bundler does this itself)
register(
  "data:text/javascript," +
    encodeURIComponent(
      "export async function resolve(s, c, n) { try { return await n(s, c); } catch (e) { if (/^\\.\\.?\\//.test(s) && !/\\.[cm]?[jt]s$/.test(s)) return n(s + '.ts', c); throw e; } }"
    ),
  import.meta.url
);

const P = await import("../src/utils/payroll.ts");
const F = await import("../src/utils/payrollFiles.ts");
const ExcelJS = createRequire(import.meta.url)("exceljs");

const rows = [
  { name: "Tolu Ade", accountName: "ADE TOLU", accountNumber: "0123456789", bankName: "Zenith Bank", bankCode: "057", amount: 169120.5, retry: false },
  { name: "=Hack", accountName: '=HYPERLINK("x"), "Bob"', accountNumber: "0000000001", bankName: "Kuda", bankCode: "", amount: 50000, retry: true },
];
const info = { schoolName: "Holy Kids School", downloadedBy: "Ada Leader", downloadedOn: "26/12/2026" };

test("bank codes: commercial banks only, blank for the rest", () => {
  assert.equal(P.bankCodeOf("Zenith Bank"), "057");
  assert.equal(P.bankCodeOf(" GTBank "), "058");
  assert.equal(P.bankCodeOf("Kuda"), "");
  assert.equal(P.bankCodeOf("My Own Bank"), "");
  assert.equal(P.bankCodeOf(undefined), "");
  for (const b of Object.keys(P.BANK_CODES)) assert.ok(P.NIGERIAN_BANKS.includes(b), b);
});

test("narration and file names", () => {
  assert.equal(F.salaryNarration("2026-12"), "Salary Dec 2026");
  assert.equal(F.bankFileName("Holy Kids School", "2026-12", "csv"), "Bank-payment-Holy-Kids-School-2026-12.csv");
  assert.equal(F.payrollFileName("St. Mary's / Ikeja", "2026-01"), "Payroll-St-Mary-s-Ikeja-2026-01.xlsx");
});

test("bank CSV: leading zeros kept, two decimals, formulas defused, quotes escaped", () => {
  const csv = F.bankCsv(rows, "2026-12");
  const lines = csv.trim().split("\r\n");
  assert.equal(lines[0], "Beneficiary name,Account number,Bank,Bank code,Amount,Narration");
  assert.equal(lines[1], "ADE TOLU,0123456789,Zenith Bank,057,169120.50,Salary Dec 2026");
  assert.equal(lines[2], `"'=HYPERLINK(""x""), ""Bob""",0000000001,Kuda,,50000.00,Salary Dec 2026`);
  assert.equal(lines.length, 3, "no total row");
  assert.equal(F.csvCell("+234"), "'+234");
  assert.equal(F.csvCell(-5), "-5", "numbers are left alone");
});

test("bank Excel: account numbers as text, no total row, skipped list, warning", async () => {
  const buf = await F.bankWorkbook(rows, [{ name: "No Bank", reason: "No bank account" }], { period: "2026-12", payDate: "2026-12-25" }, info);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const ws = wb.getWorksheet("Bank payment");
  assert.equal(ws.rowCount, 3);
  assert.equal(ws.getCell("B2").value, "0123456789");
  assert.equal(ws.getCell("B3").value, "0000000001");
  assert.equal(ws.getCell("E2").value, 169120.5);
  assert.equal(wb.getWorksheet("Not in this file").getCell("A2").value, "No Bank");
  const about = wb.getWorksheet("About this file");
  const text = about.getSheetValues().flat().join(" ");
  assert.match(text, /full bank account numbers/);
  assert.match(text, /1 paid again after a failed payment/);
  assert.match(text, /219,120\.50/);
});

const slip = P.monthlyPayslip(
  { basic: 150_000, allowances: [{ name: "Housing", kind: "housing", amount: 40_000 }], bonuses: [{ name: "Bonus", amount: 20_000 }], unpaidDays: 1, workingDays: 22, deductions: [{ name: "Coop", amount: 2_000 }], oneOffDeductions: [{ name: "Advance", amount: 5_000 }] },
  { payDay: 25, paye: { enabled: true, minimumWage: 70_000 }, pension: { enabled: true, employeeRate: 8, employerRate: 10 }, nhf: { enabled: true, rate: 2.5 } }
);
const item = (over = {}) => ({ name: "Tolu Ade", role: "teacher", gradeName: "Grade 2", included: true, note: "", bank: { name: "Zenith Bank", accountLast4: "6789" }, payslip: slip, payment: { status: "failed", reason: "Wrong account" }, ...over });

test("payroll row adds up to the payslip", () => {
  const r = F.payrollRow(item(), true);
  assert.equal(r[8], slip.gross);
  assert.equal(r[13], slip.totalDeductions);
  assert.equal(r[14], slip.net);
  // gross − PAYE − pension − NHF − other = take-home
  assert.equal(P.money(r[8] - r[9] - r[10] - r[11] - r[12]), slip.net);
  assert.equal(r[12], 7000);
  assert.equal(r[18], "ending 6789");
  assert.equal(r[19], "Failed: Wrong account");
  assert.equal(F.payrollRow(item(), false)[19], "Draft");
  assert.equal(F.payrollRow(item({ bank: { name: "", accountLast4: "" } }), true)[18], "No account");
});

test("payroll Excel: totals, left-out tab, never a full account number", async () => {
  const run = { period: "2026-12", status: "approved", payDate: "2026-12-25", approvedBy: "Ada", approvedAt: "2026-12-20T10:00:00Z", paidAt: null, totals: { gross: slip.gross * 2, net: slip.net * 2, paye: slip.paye * 2, pension: slip.pension * 2, employerPension: slip.employerPension * 2, nhf: slip.nhf * 2, employerCost: slip.employerCost * 2 } };
  const items = [item(), item({ name: "Bola", payment: { status: "paid", reason: "" } }), item({ name: "Left Person", included: false, note: "On leave" })];
  const buf = await F.payrollWorkbook(run, items, info);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const ws = wb.getWorksheet("Payroll");
  assert.equal(ws.rowCount, 4, "header + 2 paid + total");
  assert.equal(ws.getCell("A4").value, "Total");
  assert.equal(ws.getCell("O4").value, P.money(slip.net * 2));
  assert.equal(wb.getWorksheet("Left out this month").getCell("A2").value, "Left Person");
  const all = wb.worksheets.map((w) => w.getSheetValues().flat().join(" ")).join(" ");
  assert.match(all, /Marked paid 1|Marked paid/);
  assert.doesNotMatch(all, /\d{10}/, "no 10-digit number anywhere");
});
