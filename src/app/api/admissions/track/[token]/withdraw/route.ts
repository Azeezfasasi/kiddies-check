import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { connectDB } from "@/app/server/db/connect";
import ProspectiveStudent from "@/app/server/models/ProspectiveStudent";
import { fail } from "@/app/server/lib/payroll";
import { AdmissionConflict, admissionsLive, hashToken, NOT_LIVE, isToken, moveApplication, tellFamily, tellStaffWithdrawn } from "@/app/server/lib/admissions";
import { AdmissionInputError, TRACK_NOT_FOUND } from "@/utils/admissions";

type Ctx = { params: Promise<{ token: string }> };

/**
 * POST /api/admissions/track/:token/withdraw
 * The family no longer wants a place. The school's admissions staff are told, and the family gets
 * an email to confirm. The school can undo it if it was a mistake.
 */
export async function POST(_req: NextRequest, { params }: Ctx) {
  try {
    const { token } = await params;
    if (!isToken(token)) return fail(TRACK_NOT_FOUND, 404);
    await connectDB();
    const app = await ProspectiveStudent.findOne({ trackTokenHash: hashToken(token) }).select("school status history firstName lastName").lean<{ _id: unknown; school: unknown; status?: string; history?: { status?: string }[]; firstName?: string; lastName?: string }>();
    if (!app) return fail(TRACK_NOT_FOUND, 404);
    if (!(await admissionsLive(app.school))) return fail(NOT_LIVE, 409);
    await moveApplication(app, { action: "withdrawn", tell: true, note: "" }, null);
    tellFamily({ appId: String(app._id), action: "withdrawn", byFamily: true });
    tellStaffWithdrawn({ appId: String(app._id), schoolId: String(app.school), childName: [app.firstName, app.lastName].filter(Boolean).join(" ") || "a child" });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof AdmissionInputError) return fail("This application can't be withdrawn now. Contact the school.", 409);
    if (error instanceof AdmissionConflict) return fail(error.message, 409);
    console.error("[Admissions withdraw POST]", error);
    return fail("Something went wrong. Please try again.", 500);
  }
}
