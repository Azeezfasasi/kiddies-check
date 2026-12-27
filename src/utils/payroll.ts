/**
 * Staff payroll: the pay calculation, shared by the server and the dashboard.
 *
 * KiddiesCheck works out pay and keeps the records; it never moves money. Schools pay staff
 * through their own bank.
 *
 * Nigerian rules used (Nigeria Tax Act 2025, in force from 1 January 2026; Pension Reform Act 2014;
 * National Housing Fund Act). Every deduction is optional and switched on by the school:
 *   - Pension: 8% from the staff member and 10% from the school, on basic + housing + transport.
 *   - NHF: 2.5% of basic pay.
 *   - PAYE: yearly bands on taxable pay (gross − pension − NHF − rent relief), paid monthly.
 *     Rent relief is 20% of yearly rent, up to ₦500,000. Staff earning the national minimum wage
 *     (₦70,000 a month) or less pay no PAYE.
 * Schools should confirm the rates with their accountant; the settings let them change them.
 */

export const PAYE_BANDS: { upTo: number; rate: number }[] = [
  { upTo: 800_000, rate: 0 },
  { upTo: 3_000_000, rate: 0.15 },
  { upTo: 12_000_000, rate: 0.18 },
  { upTo: 25_000_000, rate: 0.21 },
  { upTo: 50_000_000, rate: 0.23 },
  { upTo: Infinity, rate: 0.25 },
];
export const RENT_RELIEF_RATE = 0.2;
export const RENT_RELIEF_CAP = 500_000;

export const ALLOWANCE_KINDS = ["housing", "transport", "other"] as const;
export type AllowanceKind = (typeof ALLOWANCE_KINDS)[number];
export const ALLOWANCE_LABEL: Record<AllowanceKind, string> = { housing: "Housing", transport: "Transport", other: "Other" };

export type PayLine = { name: string; amount: number };
export type Allowance = PayLine & { kind: AllowanceKind };

export type PayrollSettings = {
  payDay: number;
  paye: { enabled: boolean; minimumWage: number };
  pension: { enabled: boolean; employeeRate: number; employerRate: number };
  nhf: { enabled: boolean; rate: number };
};

export const DEFAULT_PAYROLL_SETTINGS: PayrollSettings = {
  payDay: 25,
  paye: { enabled: false, minimumWage: 70_000 },
  pension: { enabled: false, employeeRate: 8, employerRate: 10 },
  nhf: { enabled: false, rate: 2.5 },
};

export type PayGrade = { id: string; name: string; basic: number; allowances: Allowance[] };

/** One person's pay set-up. With a grade, basic pay and the grade's allowances come from it. */
export type StaffPayInput = {
  grade?: PayGrade | null;
  basic?: number;
  allowances?: Allowance[];
  deductions?: PayLine[];
  annualRent?: number;
  /** The school's deductions apply unless switched off for this person (e.g. a contract staff member). */
  paye?: boolean;
  pension?: boolean;
  nhf?: boolean;
  /** One month only (pay runs): taxable bonuses, deductions taken after tax, and unpaid days. */
  bonuses?: PayLine[];
  oneOffDeductions?: PayLine[];
  unpaidDays?: number;
  /** School days in the month, to price an unpaid day. */
  workingDays?: number;
};

export type Payslip = {
  basic: number;
  allowances: Allowance[];
  gross: number;
  pension: number;
  employerPension: number;
  nhf: number;
  paye: number;
  /** One month only */
  bonuses: PayLine[];
  unpaidDays: number;
  unpaidDeduction: number;
  oneOffDeductions: PayLine[];
  otherDeductions: PayLine[];
  totalDeductions: number;
  net: number;
  /** The school's cost: gross pay plus its pension share. */
  employerCost: number;
};

