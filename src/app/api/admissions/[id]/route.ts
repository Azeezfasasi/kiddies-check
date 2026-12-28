import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/app/server/db/connect";
import { withAudit } from "@/app/server/lib/audit";
import Class from "@/app/server/models/Class";
import ProspectiveStudent from "@/app/server/models/ProspectiveStudent";
import { fail } from "@/app/server/lib/payroll";
import { admissionsAccess, createEnrolledStudent, staffView } from "@/app/server/lib/admissions";
import { ENDED, normalStatus } from "@/utils/admissions";

type Ctx = { params: Promise<{ id: string }> };

const REASON_MAX = 1000;

type AppRow = {
  _id: unknown;
  school: unknown;
  status?: string;
  parentId?: unknown;
  firstName?: string;
  lastName?: string;
  dateOfBirth?: Date;
  gender?: string;
  gradeLevel?: string;
  schoolType?: string;
  picture?: string;
  phone?: string;
  email?: string;
};

/**
 * PUT /api/admissions/:id { action, reason?, classId? }
 *   - "not-admitted": the school won't offer a place. The reason, if given, is shown to the family.
 *   - "enrol": for a child whose parent already has an account (added at sign-up): makes the
 *     pupil in the chosen class and links them to the parent.
 * The other steps (interview, waiting list, admitted) and enrolling online applications come next.
 */
async function putHandler(req: NextRequest, { params }: Ctx) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const { id } = await params;
    if (!mongoose.isValidObjectId(id)) return fail("Application not found", 404);
    const body = await req.json().catch(() => ({}));
    await connectDB();
    const app = await ProspectiveStudent.findById(id).lean<AppRow>();
    if (!app) return fail("Application not found", 404);
    const schoolId = String(app.school);
    const access = await admissionsAccess(auth.user, schoolId, "write");
    if (!access.ok) return fail(access.message, access.status);

    const status = normalStatus(app.status);
    if (ENDED.includes(status)) return fail("This application has already been decided", 409);
    const now = new Date();
    const by = auth.user._id;

    if (body.action === "not-admitted") {
      const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, REASON_MAX) : "";
      const r = await ProspectiveStudent.updateOne(
        { _id: app._id, status: app.status },
        { $set: { status: "not-admitted", statusAt: now, rejectionReason: reason, rejectedAt: now, approvedBy: by }, $push: { history: { status: "not-admitted", at: now, by, note: reason } } }
      );
      if (!r.modifiedCount) return fail("Someone else changed this application. Refresh and try again.", 409);
    } else if (body.action === "enrol") {
      if (!app.parentId) return fail("This family doesn't have a KiddiesCheck account yet. Enrolling online applications comes in the next update.", 409);
      if (!mongoose.isValidObjectId(body.classId)) return fail("Choose the class to enrol them in", 400);
      const cls = await Class.findOne({ _id: body.classId, school: schoolId }).select("_id").lean();
      if (!cls) return fail("Choose one of the school's classes", 400);
      // Claim the application first, so two clicks can't make two pupils
      const claimed = await ProspectiveStudent.updateOne({ _id: app._id, status: app.status }, { $set: { status: "enrolled", statusAt: now, classId: body.classId, approvedBy: by, approvedAt: now } });
      if (!claimed.modifiedCount) return fail("Someone else changed this application. Refresh and try again.", 409);
      try {
        const student = await createEnrolledStudent(
          {
            firstName: app.firstName,
            lastName: app.lastName,
            dateOfBirth: app.dateOfBirth,
            gender: app.gender,
            gradeLevel: app.gradeLevel,
            class: body.classId,
            schoolType: app.schoolType,
            picture: app.picture,
            phone: app.phone,
            email: app.email,
            parent: app.parentId,
            parentAssignedAt: now,
            parentAssignedBy: by,
            isActive: true,
          },
          schoolId
        );
        await ProspectiveStudent.updateOne({ _id: app._id }, { $set: { approvedStudentId: student._id, enrollmentNo: student.enrollmentNo }, $push: { history: { status: "enrolled", at: now, by } } });
      } catch (error) {
        // Put the application back as it was
        await ProspectiveStudent.updateOne({ _id: app._id }, { $set: { status: app.status, statusAt: now }, $unset: { approvedAt: 1 } });
        throw error;
      }
    } else {
      return fail("Choose what to do with this application", 400);
    }

    const fresh = await ProspectiveStudent.findById(app._id).populate("classId", "name section").populate("history.by", "firstName lastName").lean();
    return NextResponse.json({ ok: true, application: staffView(fresh as never) });
  } catch (error) {
    console.error("[Admissions PUT]", error);
    return fail("Couldn't update the application", 500);
  }
}

export const PUT = withAudit(putHandler);
