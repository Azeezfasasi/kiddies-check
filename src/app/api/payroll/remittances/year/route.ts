import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/app/server/db/connect";
import { fail, logPayroll, payrollAccess, PayrollInputError } from "@/app/server/lib/payroll";
import { yearTotals } from "@/app/server/lib/payrollRemit";

/**
 * GET /api/payroll/remittances/year?schoolId=&year=
 * Each person's pay, PAYE, pension and NHF for a year, with tax IDs: for the annual PAYE return.
 * Payroll managers only; every download is recorded.
 */
export async function GET(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const q = new URL(req.url).searchParams;
    const schoolId = q.get("schoolId");
    const year = Number(q.get("year"));
    if (!Number.isInteger(year) || year < 2000 || year > 2100) return fail("Choose a year");
    await connectDB();
    const access = await payrollAccess(auth.user, schoolId, "read");
    if (!access.ok) return fail(access.message, access.status);
    const out = await yearTotals(schoolId!, year);
    await logPayroll(auth.user as Parameters<typeof logPayroll>[0], schoolId!, {
      action: "export",
      entityType: "pay-run",
      entityName: `${year} payroll`,
      description: `Downloaded the ${year} yearly PAYE and pension summary (${out.rows.length} staff)`,
    });
    const res = NextResponse.json({ success: true, year, ...out });
    res.headers.set("Cache-Control", "no-store");
    return res;
  } catch (error) {
    if (error instanceof PayrollInputError) return fail(error.message, 409);
    console.error("[Year summary error]", error);
    return fail("Couldn't prepare the yearly summary", 500);
  }
}
