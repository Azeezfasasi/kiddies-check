import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/app/server/db/connect";
import PayRun from "@/app/server/models/PayRun";
import { fail, logPayroll, payrollAccess } from "@/app/server/lib/payroll";
import { bankFileRows, type RunDoc } from "@/app/server/lib/payrollRuns";
import { periodLabel } from "@/utils/payroll";

type Ctx = { params: Promise<{ id: string }> };

/**
 * GET /api/payroll/runs/:id/bank-file?schoolId=
 * The rows for the bank payment file of an approved payroll: everyone not yet paid, with full
 * account numbers. The school's leaders and bursar only (not KiddiesCheck admins), and every
 * download is recorded. The browser turns the rows into Excel or CSV.
 */
export async function GET(req: NextRequest, ctx: Ctx) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const { id } = await ctx.params;
    const schoolId = new URL(req.url).searchParams.get("schoolId");
    if (!mongoose.isValidObjectId(id)) return fail("Payroll not found", 404);
    await connectDB();
    const access = await payrollAccess(auth.user, schoolId, "write");
    if (!access.ok) return fail(access.message, access.status);
    if (access.who === "admin") return fail("Only the school's leaders and bursar can download the bank payment file", 403);
    const run = await PayRun.findOne({ _id: id, school: schoolId }).lean<RunDoc>();
    if (!run) return fail("Payroll not found", 404);
    if (run.status !== "approved") return fail("Approve this payroll before downloading the bank payment file", 409);

    const { rows, skipped } = await bankFileRows(run);
    if (!rows.length) return fail(skipped.length ? "Nobody in this file has a bank account and pay due" : "Everyone is already marked as paid", 409);
    const label = `${periodLabel(run.period)} payroll`;
    const retries = rows.filter((r) => r.retry).length;
    await logPayroll(auth.user as Parameters<typeof logPayroll>[0], schoolId!, {
      action: "export",
      entityType: "pay-run",
      entityId: String(run._id),
      entityName: label,
      description: `Downloaded the bank payment file for the ${label} (${rows.length} staff${retries ? `, ${retries} retried after a failed payment` : ""})`,
    });
    const res = NextResponse.json({ success: true, period: run.period, payDate: run.payDate || "", rows, skipped });
    res.headers.set("Cache-Control", "no-store");
    return res;
  } catch (error) {
    console.error("[Bank file error]", error);
    return fail("Couldn't prepare the bank payment file", 500);
  }
}
