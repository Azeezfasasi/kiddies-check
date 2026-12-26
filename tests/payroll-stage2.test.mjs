import { test } from "node:test";
import assert from "node:assert/strict";

const P = await import("../src/utils/payroll.ts");
const rules = (on = {}) => ({
  payDay: 25,
  paye: { enabled: !!on.paye, minimumWage: 70000 },
  pension: { enabled: !!on.pension, employeeRate: 8, employerRate: 10 },
  nhf: { enabled: !!on.nhf, rate: 2.5 },
});

test("unpaid days take that share of regular pay, pension and NHF off before tax", () => {
  const p = P.monthlyPayslip(
    { basic: 200_000, allowances: [{ name: "Housing", kind: "housing", amount: 50_000 }], unpaidDays: 2, workingDays: 20 },
    rules({ paye: true, pension: true, nhf: true })
  );
  assert.equal(p.unpaidDays, 2);
  assert.equal(p.unpaidDeduction, 25_000);
  assert.equal(p.gross, 225_000);
  assert.equal(p.pension, 18_000);
  assert.equal(p.employerPension, 22_500);
  assert.equal(p.nhf, 4_500);
  // (225,000 − 22,500) × 12 = 2,430,000 → 244,500 a year
  assert.equal(p.paye, 20_375);
  assert.equal(p.net, 182_125);
});

test("a bonus is taxed at the margin, all in the month it's paid; one-off deductions come off after tax", () => {
  const p = P.monthlyPayslip({ basic: 100_000, bonuses: [{ name: "Exam bonus", amount: 100_000 }], oneOffDeductions: [{ name: "Advance", amount: 30_000 }] }, rules({ paye: true }));
  assert.equal(p.gross, 200_000);
  // regular: 1.2m a year → 60,000 (5,000 a month); with the bonus 1.3m → 75,000, so the bonus adds 15,000
  assert.equal(p.paye, 20_000);
  assert.deepEqual(p.oneOffDeductions, [{ name: "Advance", amount: 30_000 }]);
  assert.equal(p.net, 150_000);
});

test("a bonus that crosses into the next band pays the higher rate on the part above", () => {
  const p = P.monthlyPayslip({ basic: 250_000, bonuses: [{ name: "Bonus", amount: 1_000_000 }] }, rules({ paye: true }));
  // 3m a year sits at the top of the 15% band; the whole bonus falls in the 18% band
  assert.equal(p.paye, 27_500 + 180_000);
});

test("unpaid days can't be more than the month's school days", () => {
  const p = P.monthlyPayslip({ basic: 100_000, unpaidDays: 30, workingDays: 20 });
  assert.equal(p.unpaidDays, 20);
  assert.equal(p.gross, 0);
  const none = P.monthlyPayslip({ basic: 100_000, unpaidDays: 3 });
  assert.equal(none.unpaidDeduction, 0, "without the month's school days, unpaid days are ignored");
});

test("big one-off deductions can push take-home below zero (approval is refused then)", () => {
  const p = P.monthlyPayslip({ basic: 50_000, oneOffDeductions: [{ name: "Loan", amount: 80_000 }] });
  assert.equal(p.net, -30_000);
});

test("school days in a month", () => {
  assert.equal(P.workingDaysIn("2026-06"), 22);
  assert.equal(P.workingDaysIn("2026-02"), 20);
  assert.equal(P.workingDaysIn("2026-02", [1, 2, 3, 4, 5, 6]), 24);
  assert.equal(P.workingDaysIn("2026-02", []), 0);
});

test("months: checks, labels and stepping across years", () => {
  assert.ok(P.isPeriod("2026-06"));
  assert.ok(!P.isPeriod("2026-13"));
  assert.ok(!P.isPeriod("2026-6"));
  assert.ok(!P.isPeriod(202606));
  assert.equal(P.periodLabel("2026-06"), "June 2026");
  assert.equal(P.addMonths("2026-12", 1), "2027-01");
  assert.equal(P.addMonths("2026-01", -1), "2025-12");
  assert.equal(P.addMonths("2026-06", -12), "2025-06");
});
