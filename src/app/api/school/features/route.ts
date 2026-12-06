import { type NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/utils/db";
import { bypassesSchoolFeatures, homeSchoolsOf, loadSchoolFeatures } from "@/app/server/lib/schoolFeatures";
import { canAccessSchool } from "@/app/server/lib/schoolAccess";
import { ALL_ON } from "@/utils/schoolFeatures";

// GET /api/school/features?schoolId=  → which features are on, view-only or off at the school.
// Everyone signed in may read the levels (the dashboard needs them); school leaders also see the reason.
export async function GET(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const { user } = auth;
    await connectDB();

    let schoolId = req.nextUrl.searchParams.get("schoolId");
    if (!schoolId || !mongoose.isValidObjectId(schoolId)) schoolId = (await homeSchoolsOf(user))[0] || null;
    if (!schoolId) return NextResponse.json({ success: true, schoolId: null, levels: ALL_ON, details: {}, bypass: bypassesSchoolFeatures(user) });

    const { levels, details } = await loadSchoolFeatures(schoolId);
    const seesReasons = bypassesSchoolFeatures(user) || (user.role === "school-leader" && (await canAccessSchool(user, schoolId, "view")));
    return NextResponse.json({
      success: true,
      schoolId,
      levels,
      details: Object.fromEntries(
        Object.entries(details).map(([k, d]) => [k, { level: d!.level, until: d!.until, reason: seesReasons ? d!.reason : undefined }])
      ),
      bypass: bypassesSchoolFeatures(user),
    });
  } catch (error) {
    console.error("[School features error]", error);
    return NextResponse.json({ success: false, message: "Couldn't load the school's features" }, { status: 500 });
  }
}
