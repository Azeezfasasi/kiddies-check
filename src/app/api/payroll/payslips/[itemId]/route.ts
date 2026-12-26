import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/app/server/db/connect";
import PayRun from "@/app/server/models/PayRun";
import PayRunItem from "@/app/server/models/PayRunItem";
import { fail, payrollAccess } from "@/app/server/lib/payroll";
import { payslipDocuments } from "@/app/server/lib/payslips";
import type { RunDoc } from "@/app/server/lib/payrollRuns";

type Ctx = { params: Promise<{ itemId: string }> };

/**
 * GET /api/payroll/payslips/:itemId
 * One payslip. The person it belongs to sees it once the month is approved; the school's leaders,
 * bursars and KiddiesCheck admins see anyone's (a draft is marked as not final).
 */
export async function GET(req: NextRequest, ctx: Ctx) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const { itemId } = await ctx.params;
    if (!mongoose.isValidObjectId(itemId)) return fail("Payslip not found", 404);
    await connectDB();
    const item = await PayRunItem.findById(itemId).select("run school user included").lean<{ run: unknown; school: unknown; user: unknown; included?: boolean } | null>();
    if (!item || item.included === false) return fail("Payslip not found", 404);
    const run = await PayRun.findById(item.run).lean<RunDoc | null>();
    if (!run) return fail("Payslip not found", 404);

    const own = String(item.user) === String(auth.user._id);
    if (!own) {
      const access = await payrollAccess(auth.user, String(item.school), "read");
      // Don't reveal that someone else's payslip exists
      if (!access.ok) return fail("Payslip not found", 404);
    } else if (run.status !== "approved") {
      return fail("This payslip is being updated by your school. Please check again later.", 409);
    }
    const [doc] = await payslipDocuments(run, { itemId });
    if (!doc) return fail("Payslip not found", 404);
    return NextResponse.json({ success: true, payslip: doc });
  } catch (error) {
    console.error("[Payslip error]", error);
    return fail("Couldn't load the payslip", 500);
  }
}
