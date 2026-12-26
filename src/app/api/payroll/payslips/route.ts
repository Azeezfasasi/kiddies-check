import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/app/server/db/connect";
import { fail } from "@/app/server/lib/payroll";
import { myPayslips } from "@/app/server/lib/payslips";

/**
 * GET /api/payroll/payslips
 * The signed-in person's own payslips, newest month first, across their schools. Always readable,
 * even if a school later switches payroll off: they're the person's own pay records.
 */
export async function GET(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    await connectDB();
    return NextResponse.json({ success: true, payslips: await myPayslips(auth.user._id) });
  } catch (error) {
    console.error("[My payslips error]", error);
    return fail("Couldn't load your payslips", 500);
  }
}
