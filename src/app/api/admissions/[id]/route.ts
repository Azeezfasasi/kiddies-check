import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/app/server/db/connect";
import { withAudit } from "@/app/server/lib/audit";
import Class from "@/app/server/models/Class";
import ProspectiveStudent from "@/app/server/models/ProspectiveStudent";
import { fail } from "@/app/server/lib/payroll";
import { AdmissionConflict, admissionsAccess, createEnrolledStudent, moveApplication, schoolToday, staffView, tellFamily } from "@/app/server/lib/admissions";
import { AdmissionInputError, ENDED, normalStatus, readStep, STEP_LIMITS } from "@/utils/admissions";

type Ctx = { params: Promise<{ id: string }> };

type AppRow = {
  _id: unknown;
  school: unknown;
  status?: string;
  history?: { status?: string }[];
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
 * PUT /api/admissions/:id { action, ... }
 *   - a step: "interview" { date, time, minutes, place, note }, "interviewed" { note (staff only) },
 *     "waiting" { note }, "admit" { note, replyBy? }, "not-admitted" { note }, "withdrawn" { note },
 *     "reopen" (undo a decision). `tell` (default true) emails the family; notes are shown to them.
 *   - "note" { text }: a private note for the school's staff
 *   - "enrol" { classId }: for a child whose parent already has an account (added at sign-up)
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
    const by = auth.user._id;
    const now = new Date();

    if (body.action === "note") {
      const text = typeof body.text === "string" ? body.text.replace(/\r\n?/g, "\n").trim().slice(0, STEP_LIMITS.staffNote) : "";
      if (!text) return fail("Write the note first", 400);
      await ProspectiveStudent.updateOne({ _id: app._id }, { $push: { staffNotes: { text, at: now, by } } });
    } else if (body.action === "enrol") {
      if (ENDED.includes(normalStatus(app.status))) return fail("This application has already been decided", 409);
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
      const input = readStep(body, await schoolToday(schoolId));
      const { from } = await moveApplication(app, input, by);
      if (input.tell) tellFamily({ appId: String(app._id), action: input.action, moved: input.action === "interview" && from === "interview" });
    }

    const fresh = await ProspectiveStudent.findById(app._id).populate("classId", "name section").populate("history.by", "firstName lastName").populate("staffNotes.by", "firstName lastName").lean();
    return NextResponse.json({ ok: true, application: staffView(fresh as never) });
  } catch (error) {
    if (error instanceof AdmissionInputError) return fail(error.message, 400);
    if (error instanceof AdmissionConflict) return fail(error.message, 409);
    console.error("[Admissions PUT]", error);
    return fail("Couldn't update the application", 500);
  }
}

export const PUT = withAudit(putHandler);
