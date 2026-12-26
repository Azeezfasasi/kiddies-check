import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/app/server/db/connect";
import PayGrade from "@/app/server/models/PayGrade";
import { fail, gradeShape, logPayroll, payrollAccess, PayrollInputError, readAllowances, readAmount } from "@/app/server/lib/payroll";

/** POST /api/payroll/grades  { schoolId, name, basic, allowances: [{ name, kind, amount }] } */
export async function POST(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const body = await req.json().catch(() => ({}));
    await connectDB();
    const access = await payrollAccess(auth.user, body.schoolId, "write");
    if (!access.ok) return fail(access.message, access.status);

    const name = String(body.name ?? "").trim().slice(0, 60);
    if (!name) return fail("Give the pay grade a name");
    const taken = await PayGrade.exists({ school: body.schoolId, archived: false, name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") });
    if (taken) return fail("There's already a pay grade with that name");
    const grade = await PayGrade.create({
      school: body.schoolId,
      name,
      basic: readAmount(body.basic, "Basic pay"),
      allowances: readAllowances(body.allowances),
      createdBy: auth.user._id,
      updatedBy: auth.user._id,
    });
    await logPayroll(auth.user, body.schoolId, { action: "create", entityType: "pay-grade", entityId: String(grade._id), entityName: name, description: `Created pay grade "${name}"` });
    return NextResponse.json({ success: true, grade: gradeShape(grade.toObject()) });
  } catch (error) {
    if (error instanceof PayrollInputError) return fail(error.message);
    console.error("[Pay grade create error]", error);
    return fail("Couldn't save the pay grade", 500);
  }
}
