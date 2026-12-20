import { withAudit } from "@/app/server/lib/audit";
import { authenticateRequest, verifiedUserId } from "@/app/server/lib/requireAccess";
import type { NextRequest } from "next/server";
import Student from "@/app/server/models/Student";
import User from "@/app/server/models/User";
import Class from "@/app/server/models/Class";
import { connectDB } from "@/utils/db";
import crypto from "crypto";
import { canUseAcademics } from "@/app/server/lib/schoolAccess";
import { applyGuardianEmail, normalizeEmail, type GuardianResult } from "@/app/server/lib/parentLinking";

// Helper function to find the next available enrollment number
async function getNextAvailableEnrollmentNo(schoolId, startingNumber = 1) {
  let nextNumber = startingNumber;
  let enrollmentNo = `KIDSTU-${String(nextNumber).padStart(6, '0')}`;
  
  // Keep incrementing until we find a number that doesn't exist
  while (await Student.findOne({ school: schoolId, enrollmentNo })) {
    nextNumber++;
    enrollmentNo = `KIDSTU-${String(nextNumber).padStart(6, '0')}`;
  }
  
  return enrollmentNo;
}

async function postHandler(req: NextRequest) {
  try {
    const userId = await verifiedUserId(req);
    const {
      schoolId,
      firstName,
      lastName,
      email,
      enrollmentNo,
      dateOfBirth,
      gender,
      class: classId,
      guardian,
      address,
      phone,
      medicalInfo,
      photo,
      schoolType,
      inviteParent = true,
    } = await req.json();

    if (!userId || !schoolId || !classId) {
      return Response.json({ error: "User, school, and class information required" }, { status: 401 });
    }

    await connectDB();

    // Staff of this school only (admins and academics platform roles: any school)
    const user = await User.findById(userId);
    if (!(await canUseAcademics(user, schoolId))) {
      return Response.json({ error: "Access denied" }, { status: 403 });
    }

    // Auto-generate or validate enrollment number
    // Normalize input - treat empty/whitespace as no enrollment number
    const trimmedEnrollmentNo = enrollmentNo?.trim?.() || null;
    let generatedEnrollmentNo = null;
    
    if (!trimmedEnrollmentNo) {
      // No enrollment number provided, find the highest one and get next available
      const lastStudent = await Student.findOne({ school: schoolId, enrollmentNo: { $exists: true, $ne: null } })
        .sort({ enrollmentNo: -1 })
        .select("enrollmentNo");
      
      let nextNumber = 1;
      
      if (lastStudent && lastStudent.enrollmentNo) {
        // Extract the number from format KIDSTU-000001
        const match = lastStudent.enrollmentNo.match(/KIDSTU-(\d+)/);
        if (match) {
          nextNumber = parseInt(match[1]) + 1;
        }
      }
      
      // Generate new enrollment number, handling any gaps in sequence
      generatedEnrollmentNo = await getNextAvailableEnrollmentNo(schoolId, nextNumber);
    } else {
      // Enrollment number was provided, normalize it to the full format
      const normalizedEnrollmentNo = trimmedEnrollmentNo.includes('KIDSTU-') 
        ? trimmedEnrollmentNo 
        : `KIDSTU-${String(trimmedEnrollmentNo).padStart(6, '0')}`;
      
      // Check if the normalized enrollment number already exists
      const existingStudent = await Student.findOne({ school: schoolId, enrollmentNo: normalizedEnrollmentNo });
      
      if (existingStudent) {
        // If it exists, extract the number and find the next available one
        const match = normalizedEnrollmentNo.match(/KIDSTU-(\d+)/);
        let startingNumber = 1;
        
        if (match) {
          startingNumber = parseInt(match[1]) + 1;
        }
        
        console.warn(
          `Enrollment number ${normalizedEnrollmentNo} already exists for school ${schoolId}. ` +
          `Auto-assigning next available number.`
        );
        
        generatedEnrollmentNo = await getNextAvailableEnrollmentNo(schoolId, startingNumber);
      } else {
        // Enrollment number is available, use the normalized version
        generatedEnrollmentNo = normalizedEnrollmentNo;
      }
    }

    const newStudent = await Student.create({
      firstName,
      lastName,
      email,
      enrollmentNo: generatedEnrollmentNo,
      dateOfBirth,
      gender,
      class: classId,
      school: schoolId,
      guardian: guardian && typeof guardian === "object" ? { ...guardian, email: normalizeEmail(guardian.email) || undefined } : undefined,
      address,
      phone,
      medicalInfo,
      photo,
      schoolType,
      admissionDate: new Date(),
      createdBy: userId,
    });

    // Generate unique QR code string for the student
    const qrCodeString = `KC-STU-${schoolId}-${newStudent._id.toString()}-${crypto.randomBytes(4).toString("hex")}`.toUpperCase();
    newStudent.qrCode = qrCodeString;
    await newStudent.save();

    // Link the parent's account through the parent / guardian email, or invite them
    let guardianResult: GuardianResult = { status: "none" };
    if (normalizeEmail(guardian?.email)) {
      try {
        guardianResult = await applyGuardianEmail({ studentId: newStudent._id, schoolId, actor: user, invite: inviteParent !== false });
      } catch (linkError) {
        console.error("[Student Parent Link Error]", linkError);
      }
    }

    await newStudent.populate("class", "name level section");
    await newStudent.populate("parent", "firstName lastName email phone");

    // Prepare response message
    const wasEnrollmentAutoAssigned = enrollmentNo && enrollmentNo !== generatedEnrollmentNo;
    let message = "Student created successfully";
    if (wasEnrollmentAutoAssigned) {
      message += `. Enrollment number "${enrollmentNo}" was already taken, auto-assigned "${generatedEnrollmentNo}" instead.`;
    }

    return Response.json(
      { 
        message,
        student: newStudent,
        enrollmentNoAutoAssigned: wasEnrollmentAutoAssigned,
        assignedEnrollmentNo: generatedEnrollmentNo,
        guardianResult,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("[Students Create Error]", error);
    return Response.json({ error: error.message }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  try {
    // One user lookup (authenticateRequest already loads the signed-in user)
    const auth = await authenticateRequest(req);
    const user = "user" in auth ? auth.user : null;
    const userId = user ? String(user._id) : null;
    const schoolId = req.nextUrl.searchParams.get("schoolId");
    const classId = req.nextUrl.searchParams.get("classId");
    const parentId = req.nextUrl.searchParams.get("parentId");

    if (!userId || !schoolId) {
      return Response.json({ error: "User and school information required" }, { status: 401 });
    }

    await connectDB();

    // Staff of this school only: the list includes parents' contact details
    if (!(await canUseAcademics(user, schoolId, "view"))) {
      return Response.json({ error: "Access denied" }, { status: 403 });
    }

    const query: Record<string, unknown> = { school: schoolId };
    const isActiveParam = req.nextUrl.searchParams.get("isActive");
    if (isActiveParam !== null) {
      query.isActive = isActiveParam === "true";
    } else {
      query.isActive = true;
    }
    // Students transferred to another school are inactive here but not deleted: keep them out
    // of the deleted list (and its Restore button)
    if (query.isActive === false) query["transferredOut.at"] = { $exists: false };

    if (classId) {
      query.class = classId;
    }
    if (parentId) {
      query.parent = parentId;
    }

    const students = await Student.find(query)
      .populate("class", "name level section")
      // No parent avatar: no page shows it from this list, and one picture per row made it slow
      .populate("parent", "firstName lastName email phone")
      .sort({ firstName: 1, lastName: 1 })
      .lean(); // plain objects: same JSON, far less CPU than full documents

    return Response.json({ data: students }, { status: 200 });
  } catch (error) {
    console.error("[Students Get Error]", error);
    return Response.json({ error: error.message }, { status: 500 });
  }
}

export const POST = withAudit(postHandler);
