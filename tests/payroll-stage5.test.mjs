import { test } from "node:test";
import assert from "node:assert/strict";
import { register, createRequire } from "node:module";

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
const info = { schoolName: "Holy Kids School", downloadedBy: "Ada Leader", downloadedOn: "27/12/2026" };
const load = async (buf) => { const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf); return wb; };
const text = (wb) => wb.worksheets.map((w) => w.getSheetValues().flat().join(" ")).join(" ");

test("working days skip weekends", () => {
  assert.equal(P.addWorkingDays("2026-12-25", 1), "2026-12-28"); // Fri → Mon
  assert.equal(P.addWorkingDays("2026-12-25", 7), "2027-01-05");
  assert.equal(P.addWorkingDays("2026-12-26", 1), "2026-12-28"); // Sat → Mon
});

test("due dates: PAYE 10th of next month, pension 7 working days, NHF a month on", () => {
  assert.deepEqual(P.remitDueDates("2026-12", "2026-12-25"), { paye: "2027-01-10", pension: "2027-01-05", nhf: "2027-01-25" });
  assert.equal(P.remitDueDates("2027-01", "2027-01-31").nhf, "2027-02-28", "clamped to the month's last day");
  assert.equal(P.remitDueDates("2026-06", "").paye, "2026-07-10", "no pay day still gives dates");
});

const rows = [
  { name: "Tolu Ade", taxId: "12345678-0001", pensionPin: "PEN100000004321", pfa: "Stanbic IBTC Pension", nhfNumber: "NHF0001", basic: 150000, gross: 190000, paye: 12000, pension: 15200, employerPension: 19000, nhf: 3750 },
  { name: "Bola Ola", taxId: "", pensionPin: "PEN200000000002", pfa: "ARM Pension", nhfNumber: "", basic: 90000, gross: 90000, paye: 2000, pension: 7200, employerPension: 9000, nhf: 2250 },
  { name: "Chi Eze", taxId: "", pensionPin: "", pfa: "", nhfNumber: "", basic: 60000, gross: 60000, paye: 0, pension: 0, employerPension: 0, nhf: 0 },
];

test("schedules only list people with something to pay", () => {
  assert.deepEqual(F.remitRowsFor("paye", rows).map((r) => r.name), ["Tolu Ade", "Bola Ola"]);
  assert.equal(F.remitRowsFor("pension", rows).length, 2);
  assert.equal(F.remitRowsFor("nhf", rows).length, 2);
});

test("tab names Excel accepts", () => {
  const used = new Set();
  assert.equal(F.tabName("Stanbic IBTC Pension", used), "Stanbic IBTC Pension");
  assert.equal(F.tabName("stanbic ibtc pension", used), "stanbic ibtc pension (2)");
  assert.equal(F.tabName("A/B: [Pension]*?", used), "A B   Pension");
  assert.ok(F.tabName("x".repeat(60), used).length <= 31);
  assert.equal(F.tabName("", used), "Unknown PFA");
});

test("PAYE schedule: TINs, total, missing marked", async () => {
  const wb = await load(await F.remitWorkbook("paye", rows, { period: "2026-12", payDate: "2026-12-25" }, info));
  const ws = wb.getWorksheet("PAYE");
  assert.equal(ws.rowCount, 4, "header + 2 + total");
  assert.equal(ws.getCell("C2").value, "12345678-0001");
  assert.equal(ws.getCell("C3").value, "MISSING");
  assert.equal(ws.getCell("E4").value, 14000);
  assert.equal(F.remitFileName("paye", "Holy Kids School", "2026-12"), "PAYE-schedule-Holy-Kids-School-2026-12.xlsx");
  assert.match(text(wb), /State Internal Revenue Service/);
  assert.match(text(wb), /1 staff have no tax ID/);
});

test("pension schedule: a tab per PFA with its own total, and a PFA summary", async () => {
  const wb = await load(await F.remitWorkbook("pension", rows, { period: "2026-12", payDate: "2026-12-25" }, info));
  assert.deepEqual(wb.worksheets.map((w) => w.name), ["By PFA", "All staff", "ARM Pension", "Stanbic IBTC Pension", "About this file"]);
  const by = wb.getWorksheet("By PFA");
  assert.equal(by.getCell("A2").value, "ARM Pension");
  assert.equal(by.getCell("C2").value, 16200);
  assert.equal(wb.getWorksheet("Stanbic IBTC Pension").getCell("G3").value, 34200);
  assert.equal(wb.getWorksheet("All staff").getCell("G4").value, 50400);
});

test("NHF schedule and year summary", async () => {
  const nhf = await load(await F.remitWorkbook("nhf", rows, { period: "2026-12", payDate: "2026-12-25" }, info));
  assert.equal(nhf.getWorksheet("NHF").getCell("E4").value, 6000);
  const yr = rows.map((r) => ({ ...r, months: ["2026-11", "2026-12"] }));
  const wb = await load(await F.yearWorkbook(2026, yr, ["2026-11", "2026-12"], info));
  const ws = wb.getWorksheet("2026 totals");
  assert.equal(ws.rowCount, 5);
  assert.equal(ws.getCell("G2").value, "2");
  assert.equal(ws.getCell("I5").value, 14000);
  assert.match(text(wb), /November 2026, December 2026/);
  assert.equal(F.yearFileName("Holy Kids School", 2026), "Yearly-PAYE-pension-Holy-Kids-School-2026.xlsx");
});
