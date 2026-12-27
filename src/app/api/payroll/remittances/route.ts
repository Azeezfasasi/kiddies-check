import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/app/server/db/connect";
import { fail, payrollAccess } from "@/app/server/lib/payroll";
import { allowedPeriods } from "@/app/server/lib/payrollRuns";
import { remitYear } from "@/app/server/lib/payrollRemit";
import School from "@/app/server/models/School";

/**
 * GET /api/payroll/remittances?schoolId=&year=
 * The approved months of a year: PAYE, pension and NHF owed, when each is due and what the
 * school recorded paying. Amounts only (no staff IDs).
 */
export async function GET(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const q = new URL(req.url).searchParams;
    const schoolId = q.get("schoolId");
    await connectDB();
    const access = await payrollAccess(auth.user, schoolId, "read");
    if (!access.ok) return fail(access.message, access.status);
    const write = await payrollAccess(auth.user, schoolId, "write");
    const now = (await allowedPeriods(schoolId!)).now;
    const asked = Number(q.get("year"));
    const year = Number.isInteger(asked) && asked >= 2000 && asked <= 2100 ? asked : Number(now.slice(0, 4));
    const [{ months, years }, school] = await Promise.all([remitYear(schoolId!, year), School.findById(schoolId).select("name").lean<{ name?: string }>()]);
    const u = auth.user as { firstName?: string; lastName?: string };
    return NextResponse.json({
      success: true,
      year,
      today: now,
      years: [...new Set([Number(now.slice(0, 4)), ...years])].sort((a, b) => b - a),
      months,
      files: { schoolName: school?.name || "", you: `${u.firstName || ""} ${u.lastName || ""}`.trim() },
      // Recording payments is the school's own record: its leaders and bursar
      canRecord: write.ok && access.who !== "admin",
    });
  } catch (error) {
    console.error("[Remittances GET error]", error);
    return fail("Couldn't load remittances", 500);
  }
}