export const money = (v: unknown) => {
  const n = Number(v);
  // "|| 0" turns -0 into 0, so nothing ever shows as ₦-0
  return Number.isFinite(n) ? Math.round(n * 100) / 100 || 0 : 0;
};
const sum = (lines: PayLine[]) => money(lines.reduce((t, l) => t + money(l.amount), 0));

/** Tax on a year's taxable pay, band by band. */
export function annualPaye(taxable: number) {
  let tax = 0;
  let from = 0;
  for (const b of PAYE_BANDS) {
    if (taxable <= from) break;
    tax += (Math.min(taxable, b.upTo) - from) * b.rate;
    from = b.upTo;
  }
  return money(tax);
}

export const rentRelief = (annualRent: number) => money(Math.min(RENT_RELIEF_CAP, Math.max(0, money(annualRent)) * RENT_RELIEF_RATE));

/** A month's pay for one person. */
const cleanLines = (lines?: PayLine[]) => (lines || []).filter((l) => money(l.amount) > 0).map((l) => ({ name: l.name, amount: money(l.amount) }));

/**
 * A month's pay for one person.
 * Unpaid days take that share of the month's regular pay (and of pension and NHF) off. A bonus is
 * taxed at the margin: the extra tax it adds to the year's regular pay, all in the month it's paid.
 * One-off deductions (an advance repayment, a fine) come off after tax.
 */
export function monthlyPayslip(p: StaffPayInput, s: PayrollSettings = DEFAULT_PAYROLL_SETTINGS): Payslip {
  const basic = money(p.grade ? p.grade.basic : p.basic);
  const allowances = [...(p.grade?.allowances || []), ...(p.allowances || [])].filter((a) => money(a.amount) > 0).map((a) => ({ ...a, amount: money(a.amount) }));
  const regular = money(basic + sum(allowances));

  const workingDays = Math.max(0, Math.floor(Number(p.workingDays) || 0));
  const unpaidDays = workingDays ? Math.min(workingDays, Math.max(0, Number(p.unpaidDays) || 0)) : 0;
  const share = workingDays ? 1 - unpaidDays / workingDays : 1;
  const unpaidDeduction = money(regular * (1 - share));
  const bonuses = cleanLines(p.bonuses);
  const bonusTotal = sum(bonuses);
  const gross = money(regular - unpaidDeduction + bonusTotal);

  const pensionable = (basic + sum(allowances.filter((a) => a.kind === "housing" || a.kind === "transport"))) * share;
  const pensionOn = s.pension.enabled && p.pension !== false;
  const pension = pensionOn ? money((pensionable * s.pension.employeeRate) / 100) : 0;
  const employerPension = pensionOn ? money((pensionable * s.pension.employerRate) / 100) : 0;
  const nhf = s.nhf.enabled && p.nhf !== false ? money((basic * share * s.nhf.rate) / 100) : 0;

  let paye = 0;
  if (s.paye.enabled && p.paye !== false && gross > s.paye.minimumWage) {
    const yearly = Math.max(0, (regular - unpaidDeduction) * 12 - (pension + nhf) * 12 - rentRelief(p.annualRent || 0));
    const bonusTax = bonusTotal > 0 ? annualPaye(yearly + bonusTotal) - annualPaye(yearly) : 0;
    paye = money(annualPaye(yearly) / 12 + bonusTax);
  }

  const otherDeductions = cleanLines(p.deductions);
  const oneOffDeductions = cleanLines(p.oneOffDeductions);
  const totalDeductions = money(pension + nhf + paye + sum(otherDeductions) + sum(oneOffDeductions));
  return {
    basic,
    allowances,
    gross,
    pension,
    employerPension,
    nhf,
    paye,
    bonuses,
    unpaidDays,
    unpaidDeduction,
    oneOffDeductions,
    otherDeductions,
    totalDeductions,
    net: money(gross - totalDeductions),
    employerCost: money(gross + employerPension),
  };
}

// ---- Pay runs -------------------------------------------------------------------------------

export const PAY_RUN_STATUSES = ["draft", "approved"] as const;
export type PayRunStatus = (typeof PAY_RUN_STATUSES)[number];

