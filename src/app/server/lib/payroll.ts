import mongoose from "mongoose";
import { NextResponse } from "next/server";
import ActivityLog from "@/app/server/models/ActivityLog";
import PayrollSettingsModel from "@/app/server/models/PayrollSettings";
import PayGrade from "@/app/server/models/PayGrade";
import SchoolMember from "@/app/server/models/SchoolMember";
import User from "@/app/server/models/User";
import { allowedAt, type GateMode, schoolFeatureLevels } from "@/app/server/lib/schoolFeatures";
import { featureMessage } from "@/utils/schoolFeatures";
import {
  ALLOWANCE_KINDS,
  DEFAULT_PAYROLL_SETTINGS,
  money,
  type Allowance,
  type AllowanceKind,
  type PayGrade as PayGradeShape,
  type PayLine,
  type PayrollSettings,
} from "@/utils/payroll";

/**
 * Who can use payroll at a school:
 *   - KiddiesCheck admins, at any school they switch to
 *   - the school's leaders and bursars
 * Nobody else, including KiddiesCheck support roles: salaries are private.
 * (Staff will see their own payslips in a later stage.)
 */

type PayrollUser = {
  _id: unknown;
  role?: string;
  email?: string;
  firstName?: string;
  lastName?: string;
  schoolId?: unknown;
  managedSchools?: unknown[];
} | null | undefined;

export type PayrollAccess =
  | { ok: true; who: "admin" | "leader" | "bursar"; status?: undefined; message?: undefined }
  | { ok: false; status: number; message: string; who?: undefined };

async function isMemberAs(user: NonNullable<PayrollUser>, schoolId: string, role: string) {
  if (user.schoolId && String(user.schoolId) === schoolId) return true;
  if (role === "school-leader" && user.managedSchools?.some((id) => String(id) === schoolId)) return true;
  return !!(await SchoolMember.exists({ user: user._id, school: schoolId, role, status: "active" }));
}

export async function payrollAccess(user: PayrollUser, schoolId: unknown, mode: GateMode): Promise<PayrollAccess> {
  if (!user) return { ok: false, status: 401, message: "Sign in first" };
  if (typeof schoolId !== "string" || !mongoose.isValidObjectId(schoolId)) return { ok: false, status: 400, message: "Choose a school first" };
  let who: "admin" | "leader" | "bursar";
  if (user.role === "admin") who = "admin";
  else if (user.role === "school-leader" && (await isMemberAs(user, schoolId, "school-leader"))) who = "leader";
  else if (user.role === "bursar" && (await isMemberAs(user, schoolId, "bursar"))) who = "bursar";
  else return { ok: false, status: 403, message: "Only school leaders and bursars can use payroll" };

  const level = (await schoolFeatureLevels(schoolId)).payroll;
  if (!allowedAt(user, "payroll", level, mode)) return { ok: false, status: 403, message: featureMessage("payroll", level) };
  return { ok: true, who };
}

export const fail = (message: string, status = 400) => NextResponse.json({ success: false, message }, { status });

export async function getPayrollSettings(schoolId: string): Promise<PayrollSettings> {
  const doc = await PayrollSettingsModel.findOne({ school: schoolId }).lean<Partial<PayrollSettings> | null>();
  const d = DEFAULT_PAYROLL_SETTINGS;
  return {
    payDay: doc?.payDay ?? d.payDay,
    paye: { ...d.paye, ...(doc?.paye || {}) },
    pension: { ...d.pension, ...(doc?.pension || {}) },
    nhf: { ...d.nhf, ...(doc?.nhf || {}) },
  };
}

type GradeDoc = { _id: unknown; name: string; basic: number; allowances?: Allowance[]; archived?: boolean };
export const gradeShape = (g: GradeDoc): PayGradeShape & { archived: boolean } => ({
  id: String(g._id),
  name: g.name,
  basic: g.basic,
  allowances: (g.allowances || []).map((a) => ({ name: a.name, kind: a.kind, amount: a.amount })),
  archived: !!g.archived,
});

export async function gradesOf(schoolId: string, withArchived = true) {
  const docs = await PayGrade.find({ school: schoolId, ...(withArchived ? {} : { archived: false }) }).sort({ archived: 1, name: 1 }).lean<GradeDoc[]>();
  return docs.map(gradeShape);
}

// ---- Input checks ---------------------------------------------------------------------------

export class PayrollInputError extends Error {}
const MAX_AMOUNT = 100_000_000; // ₦100m a month: anything above is a typing mistake

export function readAmount(v: unknown, label: string) {
  const n = Number(v ?? 0);
  if (!Number.isFinite(n) || n < 0) throw new PayrollInputError(`${label} must be a number of 0 or more`);
  if (n > MAX_AMOUNT) throw new PayrollInputError(`${label} looks too large`);
  return money(n);
}

const readName = (v: unknown, label: string) => {
  const s = String(v ?? "").trim().slice(0, 60);
  if (!s) throw new PayrollInputError(`Give each ${label} a name`);
  return s;
};

