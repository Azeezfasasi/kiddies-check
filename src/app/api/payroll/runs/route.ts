import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/app/server/db/connect";
import PayRun from "@/app/server/models/PayRun";
import { fail, logPayroll, payrollAccess, PayrollInputError } from "@/app/server/lib/payroll";
import { allowedPeriods, namesOf, runShape, startRun, type RunDoc } from "@/app/server/lib/payrollRuns";
import { periodLabel } from "@/utils/payroll";

/** GET /api/payroll/runs?schoolId=  Every pay run, newest month first, and the months a new one can be for. */
export async function GET(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const schoolId = new URL(req.url).searchParams.get("schoolId");
    await connectDB();
    const access = await payrollAccess(auth.user, schoolId, "read");
    if (!access.ok) return fail(access.message, access.status);
    const runs = await PayRun.find({ school: schoolId }).sort({ period: -1 }).limit(60).lean<RunDoc[]>();
    const names = await namesOf(runs.flatMap((r) => [r.createdBy, r.approvedBy]));
    const periods = await allowedPeriods(schoolId!);
    return NextResponse.json({ success: true, runs: runs.map((r) => runShape(r, names)), periods, taken: runs.map((r) => r.period) });
  } catch (error) {
    console.error("[Pay runs GET error]", error);
    return fail("Couldn't load the pay runs", 500);
  }
}

/** POST /api/payroll/runs  { schoolId, period: "2026-06" }  Starts a draft from everyone's pay details. */
export async function POST(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const body = await req.json().catch(() => ({}));
    await connectDB();
    const access = await payrollAccess(auth.user, body.schoolId, "write");
    if (!access.ok) return fail(access.message, access.status);
    const run = await startRun(body.schoolId, body.period, auth.user._id);
    const fresh = await PayRun.findById(run._id).lean<RunDoc>();
    await logPayroll(auth.user, body.schoolId, {
      action: "create",
      entityType: "pay-run",
      entityId: String(run._id),
      entityName: `${periodLabel(body.period)} payroll`,
      description: `Started the ${periodLabel(body.period)} payroll (${fresh?.totals?.people || 0} staff)`,
    });
    return NextResponse.json({ success: true, run: runShape(fresh!) });
  } catch (error) {
    if (error instanceof PayrollInputError) return fail(error.message);
    console.error("[Pay run start error]", error);
    return fail("Couldn't start the payroll", 500);
  }
}
