import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

// Let Node's TypeScript support follow "./x" imports to "./x.ts" (the app's bundler does this itself)
register(
  "data:text/javascript," +
    encodeURIComponent(
      "export async function resolve(s, c, n) { try { return await n(s, c); } catch (e) { if (/^\\.\\.?\\//.test(s) && !/\\.[cm]?[jt]s$/.test(s)) return n(s + '.ts', c); throw e; } }"
    ),
  import.meta.url
);

const P = await import("../src/utils/payroll.ts");
const A = await import("../src/utils/pushAlerts.ts");
const U = await import("../src/utils/push.ts");
const F = await import("../src/utils/payslipPdf.ts");

const doc = (over = {}) => ({
  itemId: "i1",
  runId: "r1",
  period: "2026-06",
  periodLabel: "June 2026",
  payDate: "2026-06-25",
  status: "approved",
  school: { name: "Holy Kids School", location: "Lagos", phone: "", email: "" },
  person: { name: "Tolu Ade", role: "teacher", gradeName: "Teacher Grade 2" },
  payslip: P.monthlyPayslip(
    { basic: 150_000, allowances: [{ name: "Housing", kind: "housing", amount: 40_000 }], bonuses: [{ name: "Exam bonus", amount: 20_000 }], unpaidDays: 1, workingDays: 22, oneOffDeductions: [{ name: "Advance", amount: 5_000 }] },
    { payDay: 25, paye: { enabled: true, minimumWage: 70_000 }, pension: { enabled: true, employeeRate: 8, employerRate: 10 }, nhf: { enabled: false, rate: 2.5 } }
  ),
  bank: { name: "Zenith Bank", accountLast4: "7890", accountName: "Tolu Ade" },
  ids: { taxIdLast4: "0001", pensionPinLast4: "4321", pfa: "Stanbic IBTC Pension" },
  ytd: { months: 6, gross: 1_200_000, paye: 90_000, pension: 91_200, net: 1_000_000 },
  note: "",
  ...over,
});

test("payslip alert: the month, never an amount or a name", () => {
  const t = A.payslipReadyText("June 2026");
  assert.equal(t.title, "Your payslip is ready");
  assert.match(t.body, /June 2026 payslip is ready/);
  const u = A.payslipReadyText("June 2026", true);
  assert.equal(u.title, "Payslip updated");
  for (const s of [t.title, t.body, u.title, u.body]) {
    assert.ok(!/₦|NGN|\d{3}/.test(s.replace("2026", "")), `no amounts: ${s}`);
  }
});

test("payslip alerts are a choice for staff roles, on unless turned off", () => {
  for (const role of ["teacher", "learning-specialist", "school-leader", "bursar"]) {
    assert.ok(U.alertsForRole(role).some((a) => a.key === "payslips"), role);
    assert.equal(U.wantsPush({}, role, "payslips"), true);
  }
  assert.equal(U.wantsPush({ alerts: { payslips: false } }, "teacher", "payslips"), false);
  for (const role of ["parent", "admin"]) assert.ok(!U.alertsForRole(role).some((a) => a.key === "payslips"), role);
});

test("PDF amounts: NGN (the PDF font has no ₦), two decimals, minus for unpaid days", () => {
  assert.equal(F.pdfMoney(190000), "NGN 190,000.00");
  assert.equal(F.pdfMoney(8260.87, true), "-NGN 8,260.87");
  assert.equal(F.pdfMoney(0, true), "NGN 0.00");
});

test("payslip contents: earnings, deductions, masked IDs, year to date", () => {
  const s = F.payslipSections(doc());
  assert.equal(s.title, "Payslip: June 2026");
  const earn = Object.fromEntries(s.earnings);
  assert.equal(earn["Basic pay"], "NGN 150,000.00");
  assert.equal(earn["Housing"], "NGN 40,000.00");
  assert.equal(earn["Exam bonus"], "NGN 20,000.00");
  assert.match(earn["Unpaid days (1)"], /^-NGN 8,636\.36$/);
  const ded = Object.fromEntries(s.deductions);
  assert.ok(ded["Pension (staff share)"] && ded["PAYE income tax"] && ded["Advance"] === "NGN 5,000.00");
  assert.ok(!("National Housing Fund" in ded), "NHF is off");
  const det = Object.fromEntries(s.details);
  assert.equal(det["Paid to"], "Zenith Bank ending 7890");
  assert.equal(det["Tax ID"], "ending 0001");
  assert.equal(det["Pension PIN"], "ending 4321 (Stanbic IBTC Pension)");
  assert.equal(det["Role"], "Teacher · Teacher Grade 2");
  assert.match(s.employer, /school also paid NGN/);
  assert.equal(s.ytd.length, 4);
  assert.equal(s.draft, false);
  assert.equal(s.net, F.pdfMoney(doc().payslip.net));
});

test("a draft payslip says so; no year to date or bank lines when there are none", () => {
  const s = F.payslipSections(doc({ status: "draft", ytd: { months: 0, gross: 0, paye: 0, pension: 0, net: 0 }, bank: { name: "", accountLast4: "", accountName: "" }, ids: { taxIdLast4: "", pensionPinLast4: "", pfa: "" } }));
  assert.equal(s.draft, true);
  assert.deepEqual(s.ytd, []);
  const det = Object.fromEntries(s.details);
  assert.ok(!("Paid to" in det) && !("Tax ID" in det) && !("Pension PIN" in det));
});

test("PDF file names", () => {
  assert.equal(F.payslipFileName([doc()]), "Payslip-Tolu-Ade-2026-06.pdf");
  assert.equal(F.payslipFileName([doc(), doc()]), "Payslips-Holy-Kids-School-2026-06.pdf");
});