export function readAllowances(v: unknown): Allowance[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > 20) throw new PayrollInputError("Add up to 20 allowances");
  return v
    .filter((a) => a && (String(a.name ?? "").trim() || Number(a.amount)))
    .map((a) => ({
      name: readName(a.name, "allowance"),
      kind: (ALLOWANCE_KINDS as readonly string[]).includes(a.kind) ? (a.kind as AllowanceKind) : "other",
      amount: readAmount(a.amount, `${String(a.name || "Allowance").slice(0, 30)}`),
    }));
}

export function readDeductions(v: unknown, label = "deduction"): PayLine[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > 20) throw new PayrollInputError(`Add up to 20 ${label}s`);
  return v
    .filter((d) => d && (String(d.name ?? "").trim() || Number(d.amount)))
    .map((d) => ({ name: readName(d.name, label), amount: readAmount(d.amount, `${String(d.name || label).slice(0, 30)}`) }));
}

export function readRate(v: unknown, label: string, max = 50) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > max) throw new PayrollInputError(`${label} must be between 0 and ${max}%`);
  return Math.round(n * 100) / 100;
}

// ---- Audit ----------------------------------------------------------------------------------

/**
 * Payroll writes its own log entries instead of the generic audit wrapper, which would copy the
 * request body (salaries and bank numbers) into the log. Entries name what changed, never amounts.
 */
export async function logPayroll(user: NonNullable<PayrollUser>, schoolId: string, entry: { action: string; entityType: string; entityId?: string; entityName?: string; description: string }) {
  try {
    await ActivityLog.create({
      user: user._id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      userRole: user.role,
      school: schoolId,
      ...entry,
    });
  } catch (error) {
    console.warn("[Payroll log error]", error);
  }
}

// ---- Staff rows -----------------------------------------------------------------------------

export type StaffPayDoc = {
  _id: unknown;
  user: unknown;
  onPayroll?: boolean;
  grade?: unknown;
  basic?: number;
  allowances?: Allowance[];
  deductions?: PayLine[];
  annualRent?: number;
  paye?: boolean;
  pension?: boolean;
  nhf?: boolean;
  bank?: { name?: string; accountLast4?: string; accountName?: string };
  pensionPin?: string;
  pfa?: string;
  taxId?: string;
  nhfNumber?: string;
  startDate?: Date | null;
  note?: string;
  updatedAt?: Date;
};

/** What the dashboard gets for one person's pay: never the full account number. */
export function payShape(doc: StaffPayDoc) {
  return {
    onPayroll: doc.onPayroll !== false,
    gradeId: doc.grade ? String(doc.grade) : null,
    basic: doc.basic || 0,
    allowances: (doc.allowances || []).map((a) => ({ name: a.name, kind: a.kind, amount: a.amount })),
    deductions: (doc.deductions || []).map((d) => ({ name: d.name, amount: d.amount })),
    annualRent: doc.annualRent || 0,
    paye: doc.paye !== false,
    pension: doc.pension !== false,
    nhf: doc.nhf !== false,
    bank: { name: doc.bank?.name || "", accountLast4: doc.bank?.accountLast4 || "", accountName: doc.bank?.accountName || "" },
    pensionPin: doc.pensionPin || "",
    pfa: doc.pfa || "",
    taxId: doc.taxId || "",
    nhfNumber: doc.nhfNumber || "",
    startDate: doc.startDate ? new Date(doc.startDate).toISOString().slice(0, 10) : "",
    note: doc.note || "",
    updatedAt: doc.updatedAt || null,
  };
}
export type PayShape = ReturnType<typeof payShape>;

// ---- Someone else must approve ----------------------------------------------------------------

/** Whether the school has an active school leader and an active bursar (both can use payroll). */
async function hasLeaderAndBursar(schoolId: string) {
  const has = async (role: string) =>
    !!(await SchoolMember.exists({ school: schoolId, role, status: "active" })) || !!(await User.exists({ schoolId, role, isActive: { $ne: false } }));
  const [leader, bursar] = await Promise.all([has("school-leader"), has("bursar")]);
  return leader && bursar;
}

/**
 * The school's "someone else must approve" rule: `chosen` is the setting, `applies` is whether it's in
 * force (it needs both a leader and a bursar, or nobody could approve).
 */
export async function approvalRule(schoolId: string) {
  const doc = await PayrollSettingsModel.findOne({ school: schoolId }).select("separateApproval").lean<{ separateApproval?: boolean } | null>();
  const chosen = !!doc?.separateApproval;
  return { chosen, applies: chosen && (await hasLeaderAndBursar(schoolId)) };
}

/**
 * Who prepared a payroll: whoever started it, plus anyone who refreshed or changed it as a draft.
 * Once it has been reopened, whoever reopened it and anyone who changed it since.
 */
export const preparersOf = (run: { createdBy?: unknown; preparedBy?: unknown[]; reopened?: unknown[] }) =>
  [...new Set([...(run.reopened?.length ? [] : [run.createdBy]), ...(run.preparedBy || [])].filter(Boolean).map(String))];
