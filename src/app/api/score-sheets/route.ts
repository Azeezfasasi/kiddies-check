import { after, type NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { withAudit } from "@/app/server/lib/audit";
import { scoreSheetContext, sheetFail } from "@/app/server/lib/scoreSheetAccess";
import { classRoster, findSameSheet, recentSheets, saveScoreSheet } from "@/app/server/lib/scoreSheets";
import Class from "@/app/server/models/Class";
import School from "@/app/server/models/School";
import Subject from "@/app/server/models/Subject";

const isId = (v: unknown): v is string => typeof v === "string" && mongoose.isValidObjectId(v);

// GET /api/score-sheets?schoolId=&classId=&subjectId=&assessmentType=&title=&date=
// Everything the sheet needs to start: the school's name, the class's active students, recent
// sheets of this class and subject, whether a matching sheet already exists, and the subject's teacher.
export async function GET(req: NextRequest) {
  try {
    const p = req.nextUrl.searchParams;
    const ctx = await scoreSheetContext(req, p.get("schoolId"), "view");
    if ("response" in ctx) return ctx.response;
    const classId = p.get("classId");
    const subjectId = p.get("subjectId");
    const school = await School.findById(ctx.schoolId).select("name").lean<{ name?: string }>();
    if (!isId(classId)) return NextResponse.json({ success: true, schoolName: school?.name || "" });
    const cls = await Class.findOne({ _id: classId, school: ctx.schoolId }).select("name").lean<{ name: string }>();
    if (!cls) return NextResponse.json({ success: false, message: "That class isn't at this school" }, { status: 404 });

    const subject = isId(subjectId) ? await Subject.findOne({ _id: subjectId, school: ctx.schoolId }).select("teacher").lean<{ teacher?: unknown }>() : null;
    const type = p.get("assessmentType") || "";
    const date = p.get("date") || "";
    const [students, recent, duplicate] = await Promise.all([
      classRoster(ctx.schoolId, classId),
      recentSheets(ctx.schoolId, classId, subject ? subjectId : null),
      subject && type && date ? findSameSheet(ctx.schoolId, { classId, subjectId: subjectId!, assessmentType: type, title: p.get("title") || "", date }, isId(p.get("exceptId")) ? p.get("exceptId")! : undefined) : null,
    ]);
    return NextResponse.json({
      success: true,
      schoolName: school?.name || "",
      className: cls.name,
      students,
      recent,
      duplicate,
      // Not a permission: teachers can record either way, this only shows a note
      subjectTeacher: subject ? { set: !!subject.teacher, isYou: String(subject.teacher || "") === String(ctx.user._id) } : null,
    });
  } catch (error) {
    return sheetFail(error);
  }
}

// POST /api/score-sheets  { schoolId, sheetId, baseVersion, saveId, classId, subjectId, topicIds, assessmentType, title, date, maxScore, rows: [{ studentId, score, absent, remark }] }
// Saves the whole sheet (new or edited) in one go. Rows that need fixing come back as rowErrors and nothing is saved.
async function postHandler(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const ctx = await scoreSheetContext(req, body?.schoolId, "edit");
    if ("response" in ctx) return ctx.response;
    const result = await saveScoreSheet({ ...body, schoolId: ctx.schoolId }, ctx.user, req, (task) => after(task));
    if (result.ok === false) {
      const { status, ...rest } = result;
      return NextResponse.json({ success: false, ...rest }, { status });
    }
    return NextResponse.json({ success: true, ...result }, { status: result.replay ? 200 : 201 });
  } catch (error) {
    return sheetFail(error);
  }
}

export const POST = withAudit(postHandler);
