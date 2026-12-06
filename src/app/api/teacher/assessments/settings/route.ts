import { withAudit } from "@/app/server/lib/audit";
import { featureGateFor } from "@/app/server/lib/schoolFeatures";
import { type NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { canUseAcademics } from "@/app/server/lib/schoolAccess";
import { connectDB } from "@/utils/db";
import AssessmentSettings from "@/app/server/models/AssessmentSettings";
import { can } from "@/utils/roles";
import { cleanMaxScore, resolveGradeScale, resolveMaxScores, validateGradeScale, ASSESSMENT_TYPES } from "@/utils/assessmentScoring";

// School leadership sets the defaults; teachers read them (and can still change the total per assessment)
const canManage = (role: string) => ["admin", "school-leader", "learning-specialist"].includes(role) || can(role, "academics", "edit");

// GET /api/teacher/assessments/settings?schoolId=
export async function GET(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const schoolId = req.nextUrl.searchParams.get("schoolId");
    if (!schoolId) return NextResponse.json({ success: false, message: "schoolId is required" }, { status: 400 });
    await connectDB();
    if (!(await canUseAcademics(auth.user, schoolId, "view"))) {
      return NextResponse.json({ success: false, message: "Access denied" }, { status: 403 });
    }
    const saved = await AssessmentSettings.findOne({ school: schoolId }).lean();
    return NextResponse.json({
      success: true,
      maxScores: resolveMaxScores(saved?.maxScores),
      gradeScale: resolveGradeScale(saved?.gradeScale),
      customScale: Array.isArray(saved?.gradeScale) && saved.gradeScale.length > 0,
      canEdit: canManage(auth.user.role),
      updatedAt: saved?.updatedAt ?? null,
    });
  } catch (error) {
    console.error("[Assessment settings GET error]", error);
    return NextResponse.json({ success: false, message: "Couldn't load scoring settings" }, { status: 500 });
  }
}

// PUT /api/teacher/assessments/settings  { schoolId, maxScores?: { classwork: 10, … }, gradeScale?: [{ grade, min, remark }] }
async function putHandler(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    if (!canManage(auth.user.role)) {
      return NextResponse.json({ success: false, message: "Only school leaders can change the default scores" }, { status: 403 });
    }
    const { schoolId, maxScores, gradeScale } = await req.json().catch(() => ({}));
    if (!schoolId || ((!maxScores || typeof maxScores !== "object") && gradeScale === undefined)) {
      return NextResponse.json({ success: false, message: "schoolId and maxScores or gradeScale are required" }, { status: 400 });
    }
    await connectDB();
    if (!(await canUseAcademics(auth.user, schoolId))) {
      return NextResponse.json({ success: false, message: "You can only change settings for your own school" }, { status: 403 });
    }
    const locked = await featureGateFor(req, auth.user, schoolId, "learning-data");
    if (locked) return locked;
    const update: Record<string, unknown> = { updatedBy: auth.user._id };
    if (maxScores && typeof maxScores === "object") {
      const bad = ASSESSMENT_TYPES.filter((t) => maxScores[t.value] !== undefined && cleanMaxScore(maxScores[t.value]) === null).map((t) => t.label);
      if (bad.length) {
        return NextResponse.json({ success: false, message: `Enter a number from 1 to 1000 for ${bad.join(", ")}` }, { status: 400 });
      }
      update.maxScores = resolveMaxScores(maxScores);
    }
    if (gradeScale !== undefined) {
      const { bands, problems } = validateGradeScale(gradeScale);
      if (problems.length) return NextResponse.json({ success: false, message: problems[0], problems }, { status: 400 });
      update.gradeScale = bands;
    }
    const saved = await AssessmentSettings.findOneAndUpdate(
      { school: schoolId },
      { $set: update, $setOnInsert: { school: schoolId } },
      { new: true, upsert: true }
    ).lean();
    return NextResponse.json({
      success: true,
      maxScores: resolveMaxScores(saved?.maxScores),
      gradeScale: resolveGradeScale(saved?.gradeScale),
      customScale: Array.isArray(saved?.gradeScale) && saved.gradeScale.length > 0,
      updatedAt: saved?.updatedAt,
    });
  } catch (error) {
    console.error("[Assessment settings PUT error]", error);
    return NextResponse.json({ success: false, message: "Couldn't save scoring settings" }, { status: 500 });
  }
}

export const PUT = withAudit(putHandler);
