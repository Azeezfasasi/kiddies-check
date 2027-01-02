import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/app/server/db/connect";
import PayrollSettings from "@/app/server/models/PayrollSettings";
import { approvalRule, fail, getPayrollSettings, logPayroll, payrollAccess, PayrollInputError, readAmount, readRate } from "@/app/server/lib/payroll";

/**
 * PUT /api/payroll/settings
 * { schoolId, payDay, paye: { enabled, minimumWage }, pension: { enabled, employeeRate, employerRate }, nhf: { enabled, rate }, separateApproval }
 */
export async function PUT(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const body = await req.json().catch(() => ({}));
    await connectDB();
    const access = await payrollAccess(auth.user, body.schoolId, "write");
    if (!access.ok) return fail(access.message, access.status);

    const set: Record<string, unknown> = { updatedBy: auth.user._id };
    const changed: string[] = [];
    if (body.payDay !== undefined) {
      const d = Number(body.payDay);
      if (!Number.isInteger(d) || d < 1 || d > 28) return fail("Choose a pay day from 1 to 28");
      set.payDay = d;
      changed.push("pay day");
    }
    if (body.paye !== undefined) {
      set["paye.enabled"] = !!body.paye?.enabled;
      if (body.paye?.minimumWage !== undefined) set["paye.minimumWage"] = readAmount(body.paye.minimumWage, "Minimum wage");
      changed.push("PAYE");
    }
    if (body.pension !== undefined) {
      set["pension.enabled"] = !!body.pension?.enabled;
      if (body.pension?.employeeRate !== undefined) set["pension.employeeRate"] = readRate(body.pension.employeeRate, "Staff pension rate");
      if (body.pension?.employerRate !== undefined) set["pension.employerRate"] = readRate(body.pension.employerRate, "School pension rate");
      changed.push("pension");
    }
    if (body.nhf !== undefined) {
      set["nhf.enabled"] = !!body.nhf?.enabled;
      if (body.nhf?.rate !== undefined) set["nhf.rate"] = readRate(body.nhf.rate, "NHF rate", 10);
      changed.push("NHF");
    }
    if (body.separateApproval !== undefined) {
      set.separateApproval = !!body.separateApproval;
      changed.push(body.separateApproval ? "someone else must approve: on" : "someone else must approve: off");
    }

    await PayrollSettings.findOneAndUpdate({ school: body.schoolId }, { $set: set, $setOnInsert: { school: body.schoolId } }, { upsert: true });
    await logPayroll(auth.user, body.schoolId, {
      action: "update",
      entityType: "payroll-settings",
      entityId: body.schoolId,
      entityName: "Payroll settings",
      description: `Updated payroll settings${changed.length ? ` (${changed.join(", ")})` : ""}`,
    });
    return NextResponse.json({ success: true, settings: await getPayrollSettings(body.schoolId), approval: await approvalRule(body.schoolId) });
  } catch (error) {
    if (error instanceof PayrollInputError) return fail(error.message);
    console.error("[Payroll settings error]", error);
    return fail("Couldn't save the payroll settings", 500);
  }
}
