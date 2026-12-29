import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { connectDB } from "@/app/server/db/connect";
import AdmissionForm from "@/app/server/models/AdmissionForm";
import ProspectiveStudent from "@/app/server/models/ProspectiveStudent";
import School from "@/app/server/models/School";
import { fail } from "@/app/server/lib/payroll";
import { admissionsLive, familyView, hashToken, isToken } from "@/app/server/lib/admissions";
import { TRACK_NOT_FOUND as NOT_FOUND } from "@/utils/admissions";

type Ctx = { params: Promise<{ token: string }> };


/** GET /api/admissions/track/:token: the family's own application, from the link in their emails. */
export async function GET(_req: NextRequest, { params }: Ctx) {
  try {
    const { token } = await params;
    if (!isToken(token)) return fail(NOT_FOUND, 404);
    await connectDB();
    const app = await ProspectiveStudent.findOne({ trackTokenHash: hashToken(token) }).populate("classId", "name section").lean();
    if (!app) return fail(NOT_FOUND, 404);
    const [school, form, live] = await Promise.all([
      School.findById(app.school).select("name logo email phone").lean<{ name?: string; logo?: string; email?: string; phone?: string }>(),
      AdmissionForm.findOne({ school: app.school }).select("slug").lean<{ slug?: string }>(),
      admissionsLive(app.school),
    ]);
    return NextResponse.json(familyView(app as never, school || {}, form?.slug || null, live), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[Admissions track GET]", error);
    return fail("Something went wrong. Please try again.", 500);
  }
}
