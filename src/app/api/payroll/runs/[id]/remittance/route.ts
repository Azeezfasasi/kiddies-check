import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/app/server/db/connect";
import PayRun from "@/app/server/models/PayRun";
import { fail, logPayroll, payrollAccess } from "@/app/server/lib/payroll";
import { type RunDoc } from "@/app/server/lib/payrollRuns";
import { remitRows } from "@/app/server/lib/payrollRemit";
import { periodLabel, REMIT_KINDS, REMIT_LABEL, type RemitKind } from "@/utils/payroll";

type Ctx = { params: Promise<{ id: string }> };

/**
 * GET /api/payroll/runs/:id/remittance?schoolId=&kind=paye|pension|nhf
 * An approved month's schedule rows with full tax IDs, pension PINs and NHF numbers.
 * Payroll managers only; every download is recorded. The browser builds the Excel file.
 */
export async function GET(req: NextRequest, ctx: Ctx) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const { id } = await ctx.params;
    const q = new URL(req.url).searchParams;
    const schoolId = q.get("schoolId");
    const kind = q.get("kind") as RemitKind;
    if (!REMIT_KINDS.includes(kind)) return fail("Choose PAYE, pension or NHF");
    if (!mongoose.isValidObjectId(id)) return fail("Payroll not found", 404);
    await connectDB();
    const access = await payrollAccess(auth.user, schoolId, "read");
    if (!access.ok) return fail(access.message, access.status);
    const run = await PayRun.findOne({ _id: id, school: schoolId }).lean<RunDoc>();
    if (!run) return fail("Payroll not found", 404);
    if (run.status !== "approved") return fail("Approve this payroll first", 409);
    const { rows, missing } = await remitRows(run);
    const label = `${periodLabel(run.period)} payroll`;
    await logPayroll(auth.user as Parameters<typeof logPayroll>[0], schoolId!, {
      action: "export",
      entityType: "pay-run",
      entityId: String(run._id),
      entityName: label,
      description: `Downloaded the ${REMIT_LABEL[kind]} schedule for the ${label}`,
    });
    const res = NextResponse.json({ success: true, kind, period: run.period, payDate: run.payDate || "", rows, missing: missing[kind] });
    res.headers.set("Cache-Control", "no-store");
    return res;
  } catch (error) {
    console.error("[Remittance schedule error]", error);
    return fail("Couldn't prepare the schedule", 500);
  }
}
