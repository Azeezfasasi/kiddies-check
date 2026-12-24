import { withAudit } from "@/app/server/lib/audit";
import { featureGateFor } from "@/app/server/lib/schoolFeatures";
import { type NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { canAccessSchool } from "@/app/server/lib/schoolAccess";
import { connectDB } from "@/utils/db";
import { can, isAcademicAdmin } from "@/utils/roles";
import { importAssessments, importClasses, importStudents, importSubjects, type ScoreSheet } from "@/app/server/lib/bulkImport";
import { MAX_ROWS, type BulkKind } from "@/utils/bulkImport";

const KINDS: BulkKind[] = ["students", "classes", "subjects", "assessments"];

/** Same people who can add these one at a time; teachers can also upload scores. */
function roleAllowed(role: string, kind: BulkKind) {
  if (["admin", "school-leader", "learning-specialist"].includes(role) || can(role, "academics", "edit")) return true;
  return kind === "assessments" && role === "teacher";
}

/**
 * POST /api/teacher/bulk — add many students, classes, subjects or scores from a spreadsheet.
 * Body: { kind, schoolId, dryRun, records } (or { kind: "assessments", schoolId, dryRun, sheet }).
 * A dry run checks every row and reports what would be added, skipped or needs fixing,
 * without saving anything.
 */
async function postHandler(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const { user } = auth;

    const body = await req.json().catch(() => null);
    const kind = body?.kind as BulkKind;
    const schoolId = String(body?.schoolId || "");
    if (!KINDS.includes(kind) || !/^[a-f0-9]{24}$/i.test(schoolId)) {
      return NextResponse.json({ success: false, message: "kind and schoolId are required" }, { status: 400 });
    }
    if (!roleAllowed(user.role, kind)) {
      return NextResponse.json({ success: false, message: "You don't have permission to upload these" }, { status: 403 });
    }

    await connectDB();
    if (!isAcademicAdmin(user.role) && !(await canAccessSchool(user, schoolId))) {
      return NextResponse.json({ success: false, message: "You can only upload to your own school" }, { status: 403 });
    }
    if (kind === "assessments") {
      const locked = await featureGateFor(req, user, schoolId, "learning-data");
      if (locked) return locked;
    }

    const ctx = { schoolId, userId: String(user._id), dryRun: body.dryRun !== false };

    if (kind === "assessments") {
      const sheet = body.sheet as ScoreSheet;
      if (!sheet || !Array.isArray(sheet.rows) || !Array.isArray(sheet.subjects)) {
        return NextResponse.json({ success: false, message: "The score sheet is missing" }, { status: 400 });
      }
      if (sheet.rows.length > MAX_ROWS) {
        return NextResponse.json({ success: false, message: `Upload at most ${MAX_ROWS} rows at a time` }, { status: 400 });
      }
      const result = await importAssessments(ctx, {
        ...sheet,
        subjects: sheet.subjects.map((s) => String(s ?? "").slice(0, 120)),
        topics: Array.isArray(sheet.topics) ? sheet.topics.slice(0, sheet.subjects.length).map((t) => String(t ?? "").slice(0, 400)) : undefined,
        rows: sheet.rows.map((r) => ({
          row: Number(r.row) || 0,
          enrollmentNo: String(r.enrollmentNo ?? "").slice(0, 40),
          studentName: String(r.studentName ?? "").slice(0, 160),
          scores: Array.isArray(r.scores) ? r.scores.map((s) => String(s ?? "").slice(0, 20)) : [],
        })),
      });
      return NextResponse.json(result, { status: result.success ? 200 : 400 });
    }

    const records = Array.isArray(body.records) ? body.records : null;
    if (!records) return NextResponse.json({ success: false, message: "No rows to upload" }, { status: 400 });
    if (records.length > MAX_ROWS) {
      return NextResponse.json({ success: false, message: `Upload at most ${MAX_ROWS} rows at a time` }, { status: 400 });
    }
    const clean = records
      .filter((r) => r && typeof r === "object" && r.values && typeof r.values === "object")
      .map((r) => ({ row: Number(r.row) || 0, values: r.values as Record<string, unknown> }));

    const result =
      kind === "students" ? await importStudents(ctx, clean) : kind === "classes" ? await importClasses(ctx, clean) : await importSubjects(ctx, clean);
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    console.error("[Bulk upload error]", error);
    return NextResponse.json({ success: false, message: "The upload couldn't be saved. Nothing was added; please try again." }, { status: 500 });
  }
}

export const POST = withAudit(postHandler);
