import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/app/server/db/connect";
import HealthRecord from "@/app/server/models/HealthRecord";
import Student from "@/app/server/models/Student";
import { fail } from "@/app/server/lib/payroll";
import { canSeeStudent, healthAccess, type HealthDoc, logHealth, recordShape } from "@/app/server/lib/health";
import { changedFields, HealthInputError, listOfFields, readHealthRecord } from "@/utils/health";
import type { GateMode } from "@/app/server/lib/schoolFeatures";
import { notifyHealthChangeLater } from "@/app/server/lib/push/healthAlerts";

type StudentDoc = {
  _id: unknown;
  firstName?: string;
  lastName?: string;
  picture?: string;
  school: unknown;
  class?: { _id: unknown; name?: string } | null;
  parent?: unknown;
  isActive?: boolean;
  guardian?: { name?: string; phone?: string; relationship?: string };
  medicalInfo?: string;
};

type Ctx = { params: Promise<{ studentId: string }> };

/** Loads the pupil and checks the person may see (or change) their record. */
async function load(req: NextRequest, ctx: Ctx, mode: GateMode) {
  const auth = await authenticateRequest(req);
  if ("response" in auth) return { response: auth.response };
  const { studentId } = await ctx.params;
  if (!mongoose.isValidObjectId(studentId)) return { response: fail("Pupil not found", 404) };
  await connectDB();
  const student = await Student.findById(studentId)
    .select("firstName lastName picture school class parent isActive guardian medicalInfo")
    .populate("class", "name")
    .lean<StudentDoc | null>();
  if (!student) return { response: fail("Pupil not found", 404) };
  // The record lives with the school the pupil is at now
  const schoolId = String(student.school);
  const access = await healthAccess(auth.user, schoolId, mode);
  if (!access.ok) return { response: fail(access.message, access.status) };
  if (!canSeeStudent(access, schoolId, student)) {
    return { response: fail(access.who === "teacher" ? "You can see health records for pupils in the classes and subjects you teach" : "Pupil not found", access.who === "teacher" ? 403 : 404) };
  }
  return { user: auth.user, student, schoolId, access };
}

const nameOf = (s: StudentDoc) => `${s.firstName || ""} ${s.lastName || ""}`.trim();

async function reply(student: StudentDoc, schoolId: string, canEdit: boolean, canLog = false) {
  const doc = await HealthRecord.findOne({ school: schoolId, student: student._id })
    .populate("updatedBy", "firstName lastName")
    .lean<(HealthDoc & { updatedBy?: { firstName?: string; lastName?: string } | null }) | null>();
  return NextResponse.json({
    success: true,
    student: {
      id: String(student._id),
      name: nameOf(student),
      picture: student.picture || "",
      className: student.class?.name || "",
      guardian: student.guardian?.phone ? { name: student.guardian.name || "", relationship: student.guardian.relationship || "", phone: student.guardian.phone } : null,
    },
    // Before anyone fills it in, the record starts with the notes on the pupil's profile
    record: recordShape(doc, student.medicalInfo || ""),
    exists: !!doc,
    updatedAt: doc?.updatedAt || null,
    updatedBy: doc?.updatedBy ? `${doc.updatedBy.firstName || ""} ${doc.updatedBy.lastName || ""}`.trim() : "",
    reviewedAt: doc?.reviewedAt || null,
    canEdit,
    // Staff (not parents) add sick bay visits and medicine from the record
    canLog,
  });
}

/** GET /api/health/:studentId  The pupil's full record. Each view is logged (not its contents). */
export async function GET(req: NextRequest, ctx: Ctx) {
  try {
    const r = await load(req, ctx, "read");
    if ("response" in r) return r.response;
    await logHealth(r.user, r.schoolId, {
      action: "view",
      entityId: String(r.student._id),
      entityName: nameOf(r.student),
      description: `Viewed the health record of ${nameOf(r.student)}`,
    });
    return reply(r.student, r.schoolId, r.access.canEdit, r.access.canEdit && r.access.who !== "parent");
  } catch (error) {
    console.error("[Health record GET error]", error);
    return fail("Couldn't load this health record", 500);
  }
}

/**
 * PUT /api/health/:studentId
 * { allergies, conditions, medicines, bloodGroup, genotype, dietary, contacts, doctor, notes }
 * Saves the whole record (staff who can see the pupil, and the pupil's parent). With
 * { reviewed: true } and nothing changed, it only marks the record as checked today. A real change
 * tells the pupil's teachers, and the parent or the school leaders (see healthAlerts).
 */
export async function PUT(req: NextRequest, ctx: Ctx) {
  try {
    const r = await load(req, ctx, "write");
    if ("response" in r) return r.response;
    if (!r.access.canEdit) return fail("You can't change health records", 403);
    const body = await req.json().catch(() => ({}));
    const record = readHealthRecord(body);

    const before = await HealthRecord.findOne({ school: r.schoolId, student: r.student._id }).lean<HealthDoc | null>();
    // Compare with what the form was showing: a new record starts from the profile notes
    const changed = changedFields(before ? recordShape(before) : recordShape(null, r.student.medicalInfo || ""), record);
    const now = new Date();
    const name = nameOf(r.student);

    if (!changed.length && before && body.reviewed !== true) return reply(r.student, r.schoolId, true, r.access.who !== "parent");

    await HealthRecord.updateOne(
      { school: r.schoolId, student: r.student._id },
      { $set: { ...record, updatedBy: r.user._id, reviewedAt: now } },
      { upsert: true, runValidators: true }
    );
    // Keep the old free-text field on the pupil's profile in step with the record's notes
    if (record.notes !== String(r.student.medicalInfo || "").trim()) {
      await Student.updateOne({ _id: r.student._id }, { $set: { medicalInfo: record.notes } });
      r.student.medicalInfo = record.notes;
    }

    await logHealth(r.user, r.schoolId, {
      action: before ? "update" : "create",
      entityId: String(r.student._id),
      entityName: name,
      description: changed.length
        ? `${before ? "Updated" : "Added"} the health record of ${name}: ${listOfFields(changed)}`
        : `Checked the health record of ${name} (no changes)`,
    });
    if (changed.length) notifyHealthChangeLater({ schoolId: r.schoolId, student: r.student, editorId: r.user._id, byParent: r.access.who === "parent" });
    return reply(r.student, r.schoolId, true, r.access.who !== "parent");
  } catch (error) {
    if (error instanceof HealthInputError) return fail(error.message);
    console.error("[Health record PUT error]", error);
    return fail("Couldn't save this health record", 500);
  }
}
