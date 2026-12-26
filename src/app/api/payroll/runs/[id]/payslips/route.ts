import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/app/server/db/connect";
import PayRun from "@/app/server/models/PayRun";
import { fail, payrollAccess } from "@/app/server/lib/payroll";
import { payslipDocuments } from "@/app/server/lib/payslips";
import type { RunDoc } from "@/app/server/lib/payrollRuns";

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/payroll/runs/:id/payslips?schoolId=  Everyone's payslips for the month (payroll managers). */
export async function GET(req: NextRequest, ctx: Ctx) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const { id } = await ctx.params;
    const schoolId = new URL(req.url).searchParams.get("schoolId");
    if (!mongoose.isValidObjectId(id)) return fail("Payroll not found", 404);
    await connectDB();
    const access = await payrollAccess(auth.user, schoolId, "read");
    if (!access.ok) return fail(access.message, access.status);
    const run = await PayRun.findOne({ _id: id, school: schoolId }).lean<RunDoc | null>();
    if (!run) return fail("Payroll not found", 404);
    return NextResponse.json({ success: true, payslips: await payslipDocuments(run) });
  } catch (error) {
    console.error("[Run payslips error]", error);
    return fail("Couldn't load the payslips", 500);
  }
}
