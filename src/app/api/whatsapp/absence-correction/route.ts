import { type NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { withAudit } from "@/app/server/lib/audit";
import { markActivityLogged } from "@/app/server/lib/auditContext";
import { featureGate } from "@/app/server/lib/schoolFeatures";
import ActivityLog from "@/app/server/models/ActivityLog";
import SchoolMember from "@/app/server/models/SchoolMember";
import Student from "@/app/server/models/Student";
import { sendAbsenceCorrection } from "@/app/server/lib/whatsapp/alerts";
import { isAcademicAdmin } from "@/utils/roles";

const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });
const ATTENDANCE_ROLES = ["school-leader", "learning-specialist", "teacher"];

/**
 * POST /api/whatsapp/absence-correction { schoolId, studentId, date: "YYYY-MM-DD" }
 * Sends a WhatsApp correction after an absence alert went out and the child is now marked present
 * or late. Anyone who can mark attendance at the school can send it; once per child per day.
 */
async function postHandler(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const user = auth.user;
    const { schoolId, studentId, date } = (await req.json().catch(() => ({}))) as { schoolId?: string; studentId?: string; date?: string };
    if (!schoolId || !studentId || !mongoose.isValidObjectId(schoolId) || !mongoose.isValidObjectId(studentId) || !/^\d{4}-\d{2}-\d{2}$/.test(date || "")) {
      return fail("Missing details", 400);
    }

    // The same people who can mark attendance at this school
    if (!isAcademicAdmin(user.role)) {
      if (!ATTENDANCE_ROLES.includes(user.role)) return fail("Only staff who mark attendance can send a correction", 403);
      const inSchool =
        (user.schoolId && String(user.schoolId) === schoolId) ||
        (user.role !== "learning-specialist" && user.managedSchools?.some((s: unknown) => String(s) === schoolId)) ||
        !!(await SchoolMember.exists({ user: user._id, school: schoolId, status: "active" }));
      if (!inSchool) return fail("Access denied", 403);
    }
    for (const key of ["student-attendance", "whatsapp-alerts"] as const) {
      const locked = await featureGate(user, schoolId, key, "write");
      if (locked) return locked;
    }
    const student = await Student.findOne({ _id: studentId, school: schoolId }).select("firstName lastName").lean<{ firstName?: string; lastName?: string } | null>();
    if (!student) return fail("Student not found", 404);

    const r = await sendAbsenceCorrection({ schoolId, studentId, ymd: date!, actorId: user._id });
    if (!r.ok) return fail(r.message, 409);

    const name = `${student.firstName || ""} ${student.lastName || ""}`.trim();
    await ActivityLog.create({
      user: user._id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      userRole: user.role,
      school: schoolId,
      action: "send",
      entityType: "whatsapp-correction",
      entityId: String(studentId),
      entityName: name,
      description: `Sent a WhatsApp absence correction for ${name} (${date}): ${r.status}`,
    });
    markActivityLogged();
    const sent = ["sent", "delivered", "read"].includes(r.status);
    return NextResponse.json({ success: true, status: r.status, sent, message: sent ? "Correction sent to the parent on WhatsApp" : r.reason || "The correction couldn't be sent on WhatsApp" });
  } catch (error) {
    console.error("[WhatsApp absence correction]", (error as Error)?.message);
    return fail("The correction couldn't be sent. Please try again.", 500);
  }
}

export const POST = withAudit(postHandler);
