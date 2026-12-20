import type { NextRequest } from "next/server";
import { Types } from "mongoose";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { canUseAcademics } from "@/app/server/lib/schoolAccess";
import { lookupGuardian } from "@/app/server/lib/parentLinking";
import Student from "@/app/server/models/Student";
import { connectDB } from "@/utils/db";

/**
 * GET /api/teacher/students/guardian-lookup?schoolId=&email=[&studentId=]
 * What saving the student form will do with the parent / guardian email: link an existing
 * parent account, invite a new parent, or skip a staff account. With studentId, also says
 * whether the child already has a different parent.
 */
export async function GET(req: NextRequest) {
  try {
    // One user lookup: authenticateRequest already loads the signed-in user
    const auth = await authenticateRequest(req);
    const user = "user" in auth ? auth.user : null;
    const userId = user ? String(user._id) : null;
    const schoolId = req.nextUrl.searchParams.get("schoolId") || "";
    const email = req.nextUrl.searchParams.get("email") || "";
    const studentId = req.nextUrl.searchParams.get("studentId") || "";
    if (!userId || !Types.ObjectId.isValid(schoolId)) return Response.json({ error: "User and school information required" }, { status: 401 });

    await connectDB();
    if (!(await canUseAcademics(user, schoolId))) return Response.json({ error: "Access denied" }, { status: 403 });

    const result = await lookupGuardian(email);
    let currentParent: { _id: string; name: string } | null = null;
    if (studentId && Types.ObjectId.isValid(studentId)) {
      const student = await Student.findOne({ _id: studentId, school: schoolId }).select("parent").populate("parent", "firstName lastName email").lean<{
        parent?: { _id: unknown; firstName?: string; lastName?: string; email?: string } | null;
      } | null>();
      const p = student?.parent;
      if (p) currentParent = { _id: String(p._id), name: [p.firstName, p.lastName].filter(Boolean).join(" ") || p.email || "Another parent" };
    }
    return Response.json({ ...result, currentParent }, { status: 200 });
  } catch (error) {
    console.error("[Guardian Lookup Error]", error);
    return Response.json({ error: error instanceof Error ? error.message : "Lookup failed" }, { status: 500 });
  }
}
