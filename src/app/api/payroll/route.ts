import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/app/server/db/connect";
import StaffPay from "@/app/server/models/StaffPay";
import { staffOf } from "@/app/server/lib/staffAttendance";
import { approvalRule, fail, getPayrollSettings, gradesOf, payShape, payrollAccess, type StaffPayDoc } from "@/app/server/lib/payroll";
import { monthlyPayslip } from "@/utils/payroll";

/**
 * GET /api/payroll?schoolId=
 * The school's payroll settings, pay grades and every staff member with their pay set-up and an
 * estimate of this month's payslip. School leaders, bursars and KiddiesCheck admins only.
 */
export async function GET(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const schoolId = new URL(req.url).searchParams.get("schoolId");
    await connectDB();
    const access = await payrollAccess(auth.user, schoolId, "read");
    if (!access.ok) return fail(access.message, access.status);
    const write = await payrollAccess(auth.user, schoolId, "write");

    const [settings, approval, grades, staff, pays] = await Promise.all([
      getPayrollSettings(schoolId!),
      approvalRule(schoolId!),
      gradesOf(schoolId!),
      staffOf(schoolId!),
      StaffPay.find({ school: schoolId }).lean<StaffPayDoc[]>(),
    ]);
    const payOf = new Map(pays.map((p) => [String(p.user), p]));
    const gradeOf = new Map(grades.map((g) => [g.id, g]));

    const rows = staff.map((s) => {
      const doc = payOf.get(s.id);
      if (!doc) return { ...s, pay: null, payslip: null };
      const pay = payShape(doc);
      const payslip = monthlyPayslip({ ...pay, grade: pay.gradeId ? gradeOf.get(pay.gradeId) || null : null }, settings);
      return { ...s, pay, payslip };
    });

    const onPayroll = rows.filter((r) => r.pay?.onPayroll && r.payslip);
    const total = (k: "gross" | "net" | "employerCost" | "paye" | "pension" | "employerPension" | "nhf") => onPayroll.reduce((t, r) => t + (r.payslip?.[k] || 0), 0);

    return NextResponse.json({
      success: true,
      who: access.who,
      canEdit: write.ok,
      readOnlyReason: write.ok ? "" : write.message,
      settings,
      approval,
      grades,
      staff: rows,
      totals: {
        staff: rows.length,
        onPayroll: onPayroll.length,
        notSetUp: rows.filter((r) => !r.pay).length,
        missingBank: onPayroll.filter((r) => !r.pay?.bank.accountLast4).length,
        gross: total("gross"),
        net: total("net"),
        employerCost: total("employerCost"),
        paye: total("paye"),
        pension: total("pension") + total("employerPension"),
        nhf: total("nhf"),
      },
    });
  } catch (error) {
    console.error("[Payroll GET error]", error);
    return fail("Couldn't load payroll", 500);
  }
}
