import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/app/server/db/connect";
import PayGrade from "@/app/server/models/PayGrade";
import StaffPay from "@/app/server/models/StaffPay";
import { fail, gradeShape, logPayroll, payrollAccess, PayrollInputError, readAllowances, readAmount } from "@/app/server/lib/payroll";

type Ctx = { params: Promise<{ id: string }> };

async function load(req: NextRequest, ctx: Ctx, schoolId: unknown) {
  const auth = await authenticateRequest(req);
  if ("response" in auth) return { response: auth.response };
  const { id } = await ctx.params;
  if (!mongoose.isValidObjectId(id)) return { response: fail("Pay grade not found", 404) };
  await connectDB();
  const access = await payrollAccess(auth.user, schoolId, "write");
  if (!access.ok) return { response: fail(access.message, access.status) };
  const grade = await PayGrade.findOne({ _id: id, school: schoolId });
  if (!grade) return { response: fail("Pay grade not found", 404) };
  return { user: auth.user, grade };
}

/** PUT /api/payroll/grades/:id  { schoolId, name?, basic?, allowances?, archived? } */
export async function PUT(req: NextRequest, ctx: Ctx) {
  try {
    const body = await req.json().catch(() => ({}));
    const got = await load(req, ctx, body.schoolId);
    if ("response" in got) return got.response;
    const { user, grade } = got;

    if (body.name !== undefined) {
      const name = String(body.name).trim().slice(0, 60);
      if (!name) return fail("Give the pay grade a name");
      const taken = await PayGrade.exists({ _id: { $ne: grade._id }, school: body.schoolId, archived: false, name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") });
      if (taken) return fail("There's already a pay grade with that name");
      grade.name = name;
    }
    if (body.basic !== undefined) grade.basic = readAmount(body.basic, "Basic pay");
    if (body.allowances !== undefined) grade.set("allowances", readAllowances(body.allowances));
    let archiving = false;
    if (body.archived !== undefined && !!body.archived !== !!grade.archived) {
      archiving = !!body.archived;
      if (archiving && (await StaffPay.exists({ school: body.schoolId, grade: grade._id }))) {
        return fail("Move everyone on this grade to another grade first");
      }
      grade.archived = !!body.archived;
    }
    grade.updatedBy = user._id as typeof grade.updatedBy;
    await grade.save();
    const people = await StaffPay.countDocuments({ school: body.schoolId, grade: grade._id });
    await logPayroll(user, body.schoolId, {
      action: "update",
      entityType: "pay-grade",
      entityId: String(grade._id),
      entityName: grade.name,
      description: archiving ? `Archived pay grade "${grade.name}"` : `Updated pay grade "${grade.name}"${people ? ` (${people} staff on it)` : ""}`,
    });
    return NextResponse.json({ success: true, grade: gradeShape(grade.toObject()), people });
  } catch (error) {
    if (error instanceof PayrollInputError) return fail(error.message);
    console.error("[Pay grade update error]", error);
    return fail("Couldn't save the pay grade", 500);
  }
}

/** DELETE /api/payroll/grades/:id?schoolId=  Only a grade nobody is on. */
export async function DELETE(req: NextRequest, ctx: Ctx) {
  try {
    const schoolId = new URL(req.url).searchParams.get("schoolId");
    const got = await load(req, ctx, schoolId);
    if ("response" in got) return got.response;
    const { user, grade } = got;
    if (await StaffPay.exists({ school: schoolId, grade: grade._id })) return fail("Move everyone on this grade to another grade first");
    await grade.deleteOne();
    await logPayroll(user, schoolId!, { action: "delete", entityType: "pay-grade", entityId: String(grade._id), entityName: grade.name, description: `Deleted pay grade "${grade.name}"` });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[Pay grade delete error]", error);
    return fail("Couldn't delete the pay grade", 500);
  }
}
