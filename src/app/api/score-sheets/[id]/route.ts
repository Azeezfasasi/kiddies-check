import { type NextRequest, NextResponse } from "next/server";
import { scoreSheetContext, sheetFail } from "@/app/server/lib/scoreSheetAccess";
import { loadSheet } from "@/app/server/lib/scoreSheets";
import School from "@/app/server/models/School";

// GET /api/score-sheets/:id?schoolId=  A saved sheet, to reopen and edit it together.
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const ctx = await scoreSheetContext(req, req.nextUrl.searchParams.get("schoolId"), "view");
    if ("response" in ctx) return ctx.response;
    const [loaded, school] = await Promise.all([loadSheet(ctx.schoolId, id), School.findById(ctx.schoolId).select("name").lean<{ name?: string }>()]);
    if (!loaded) return NextResponse.json({ success: false, message: "That sheet wasn't found at this school" }, { status: 404 });
    return NextResponse.json({ success: true, schoolName: school?.name || "", ...loaded });
  } catch (error) {
    return sheetFail(error);
  }
}
