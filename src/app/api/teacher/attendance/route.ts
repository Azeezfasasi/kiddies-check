import { withAudit } from "@/app/server/lib/audit";
import { featureGateFor } from "@/app/server/lib/schoolFeatures";
import { authenticateRequest, verifiedUserId } from "@/app/server/lib/requireAccess";
import type { NextRequest } from "next/server";
import Attendance from "@/app/server/models/Attendance";
import Student from "@/app/server/models/Student";
import Class from "@/app/server/models/Class";
import User from "@/app/server/models/User";
import School from "@/app/server/models/School";
import ActivityLog from "@/app/server/models/ActivityLog";
import { connectDB } from "@/utils/db";
import { sendAttendanceNotificationToParent } from "@/app/server/utils/emailService";
import { isAcademicAdmin } from "@/utils/roles";
import SchoolMember from "@/app/server/models/SchoolMember";

// Staff roles that take attendance at their own school
const ATTENDANCE_ROLES = ["school-leader", "learning-specialist", "teacher"];
import type { PopulatedUser } from "@/types/populated";

async function postHandler(req: NextRequest) {
  try {
    const userId = await verifiedUserId(req);
    const { schoolId, studentId, date, status, markedVia, note } = await req.json();

    if (!userId || !schoolId || !studentId || !status) {
      return Response.json({ error: "Missing required fields" }, { status: 400 });
    }

    const user = await User.findById(userId);
    if (!user) {
      return Response.json({ error: "Access denied" }, { status: 403 });
    }

    // Admins and platform academic roles can mark in any school; school staff only in
    // their own school (User.schoolId or an active membership). Parents and view-only
    // roles can't mark attendance.
    await connectDB();

    if (!isAcademicAdmin(user.role)) {
      if (!ATTENDANCE_ROLES.includes(user.role)) {
        return Response.json({ error: "You don't have permission to mark attendance" }, { status: 403 });
      }
      const inSchool =
        (user.schoolId && user.schoolId.toString() === schoolId) ||
        (user.role !== "learning-specialist" && user.managedSchools?.some((sid) => sid.toString() === schoolId)) ||
        !!(await SchoolMember.exists({ user: user._id, school: schoolId, status: "active" }));
      if (!inSchool) {
        return Response.json({ error: "Access denied" }, { status: 403 });
      }
    }

    const locked = await featureGateFor(req, user, schoolId, "student-attendance");
    if (locked) return locked;

    const student = await Student.findOne({ _id: studentId, school: schoolId }).populate<{ parent: PopulatedUser | null }>('parent');
    if (!student) {
      return Response.json({ error: "Student not found" }, { status: 404 });
    }

    const attendanceDate = date ? new Date(date) : new Date();
    attendanceDate.setHours(0, 0, 0, 0);

    const attendance = await Attendance.findOneAndUpdate(
      { student: studentId, school: schoolId, date: attendanceDate },
      {
        status,
        markedBy: userId,
        markedVia: markedVia || "manual",
        note: note || "",
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    // Send notification email to parent if assigned
    if (student.parent && student.parent.email) {
      try {
        const school = await School.findById(schoolId);
        const schoolName = school?.name || "School";
        
        await sendAttendanceNotificationToParent(
          student.parent.email,
          student.parent.firstName || "Parent",
          `${student.firstName} ${student.lastName}`,
          student.picture || null,
          status,
          schoolName,
          new Date() // Current time of marking
        );
        console.log(`[Attendance Email] Sent to parent: ${student.parent.email}`);
      } catch (emailError) {
        console.error(`[Attendance Email Error] Failed to send email to parent:`, emailError);
        // Don't fail the attendance marking if email fails
      }
    }

    // Log activity
    try {
      await ActivityLog.create({
        user: userId,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        userRole: user.role,
        school: schoolId,
        schoolName: user.schoolName,
        action: 'mark-attendance',
        entityType: 'attendance',
        entityId: attendance._id.toString(),
        entityName: `${student.firstName} ${student.lastName}`,
        description: `Marked attendance for ${student.firstName} ${student.lastName} as ${status}`,
        changes: {
          before: null,
          after: { status, date: attendanceDate, markedVia }
        },
        status: 'success',
      });
    } catch (logError) {
      console.warn('[Activity Log Error]', logError);
    }

    return Response.json(
      { message: "Attendance marked successfully", attendance },
      { status: 200 }
    );
  } catch (error) {
    console.error("[Attendance POST Error]", error);
    if (error.code === 11000) {
      return Response.json({ error: "Attendance already recorded for this date" }, { status: 409 });
    }
    return Response.json({ error: error.message }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  try {
    // One user lookup (authenticateRequest already loads the signed-in user)
    const auth = await authenticateRequest(req);
    const authUser = "user" in auth ? auth.user : null;
    const userId = authUser ? String(authUser._id) : null;
    const schoolId = req.nextUrl.searchParams.get("schoolId");
    const studentId = req.nextUrl.searchParams.get("studentId");
    const classId = req.nextUrl.searchParams.get("classId");
    const date = req.nextUrl.searchParams.get("date");
    const startDate = req.nextUrl.searchParams.get("startDate");
    const endDate = req.nextUrl.searchParams.get("endDate");

    if (!userId || !schoolId) {
      return Response.json({ error: "User and school information required" }, { status: 401 });
    }

    const user = authUser;
    if (!user) {
      return Response.json({ error: "Access denied" }, { status: 403 });
    }

    if (!isAcademicAdmin(user.role, "view")) {
      // Only staff who take attendance can read the register (not parents, bursars or other roles)
      if (!ATTENDANCE_ROLES.includes(user.role)) {
        return Response.json({ error: "Access denied" }, { status: 403 });
      }
      const hasAccess =
        (user.schoolId && user.schoolId.toString() === schoolId) ||
        (user.managedSchools && user.managedSchools.some(sid => sid.toString() === schoolId));
      if (!hasAccess) {
        return Response.json({ error: "Access denied" }, { status: 403 });
      }
    }

    await connectDB();
    const locked = await featureGateFor(req, user, schoolId, "student-attendance");
    if (locked) return locked;

    const query: Record<string, unknown> = { school: schoolId };

    if (studentId) query.student = studentId;
    if (date) {
      const d = new Date(date);
      d.setHours(0, 0, 0, 0);
      query.date = d;
    }
    if (startDate && endDate) {
      const s = new Date(startDate);
      const e = new Date(endDate);
      s.setHours(0, 0, 0, 0);
      e.setHours(23, 59, 59, 999);
      query.date = { $gte: s, $lte: e };
    }

    const attendanceQuery = Attendance.find(query)
      .populate({
        path: "student",
        select: "firstName lastName enrollmentNo qrCode class",
        populate: { path: "class", select: "name" },
      })
      .populate("markedBy", "firstName lastName role")
      .sort({ date: -1, createdAt: -1 });

    if (classId) {
      const studentsInClass = await Student.find({ school: schoolId, class: classId, isActive: true }).select("_id").lean();
      const studentIds = new Set(studentsInClass.map((s) => s._id.toString()));
      // Ask the database for this class's students only, rather than the whole school's records
      if (!studentId) attendanceQuery.where("student").in([...studentIds]);
      const records = await attendanceQuery.lean();
      const filtered = records.filter((r) => studentIds.has(r.student?._id?.toString()));
      return Response.json({ data: filtered }, { status: 200 });
    }

    const attendances = await attendanceQuery.lean();
    return Response.json({ data: attendances }, { status: 200 });
  } catch (error) {
    console.error("[Attendance GET Error]", error);
    return Response.json({ error: error.message }, { status: 500 });
  }
}


export const POST = withAudit(postHandler);
