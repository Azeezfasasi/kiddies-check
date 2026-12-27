import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/app/server/db/connect";
import HealthRecord from "@/app/server/models/HealthRecord";
import Student from "@/app/server/models/Student";
import { fail } from "@/app/server/lib/payroll";
import { healthAccess, type HealthDoc, visibleStudents } from "@/app/server/lib/health";
import { healthHighlights, healthLevel, type HealthLevel } from "@/utils/health";

const MAX_PUPILS = 5000;

/**
 * GET /api/health/flags?schoolId=&classId=&studentId=
 * Health badges for the pupils this person can see, for the register, class lists and profiles:
 * { access, flags: { [studentId]: { level, highlights } } } (pupils with nothing to note are left
 * out). With studentId, also { visible }: whether this person can open that pupil's record.
 * Anyone without access gets { access: false } rather than an error, so pages just show no badges.
 */
export async function GET(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const q = new URL(req.url).searchParams;
    const schoolId = q.get("schoolId");
    const classId = q.get("classId");
    const studentId = q.get("studentId");
    const none = NextResponse.json({ success: true, access: false, flags: {}, ...(studentId ? { visible: false } : {}) });
    if ((classId && !mongoose.isValidObjectId(classId)) || (studentId && !mongoose.isValidObjectId(studentId))) return none;
    await connectDB();
    const access = await healthAccess(auth.user, schoolId, "read");
    if (!access.ok) return none;

    const filter = visibleStudents(access, schoolId!);
    if (classId) filter.class = access.classIds ? (access.classIds.includes(classId) ? classId : { $in: [] }) : classId;
    if (studentId) filter._id = studentId;
    const ids = (await Student.find(filter).select("_id").limit(MAX_PUPILS).lean<{ _id: unknown }[]>()).map((s) => s._id);

    const records = ids.length
      ? await HealthRecord.find({ school: schoolId, student: { $in: ids } }).select("student allergies conditions medicines dietary").lean<HealthDoc[]>()
      : [];
    const flags: Record<string, { level: HealthLevel; highlights: string[] }> = {};
    for (const r of records) {
      const level = healthLevel(r);
      if (level !== "none") flags[String(r.student)] = { level, highlights: healthHighlights(r) };
    }
    return NextResponse.json({ success: true, access: true, flags, ...(studentId ? { visible: ids.length > 0 } : {}) });
  } catch (error) {
    console.error("[Health flags error]", error);
    return fail("Couldn't load health badges", 500);
  }
}
