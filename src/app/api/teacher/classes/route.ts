import { withAudit } from "@/app/server/lib/audit";
import { authenticateRequest, verifiedUserId } from "@/app/server/lib/requireAccess";
import type { NextRequest } from "next/server";
import Class from "@/app/server/models/Class";
import Subject from "@/app/server/models/Subject";
import User from "@/app/server/models/User";
import { connectDB } from "@/utils/db";
import { canUseAcademics } from "@/app/server/lib/schoolAccess";
import { legacy, type LegacyClassFields } from "@/types/legacy";

type LeanClass = { _id: { toString(): string }; classTeacher?: { _id: { toString(): string } } | null } & Record<string, unknown>;

async function postHandler(req: NextRequest) {
  try {
    const userId = await verifiedUserId(req);
    const { schoolId, name, level, section, classTeacher, numberOfStudents, description, subjects } = await req.json();

    if (!userId || !schoolId) {
      return Response.json({ error: "User and school information required" }, { status: 401 });
    }

    await connectDB();

    // Staff of this school only (admins and academics platform roles: any school)
    const user = await User.findById(userId);
    if (!(await canUseAcademics(user, schoolId))) {
      return Response.json({ error: "Access denied" }, { status: 403 });
    }

    // Check if class already exists
    const existingClass = await Class.findOne({ school: schoolId, name });
    if (existingClass) {
      return Response.json({ error: "Class with this name already exists" }, { status: 400 });
    }

    const newClass = await Class.create({
      school: schoolId,
      name,
      level: level || "primary",
      section: section || "A",
      classTeacher: classTeacher || userId,
      numberOfStudents: numberOfStudents || 0,
      description,
      subjects: subjects || [],
      createdBy: userId,
    });

    return Response.json(
      { message: "Class created successfully", class: newClass },
      { status: 201 }
    );
  } catch (error) {
    console.error("[Classes Create Error]", error);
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

    if (!userId || !schoolId) {
      return Response.json({ error: "User and school information required" }, { status: 401 });
    }

    await connectDB();

    // Staff of this school only (admins and academics platform roles: any school)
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

    let classes = await Class.find(query)
      .populate("classTeacher", "firstName lastName email")
      .populate("subjects", "name code")
      .sort({ name: 1 })
      .lean<LeanClass[]>(); // plain objects: same JSON, far less CPU than full documents

    // Teachers should only see classes they are assigned to.
    if (user.role === "teacher") {
      let assignedClasses = classes.filter(
        (c) => c.classTeacher && c.classTeacher._id.toString() === userId
      );

      // Fallback: legacy `teacher` field on Class
      if (assignedClasses.length === 0) {
        assignedClasses = classes.filter(
          (c) => legacy<LegacyClassFields>(c).teacher && legacy<LegacyClassFields>(c).teacher.toString() === userId
        );
      }

      // Fallback: classes reached via subjects this teacher teaches
      if (assignedClasses.length === 0) {
        const subjects = await Subject.find({ school: schoolId, teacher: userId }).select("classes").lean<{ classes?: unknown[] }[]>();
        const classIdsFromSubjects = new Set(
          subjects.flatMap((s) => (s.classes || []).map((id) => id.toString()))
        );
        if (classIdsFromSubjects.size > 0) {
          assignedClasses = classes.filter((c) => classIdsFromSubjects.has(c._id.toString()));
        }
      }

      classes = assignedClasses;
    }

    return Response.json({ classes }, { status: 200 });
  } catch (error) {
    console.error("[Classes Get Error]", error);
    return Response.json({ error: error.message }, { status: 500 });
  }
}

export const POST = withAudit(postHandler);