/** "2026-06" */
export const isPeriod = (v: unknown): v is string => typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
export const periodLabel = (period: string) => {
  if (!isPeriod(period)) return period;
  const [y, m] = period.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
};
export const addMonths = (period: string, n: number) => {
  const [y, m] = period.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 15));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};
/** School days in a month (0 = Sunday … 6 = Saturday). */
export function workingDaysIn(period: string, schoolDays: number[] = [1, 2, 3, 4, 5]) {
  const [y, m] = period.split("-").map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  let n = 0;
  for (let d = 1; d <= days; d++) if (schoolDays.includes(new Date(Date.UTC(y, m - 1, d)).getUTCDay())) n++;
  return n;
}

/** "₦25,000" or "₦46,487.50": kobo always as two digits. */
export const naira = (v: number) => {
  const n = money(v);
  const d = Number.isInteger(n) ? 0 : 2;
  return `₦${n.toLocaleString("en-NG", { minimumFractionDigits: d, maximumFractionDigits: d })}`;
};

/** "•••• 6789": account numbers are never shown in full. */
export const maskAccount = (last4?: string | null) => (last4 ? `•••• ${last4}` : "");
export const isNuban = (v: unknown) => typeof v === "string" && /^\d{10}$/.test(v);

/** Banks for the picker; schools can type another. */
export const NIGERIAN_BANKS = [
  "Access Bank", "Citibank", "Ecobank", "Fidelity Bank", "First Bank", "FCMB", "Globus Bank", "GTBank", "Heritage Bank",
  "Jaiz Bank", "Keystone Bank", "Kuda", "Moniepoint", "OPay", "PalmPay", "Parallex Bank", "Polaris Bank", "Providus Bank",
  "Stanbic IBTC", "Standard Chartered", "Sterling Bank", "SunTrust Bank", "Titan Trust Bank", "Union Bank", "UBA",
  "Unity Bank", "Wema Bank", "Zenith Bank",
];

/** A payslip as a document (see src/app/server/lib/payslips.ts). Never a full account number or ID. */
export type PayslipDocument = {
  itemId: string;
  runId: string;
  period: string;
  periodLabel: string;
  payDate: string;
  status: "approved" | "draft";
  school: { name: string; location: string; phone: string; email: string };
  person: { name: string; role: string; gradeName: string };
  payslip: Payslip;
  bank: { name: string; accountLast4: string; accountName: string };
  ids: { taxIdLast4: string; pensionPinLast4: string; pfa: string };
  ytd: { months: number; gross: number; paye: number; pension: number; net: number };
  note: string;
};

/**
 * CBN bank codes for the bank payment file, for the commercial banks in the picker. Mobile banks,
 * microfinance banks and banks a school typed in are left blank: the school's bank fills them in.
 */
export const BANK_CODES: Record<string, string> = {
  "Access Bank": "044", Citibank: "023", Ecobank: "050", "Fidelity Bank": "070", "First Bank": "011", FCMB: "214",
  "Globus Bank": "103", GTBank: "058", "Heritage Bank": "030", "Jaiz Bank": "301", "Keystone Bank": "082",
  "Polaris Bank": "076", "Providus Bank": "101", "Stanbic IBTC": "221", "Standard Chartered": "068", "Sterling Bank": "232",
  "SunTrust Bank": "100", "Titan Trust Bank": "102", "Union Bank": "032", UBA: "033", "Unity Bank": "215", "Wema Bank": "035",
  "Zenith Bank": "057",
};
export const bankCodeOf = (name?: string | null) => BANK_CODES[String(name || "").trim()] || "";

/** One line of the bank payment file (the only place a full account number leaves the server). */
export type BankRow = { name: string; accountName: string; accountNumber: string; bankName: string; bankCode: string; amount: number; retry: boolean };

// ---- Remittances: paying PAYE, pension and NHF over --------------------------------------------

