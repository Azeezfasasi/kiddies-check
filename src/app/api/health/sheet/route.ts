import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/app/server/db/connect";
import Class from "@/app/server/models/Class";
import HealthRecord from "@/app/server/models/HealthRecord";
import School from "@/app/server/models/School";
import Student from "@/app/server/models/Student";
import { fail } from "@/app/server/lib/payroll";
import { healthAccess, type HealthDoc, logHealth, recordShape, visibleStudents } from "@/app/server/lib/health";

type StudentRow = { _id: unknown; firstName?: string; lastName?: string; guardian?: { name?: string; phone?: string; relationship?: string }; medicalInfo?: string };

/**
 * GET /api/health/sheet?schoolId=&classId=
 * Everything the class health sheet prints: every pupil in the class with their record (or the
 * profile notes, before a record exists) and contacts. School staff only, for a class they can
 * see. Each sheet is logged (the class, not what it says).
 */
export async function GET(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const q = new URL(req.url).searchParams;
    const schoolId = q.get("schoolId");
    const classId = q.get("classId");
    await connectDB();
    const access = await healthAccess(auth.user, schoolId, "read");
    if (!access.ok) return fail(access.message, access.status);
    if (access.who === "parent") return fail("The class health sheet is for school staff", 403);
    if (!classId || !mongoose.isValidObjectId(classId)) return fail("Choose a class first");
    if (access.classIds && !access.classIds.includes(classId)) return fail("You can print the health sheet for the classes you lead or teach", 403);

    const [cls, school] = await Promise.all([
      Class.findOne({ _id: classId, school: schoolId }).select("name section").lean<{ name?: string; section?: string } | null>(),
      School.findById(schoolId).select("name").lean<{ name?: string } | null>(),
    ]);
    if (!cls) return fail("Class not found", 404);
    const className = [cls.name, cls.section].filter(Boolean).join(" ").trim();

    const students = await Student.find({ ...visibleStudents(access, schoolId!), class: classId })
      .select("firstName lastName guardian medicalInfo")
      .sort({ firstName: 1, lastName: 1 })
      .lean<StudentRow[]>();
    const records = students.length ? await HealthRecord.find({ school: schoolId, student: { $in: students.map((s) => s._id) } }).lean<HealthDoc[]>() : [];
    const recordOf = new Map(records.map((r) => [String(r.student), r]));

    const pupils = students.map((s) => {
      const r = recordOf.get(String(s._id)) || null;
      const notes = String(s.medicalInfo || "").trim();
      return {
        name: `${s.firstName || ""} ${s.lastName || ""}`.trim(),
        // Before anyone fills in the record, the profile notes still belong on the sheet
        record: r ? recordShape(r) : notes ? recordShape(null, notes) : null,
        guardian: s.guardian?.phone ? { name: s.guardian.name || "Parent or guardian", relationship: s.guardian.relationship || "Guardian", phone: s.guardian.phone } : null,
      };
    });

    await logHealth(auth.user, schoolId!, {
      action: "export",
      entityId: classId,
      entityName: className,
      description: `Printed the class health sheet for ${className || "a class"} (${pupils.length} pupil${pupils.length === 1 ? "" : "s"})`,
    });
    return NextResponse.json({ success: true, school: school?.name || "", className, pupils });
  } catch (error) {
    console.error("[Health sheet error]", error);
    return fail("Couldn't prepare the health sheet", 500);
  }
}
