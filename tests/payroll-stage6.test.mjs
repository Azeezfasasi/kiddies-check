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
const S = { payDay: 25, paye: { enabled: true, minimumWage: 70_000 }, pension: { enabled: true, employeeRate: 8, employerRate: 10 }, nhf: { enabled: false, rate: 2.5 } };

test("loan balance: amount less repayments, optionally leaving one payroll out", () => {
  const loan = { amount: 100_000, repayments: [{ run: "r1", amount: 30_000 }, { run: "r2", amount: 30_000 }] };
  assert.equal(P.loanBalance(loan), 40_000);
  assert.equal(P.loanBalance(loan, "r2"), 70_000);
  assert.equal(P.loanBalance({ amount: 50_000 }), 50_000);
  assert.equal(P.loanBalance({ amount: 0.3, repayments: [{ run: "a", amount: 0.1 }, { run: "b", amount: 0.2 }] }), 0, "no float leftovers");
});

test("loan line names", () => {
  assert.equal(P.loanLineName({ kind: "loan", name: "Rent loan" }), "Loan: Rent loan");
  assert.equal(P.loanLineName({ kind: "advance", name: "Salary advance" }), "Advance: Salary advance");
  assert.ok(P.loanLineName({ kind: "loan", name: "x".repeat(80) }).length <= 60);
});

test("loan repayments come off after tax", () => {
  const base = { basic: 150_000, workingDays: 22 };
  const without = P.monthlyPayslip(base, S);
  const withLoan = P.monthlyPayslip({ ...base, oneOffDeductions: [{ name: "Loan: Rent loan", amount: 20_000 }] }, S);
  assert.equal(withLoan.paye, without.paye, "PAYE unchanged");
  assert.equal(withLoan.net, P.money(without.net - 20_000));
});

test("13th month share: full, pro-rated from the start month, or nothing", () => {
  assert.equal(P.thirteenthShare("", 2026), 1);
  assert.equal(P.thirteenthShare("2024-03-01", 2026), 1);
  assert.equal(P.thirteenthShare("2026-07-15", 2026), 0.5);
  assert.equal(P.thirteenthShare("2026-01-10", 2026), 1);
  assert.equal(P.thirteenthShare("2026-12-01", 2026), 1 / 12);
  assert.equal(P.thirteenthShare("2027-01-05", 2026), 0);
});

test("13th month is taxed as a bonus, at the margin", () => {
  const base = { basic: 150_000, workingDays: 22 };
  const plain = P.monthlyPayslip(base, S);
  const with13 = P.monthlyPayslip({ ...base, bonuses: [{ name: "13th month", amount: 150_000 }] }, S);
  assert.equal(with13.gross, plain.gross + 150_000);
  assert.ok(with13.paye > plain.paye);
  assert.equal(with13.pension, plain.pension, "no pension on a bonus");
});

test("sign-in suggestions: no sign-in and 'other' count; sick, leave, official and pre-start days don't", () => {
  const open = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-07", "2026-12-08"];
  const mine = [
    { day: "2026-12-01", status: "present" },
    { day: "2026-12-02", status: "late" },
    { day: "2026-12-03", status: "away", awayReason: "sick" },
    { day: "2026-12-04", status: "away", awayReason: "other" },
    { day: "2026-12-07", status: "away", awayReason: "leave" },
  ];
  assert.deepEqual(P.suggestUnpaidDays(open, mine, "", 22), { absent: 1, awayOther: 1, days: 2 });
  assert.deepEqual(P.suggestUnpaidDays(open, [], "2026-12-07", 22), { absent: 2, awayOther: 0, days: 2 }, "only from their start date");
  assert.equal(P.suggestUnpaidDays(open, [], "", 3).days, 3, "never more than the month's school days");
  assert.equal(P.suggestUnpaidDays([], [], "", 22).days, 0);
});