export const REMIT_KINDS = ["paye", "pension", "nhf"] as const;
export type RemitKind = (typeof REMIT_KINDS)[number];
export const REMIT_LABEL: Record<RemitKind, string> = { paye: "PAYE", pension: "Pension", nhf: "NHF" };
export const REMIT_TO: Record<RemitKind, string> = {
  paye: "the State Internal Revenue Service",
  pension: "each staff member's pension fund administrator (PFA)",
  nhf: "the Federal Mortgage Bank of Nigeria (FMBN)",
};

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const dayOf = (s: string) => new Date(`${s}T12:00:00Z`);

/** n working days (Monday to Friday) after a date. Public holidays aren't counted out. */
export function addWorkingDays(date: string, n: number) {
  const d = dayOf(date);
  let left = n;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const w = d.getUTCDay();
    if (w !== 0 && w !== 6) left--;
  }
  return ymd(d);
}

/**
 * When each is usually due, for a month paid on payDate (YYYY-MM-DD):
 * PAYE by the 10th of the next month; pension within 7 working days of paying salaries;
 * NHF within a month of the deduction.
 */
export function remitDueDates(period: string, payDate: string) {
  const pay = /^\d{4}-\d{2}-\d{2}$/.test(payDate) ? payDate : `${period}-28`;
  const next = addMonths(period, 1);
  const [y, m] = next.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const nhfDay = Math.min(Number(pay.slice(8, 10)), lastDay);
  return { paye: `${next}-10`, pension: addWorkingDays(pay, 7), nhf: `${next}-${String(nhfDay).padStart(2, "0")}` };
}

/** One person's line in a remittance schedule (full IDs: for payroll managers only). */
export type RemitRow = {
  name: string;
  taxId: string;
  pensionPin: string;
  pfa: string;
  nhfNumber: string;
  basic: number;
  gross: number;
  paye: number;
  pension: number;
  employerPension: number;
  nhf: number;
};

// ---- Loans and the 13th month ------------------------------------------------------------------

/** What's still owed on a loan, leaving out what one payroll took (so a draft can be recalculated). */
export const loanBalance = (l: { amount: number; repayments?: { run: unknown; amount: number }[] }, exceptRun?: unknown) =>
  money(l.amount - (l.repayments || []).filter((r) => exceptRun === undefined || String(r.run) !== String(exceptRun)).reduce((t, r) => t + r.amount, 0));

/** "Loan: Rent loan" / "Advance: Salary advance", as it shows on the payslip. */
export const loanLineName = (l: { kind: string; name: string }) => `${l.kind === "advance" ? "Advance" : "Loan"}: ${l.name}`.slice(0, 60);

/** The share of a 13th month someone is owed for a year: all of it, or from the month they started. */
export function thirteenthShare(startDate: string, year: number) {
  if (!/^\d{4}-\d{2}/.test(startDate || "")) return 1;
  const y = Number(startDate.slice(0, 4));
  if (y < year) return 1;
  if (y > year) return 0;
  return (12 - Number(startDate.slice(5, 7)) + 1) / 12;
}

export type DaySignIn = { day: string; status: string; awayReason?: string };
/**
 * Unpaid days suggested from staff sign-in, for one person: days the school was open (somebody
 * signed in) when they didn't sign in, plus days away for an "other" reason. Sick, leave and
 * official days don't count, nor days before their start date.
 */
export function suggestUnpaidDays(openDays: Iterable<string>, mine: DaySignIn[], startDate: string, workingDays: number) {
  const byDay = new Map(mine.map((r) => [r.day, r]));
  let absent = 0;
  let awayOther = 0;
  for (const d of openDays) {
    if (startDate && d < startDate) continue;
    const r = byDay.get(d);
    if (!r) absent++;
    else if (r.status === "away" && r.awayReason === "other") awayOther++;
  }
  return { absent, awayOther, days: Math.min(workingDays, absent + awayOther) };
}
