import { test } from "node:test";
import assert from "node:assert/strict";

const P = await import("../src/utils/payroll.ts");
const ALL_ON = {
  payDay: 25,
  paye: { enabled: true, minimumWage: 70000 },
  pension: { enabled: true, employeeRate: 8, employerRate: 10 },
  nhf: { enabled: true, rate: 2.5 },
};

test("PAYE bands (Nigeria Tax Act 2025): first ₦800k free, then 15/18/21/23/25%", () => {
  assert.equal(P.annualPaye(0), 0);
  assert.equal(P.annualPaye(800_000), 0);
  assert.equal(P.annualPaye(1_000_000), 30_000);
  assert.equal(P.annualPaye(3_000_000), 330_000);
  assert.equal(P.annualPaye(12_000_000), 1_950_000);
  assert.equal(P.annualPaye(50_000_000), 10_430_000);
  assert.equal(P.annualPaye(60_000_000), 12_930_000);
});

test("rent relief: 20% of yearly rent, at most ₦500,000", () => {
  assert.equal(P.rentRelief(1_200_000), 240_000);
  assert.equal(P.rentRelief(5_000_000), 500_000);
  assert.equal(P.rentRelief(-5), 0);
});

test("a full payslip: pension on basic + housing + transport, NHF on basic, PAYE after reliefs", () => {
  const p = P.monthlyPayslip(
    {
      basic: 200_000,
      allowances: [
        { name: "Housing", kind: "housing", amount: 50_000 },
        { name: "Transport", kind: "transport", amount: 30_000 },
        { name: "Responsibility", kind: "other", amount: 20_000 },
      ],
      deductions: [{ name: "Cooperative", amount: 10_000 }],
      annualRent: 1_200_000,
    },
    ALL_ON
  );
  assert.equal(p.gross, 300_000);
  assert.equal(p.pension, 22_400);
  assert.equal(p.employerPension, 28_000);
  assert.equal(p.nhf, 5_000);
  // (3,600,000 − 328,800 − 240,000) = 3,031,200 taxable → 335,616 a year
  assert.equal(p.paye, 27_968);
  assert.equal(p.totalDeductions, 65_368);
  assert.equal(p.net, 234_632);
  assert.equal(p.employerCost, 328_000);
});

test("deductions are optional: off by default, and each can be switched off for one person", () => {
  const input = { basic: 150_000, allowances: [{ name: "Housing", kind: "housing", amount: 50_000 }] };
  const plain = P.monthlyPayslip(input);
  assert.equal(plain.totalDeductions, 0);
  assert.equal(plain.net, 200_000);
  const noPension = P.monthlyPayslip({ ...input, pension: false }, ALL_ON);
  assert.equal(noPension.pension, 0);
  assert.equal(noPension.employerPension, 0);
  assert.ok(noPension.nhf > 0 && noPension.paye > 0);
  const contract = P.monthlyPayslip({ ...input, paye: false, pension: false, nhf: false }, ALL_ON);
  assert.equal(contract.net, 200_000);
});

test("no PAYE at or below the minimum wage (₦70,000 a month)", () => {
  assert.equal(P.monthlyPayslip({ basic: 70_000 }, ALL_ON).paye, 0);
  const s = { ...ALL_ON, pension: { ...ALL_ON.pension, enabled: false }, nhf: { ...ALL_ON.nhf, enabled: false } };
  // 70,001 × 12 = 840,012 → 40,012 at 15% = 6,001.80 a year
  assert.equal(P.monthlyPayslip({ basic: 70_001 }, s).paye, 500.15);
});

test("a pay grade sets basic pay and allowances; the person's own allowances add on top", () => {
  const grade = { id: "g1", name: "Teacher Grade 2", basic: 120_000, allowances: [{ name: "Housing", kind: "housing", amount: 30_000 }] };
  const p = P.monthlyPayslip({ grade, basic: 999_999, allowances: [{ name: "Form teacher", kind: "other", amount: 10_000 }] });
  assert.equal(p.basic, 120_000, "the grade's basic pay wins");
  assert.equal(p.gross, 160_000);
  assert.deepEqual(p.allowances.map((a) => a.name), ["Housing", "Form teacher"]);
});

test("empty lines and bad numbers don't break the sums", () => {
  const p = P.monthlyPayslip({ basic: "abc", allowances: [{ name: "", kind: "other", amount: 0 }], deductions: [{ name: "x", amount: NaN }] });
  assert.equal(p.gross, 0);
  assert.equal(p.net, 0);
  assert.deepEqual(p.allowances, []);
  assert.deepEqual(p.otherDeductions, []);
});

test("bank accounts: 10-digit NUBAN only, shown as the last four digits", () => {
  assert.ok(P.isNuban("0123456789"));
  assert.ok(!P.isNuban("012345678"));
  assert.ok(!P.isNuban("01234567890"));
  assert.ok(!P.isNuban("01234abcde"));
  assert.equal(P.maskAccount("6789"), "•••• 6789");
  assert.equal(P.maskAccount(""), "");
});

test("payroll is a School Features switch, on for every school by default", async () => {
  const F = await import("../src/utils/schoolFeatures.ts");
  assert.ok(F.SCHOOL_FEATURE_KEYS.includes("payroll"));
  assert.equal(F.ALL_ON.payroll, "on");
  assert.equal(F.featureForPath("/dashboard/payroll"), "payroll");
});
