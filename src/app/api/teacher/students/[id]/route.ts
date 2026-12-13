import { withAudit } from "@/app/server/lib/audit";
import { verifiedUserId } from "@/app/server/lib/requireAccess";
import type { NextRequest } from "next/server";
import Student from "@/app/server/models/Student";
import User from "@/app/server/models/User";
import Class from "@/app/server/models/Class";
import ActivityLog from "@/app/server/models/ActivityLog";
import { connectDB } from "@/utils/db";
import { Types } from "mongoose";
import { canUseAcademics } from "@/app/server/lib/schoolAccess";
import { applyGuardianEmail, normalizeEmail, type GuardianResult } from "@/app/server/lib/parentLinking";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const userId = await verifiedUserId(req);
    const schoolId = req.nextUrl.searchParams.get("schoolId");
    const { id } = await params;

    if (!userId || !schoolId) {
      return Response.json({ error: "User and school information required" }, { status: 401 });
    }

    // Validate ObjectId format
    if (!Types.ObjectId.isValid(userId) || !Types.ObjectId.isValid(id) || !Types.ObjectId.isValid(schoolId)) {
      return Response.json({ error: "Invalid ID format" }, { status: 400 });
    }

    // Connect to database FIRST, before any queries
    await connectDB();

    // Staff of this school only (admins and academics platform roles: any school)
    const user = await User.findById(userId);
    if (!(await canUseAcademics(user, schoolId, "view"))) {
      return Response.json({ error: "Access denied" }, { status: 403 });
    }

    const student = await Student.findOne({ _id: id, school: schoolId }).populate("class", "name level section").populate("parent", "firstName lastName email phone avatar");

    if (!student) {
      return Response.json({ error: "Student not found" }, { status: 404 });
    }

    return Response.json({ student }, { status: 200 });
  } catch (error) {
    console.error("[Student Get Error]", error);
    return Response.json({ error: error.message }, { status: 500 });
  }
}

async function putHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const userId = await verifiedUserId(req);
    const schoolId = req.nextUrl.searchParams.get("schoolId");
    const { id } = await params;
    const { inviteParent, replaceParent, ...updateData } = await req.json();
    if (updateData.guardian && typeof updateData.guardian === "object") {
      updateData.guardian = { ...updateData.guardian, email: normalizeEmail(updateData.guardian.email) || undefined };
    }

    if (!userId || !schoolId) {
      return Response.json({ error: "User and school information required" }, { status: 401 });
    }

    await connectDB();

    // Staff of this school only (admins and academics platform roles: any school)
    const user = await User.findById(userId);
    if (!(await canUseAcademics(user, schoolId))) {
      return Response.json({ error: "Access denied" }, { status: 403 });
    }

    // Check student exists
    const student = await Student.findOne({ _id: id, school: schoolId });
    if (!student) {
      return Response.json({ error: "Student not found" }, { status: 404 });
    }
    // A transferred-out record belongs to the old school's history; reactivating it would put
    // the child at two schools at once
    if (student.transferredOut?.at && updateData.isActive === true) {
      return Response.json({ error: "This student was transferred to another school, so this record can't be reactivated" }, { status: 409 });
    }

    // Check if new enrollment number conflicts
    if (updateData.enrollmentNo && updateData.enrollmentNo !== student.enrollmentNo) {
      const existing = await Student.findOne({ school: schoolId, enrollmentNo: updateData.enrollmentNo });
      if (existing) {
        return Response.json({ error: "Enrollment number already exists" }, { status: 400 });
      }
    }

    let updatedStudent = await Student.findByIdAndUpdate(
      id,
      { ...updateData, updatedAt: new Date() },
      { new: true }
    ).populate("class", "name level section");

    // A new parent / guardian email, or one on a child with no parent yet: link the parent's
    // account or invite them. An unchanged email on a linked child is left alone.
    let guardianResult: GuardianResult = { status: "none" };
    const newEmail = normalizeEmail(updatedStudent?.guardian?.email);
    if (newEmail && (newEmail !== normalizeEmail(student.guardian?.email) || !student.parent || replaceParent === true)) {
      try {
        guardianResult = await applyGuardianEmail({ studentId: id, schoolId, actor: user, invite: inviteParent !== false, replaceParent: replaceParent === true });
        if (guardianResult.status === "linked") updatedStudent = await Student.findById(id).populate("class", "name level section");
      } catch (linkError) {
        console.error("[Student Parent Link Error]", linkError);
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
        action: 'update',
        entityType: 'student',
        entityId: student._id.toString(),
        entityName: `${student.firstName} ${student.lastName}`,
        description: `Updated student information for ${student.firstName} ${student.lastName}`,
        changes: {
          before: {
            enrollmentNo: student.enrollmentNo,
            firstName: student.firstName,
            lastName: student.lastName,
            email: student.email,
            dateOfBirth: student.dateOfBirth,
          },
          after: {
            enrollmentNo: updateData.enrollmentNo || student.enrollmentNo,
            firstName: updateData.firstName || student.firstName,
            lastName: updateData.lastName || student.lastName,
            email: updateData.email || student.email,
            dateOfBirth: updateData.dateOfBirth || student.dateOfBirth,
          }
        },
        status: 'success',
      });
    } catch (logError) {
      console.warn('[Activity Log Error]', logError);
    }

    return Response.json(
      { message: "Student updated successfully", student: updatedStudent, guardianResult },
      { status: 200 }
    );
  } catch (error) {
    console.error("[Student Update Error]", error);
    return Response.json({ error: error.message }, { status: 500 });
  }
}

async function deleteHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const userId = await verifiedUserId(req);
    const schoolId = req.nextUrl.searchParams.get("schoolId");
    const { id } = await params;

    if (!userId || !schoolId) {
      return Response.json({ error: "User and school information required" }, { status: 401 });
    }

    // Validate ObjectId format
    if (!Types.ObjectId.isValid(userId) || !Types.ObjectId.isValid(id) || !Types.ObjectId.isValid(schoolId)) {
      return Response.json({ error: "Invalid ID format" }, { status: 400 });
    }

    // Connect to database FIRST, before any queries
    await connectDB();

    // Staff of this school only (admins and academics platform roles: any school)
    const user = await User.findById(userId);
    if (!(await canUseAcademics(user, schoolId))) {
      return Response.json({ error: "Access denied" }, { status: 403 });
    }

    const student = await Student.findOne({ _id: id, school: schoolId });
    if (!student) {
      return Response.json({ error: "Student not found" }, { status: 404 });
    }

    const hardDelete = req.nextUrl.searchParams.get("hard") === "true";

    if (hardDelete) {
      await Student.findByIdAndDelete(id);
      return Response.json({ message: "Student permanently deleted" }, { status: 200 });
    }

    // Soft delete
    await Student.findByIdAndUpdate(id, { isActive: false });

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
        action: 'delete',
        entityType: 'student',
        entityId: student._id.toString(),
        entityName: `${student.firstName} ${student.lastName}`,
        description: `Deleted student record for ${student.firstName} ${student.lastName}`,
        changes: {
          before: { isActive: true },
          after: { isActive: false }
        },
        status: 'success',
      });
    } catch (logError) {
      console.warn('[Activity Log Error]', logError);
    }

    return Response.json({ message: "Student deleted successfully" }, { status: 200 });
  } catch (error) {
    console.error("[Student Delete Error]", error);
    return Response.json({ error: error.message }, { status: 500 });
  }
}

export const PUT = withAudit(putHandler);
export const DELETE = withAudit(deleteHandler);
