import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/app/server/db/connect";
import StaffLoan from "@/app/server/models/StaffLoan";
import { fail, logPayroll, payrollAccess, PayrollInputError, readAmount } from "@/app/server/lib/payroll";
import { staffOf } from "@/app/server/lib/staffAttendance";
import { allowedPeriods } from "@/app/server/lib/payrollRuns";
import { loanShape, type LoanDoc } from "@/app/server/lib/payrollLoans";
import { addMonths, isPeriod, naira, periodLabel } from "@/utils/payroll";

/** GET /api/payroll/loans?schoolId=  Every loan and advance at the school, newest first. */
export async function GET(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const schoolId = new URL(req.url).searchParams.get("schoolId");
    await connectDB();
    const access = await payrollAccess(auth.user, schoolId, "read");
    if (!access.ok) return fail(access.message, access.status);
    const write = await payrollAccess(auth.user, schoolId, "write");
    const [loans, staff, periods] = await Promise.all([StaffLoan.find({ school: schoolId }).sort({ createdAt: -1 }).lean<LoanDoc[]>(), staffOf(schoolId!), allowedPeriods(schoolId!)]);
    const nameOf = new Map(staff.map((s) => [s.id, s.name]));
    return NextResponse.json({
      success: true,
      loans: loans.map((l) => loanShape(l, nameOf.get(String(l.user)) || "Former staff")),
      staff: staff.map((s) => ({ id: s.id, name: s.name })),
      periods: { now: periods.now, from: addMonths(periods.now, -12), to: addMonths(periods.now, 12) },
      canEdit: write.ok,
    });
  } catch (error) {
    console.error("[Loans GET error]", error);
    return fail("Couldn't load loans", 500);
  }
}

/**
 * POST /api/payroll/loans
 * { schoolId, userId, kind: "loan"|"advance", name, amount, monthly, startPeriod, note }
 */
export async function POST(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const body = await req.json().catch(() => ({}));
    await connectDB();
    const access = await payrollAccess(auth.user, body.schoolId, "write");
    if (!access.ok) return fail(access.message, access.status);
    const staff = await staffOf(body.schoolId);
    const person = staff.find((s) => s.id === String(body.userId));
    if (!person) return fail("Choose a staff member at this school");
    const kind = body.kind === "advance" ? "advance" : "loan";
    const name = String(body.name ?? "").trim().slice(0, 40) || (kind === "advance" ? "Salary advance" : "Staff loan");
    const amount = readAmount(body.amount, "The amount");
    if (amount <= 0) return fail("Enter the amount");
    const monthly = body.monthly === undefined || body.monthly === "" ? amount : readAmount(body.monthly, "The monthly repayment");
    if (monthly <= 0) return fail("Enter the monthly repayment");
    if (monthly > amount) return fail("The monthly repayment can't be more than the amount");
    const { now } = await allowedPeriods(body.schoolId);
    if (!isPeriod(body.startPeriod)) return fail("Choose the first month to repay");
    if (body.startPeriod < addMonths(now, -12) || body.startPeriod > addMonths(now, 12)) return fail("Choose a first month within a year of now");
    const loan = await StaffLoan.create({
      school: body.schoolId,
      user: person.id,
      kind,
      name,
      amount,
      monthly,
      startPeriod: body.startPeriod,
      note: String(body.note ?? "").trim().slice(0, 300),
      createdBy: auth.user._id,
      updatedBy: auth.user._id,
    });
    await logPayroll(auth.user, body.schoolId, {
      action: "create",
      entityType: "staff-loan",
      entityId: String(loan._id),
      entityName: `${kind === "advance" ? "Advance" : "Loan"} for ${person.name}`,
      description: `Added a ${kind === "advance" ? "salary advance" : "loan"} for ${person.name} ("${name}"), repaid from ${periodLabel(body.startPeriod)}`,
    });
    return NextResponse.json({ success: true, loan: loanShape(loan.toObject() as LoanDoc, person.name), months: Math.ceil(amount / monthly), summary: `${naira(monthly)} a month` });
  } catch (error) {
    if (error instanceof PayrollInputError) return fail(error.message);
    console.error("[Loan create error]", error);
    return fail("Couldn't add the loan", 500);
  }
}
