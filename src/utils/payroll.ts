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
};

export type Payslip = {
  basic: number;
  allowances: Allowance[];
  gross: number;
  pension: number;
  employerPension: number;
  nhf: number;
  paye: number;
  otherDeductions: PayLine[];
  totalDeductions: number;
  net: number;
  /** The school's cost: gross pay plus its pension share. */
  employerCost: number;
};

export const money = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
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
export function monthlyPayslip(p: StaffPayInput, s: PayrollSettings = DEFAULT_PAYROLL_SETTINGS): Payslip {
  const basic = money(p.grade ? p.grade.basic : p.basic);
  const allowances = [...(p.grade?.allowances || []), ...(p.allowances || [])].filter((a) => money(a.amount) > 0).map((a) => ({ ...a, amount: money(a.amount) }));
  const gross = money(basic + sum(allowances));

  const pensionable = basic + sum(allowances.filter((a) => a.kind === "housing" || a.kind === "transport"));
  const pensionOn = s.pension.enabled && p.pension !== false;
  const pension = pensionOn ? money((pensionable * s.pension.employeeRate) / 100) : 0;
  const employerPension = pensionOn ? money((pensionable * s.pension.employerRate) / 100) : 0;
  const nhf = s.nhf.enabled && p.nhf !== false ? money((basic * s.nhf.rate) / 100) : 0;

  let paye = 0;
  if (s.paye.enabled && p.paye !== false && gross > s.paye.minimumWage) {
    const taxable = Math.max(0, gross * 12 - (pension + nhf) * 12 - rentRelief(p.annualRent || 0));
    paye = money(annualPaye(taxable) / 12);
  }

  const otherDeductions = (p.deductions || []).filter((d) => money(d.amount) > 0).map((d) => ({ name: d.name, amount: money(d.amount) }));
  const totalDeductions = money(pension + nhf + paye + sum(otherDeductions));
  return { basic, allowances, gross, pension, employerPension, nhf, paye, otherDeductions, totalDeductions, net: money(gross - totalDeductions), employerCost: money(gross + employerPension) };
}

export const naira = (v: number) => `₦${money(v).toLocaleString("en-NG", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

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
