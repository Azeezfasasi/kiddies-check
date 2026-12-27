import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/app/server/db/connect";
import HealthRecord from "@/app/server/models/HealthRecord";
import SickBayEntry from "@/app/server/models/SickBayEntry";
import Student from "@/app/server/models/Student";
import { fail } from "@/app/server/lib/payroll";
import { canSeeStudent, healthAccess, logHealth } from "@/app/server/lib/health";
import { canChangeEntry, canDeleteEntry, type EntryDoc, notifySickBayLater, recentDoses, schoolTimeZone } from "@/app/server/lib/sickBay";
import { LEAVES_SCHOOL, medicineKey, medicineWarnings, readSickBayEntry, SickBayInputError } from "@/utils/sickBay";

type StudentDoc = { _id: unknown; firstName?: string; lastName?: string; school: unknown; class?: unknown; parent?: unknown; isActive?: boolean };
type Ctx = { params: Promise<{ id: string }> };
const nameOf = (s: StudentDoc) => `${s.firstName || ""} ${s.lastName || ""}`.trim();

async function load(req: NextRequest, ctx: Ctx) {
  const auth = await authenticateRequest(req);
  if ("response" in auth) return { response: auth.response };
  const { id } = await ctx.params;
  if (!mongoose.isValidObjectId(id)) return { response: fail("Entry not found", 404) };
  await connectDB();
  const entry = await SickBayEntry.findById(id).lean<EntryDoc | null>();
  if (!entry) return { response: fail("Entry not found", 404) };
  const schoolId = String(entry.school);
  const access = await healthAccess(auth.user, schoolId, "write");
  if (!access.ok) return { response: fail(access.message, access.status) };
  const student = await Student.findById(entry.student).select("firstName lastName school class parent isActive").lean<StudentDoc | null>();
  // A pupil who has since moved school: only school-wide staff can still reach the entry
  const sees = student && (canSeeStudent(access, schoolId, student) || access.classIds === null);
  if (!student || !sees || access.who === "parent") return { response: fail("Entry not found", 404) };
  return { user: auth.user, entry, student, schoolId, access };
}

/** PATCH /api/health/log/:id  Correct an entry (same fields as POST; the kind can't change). */
export async function PATCH(req: NextRequest, ctx: Ctx) {
  try {
    const r = await load(req, ctx);
    if ("response" in r) return r.response;
    if (!canChangeEntry(r.access, r.user._id, r.entry)) return fail("Only the person who wrote this entry (on the same day) or a school leader can change it", 403);
    const body = await req.json().catch(() => ({}));
    // A correction keeps the original time window: it may be up to a week old
    const fields = readSickBayEntry({ ...body, kind: r.entry.kind });

    const before = new Set((r.entry.medicines || []).map((m) => medicineKey(m.name)));
    const added = fields.medicines.filter((m) => !before.has(medicineKey(m.name)));
    if (added.length && body.confirm !== true) {
      const [record, recent, timeZone] = await Promise.all([
        HealthRecord.findOne({ school: r.schoolId, student: r.student._id }).select("allergies").lean<{ allergies?: { name: string; severity?: string }[] } | null>(),
        recentDoses(r.schoolId, r.student._id, new Date(fields.at), r.entry._id),
        schoolTimeZone(r.schoolId),
      ]);
      const warnings = medicineWarnings({ firstName: r.student.firstName || "", medicines: added, allergies: record?.allergies || [], recent, timeZone });
      if (warnings.length) return NextResponse.json({ success: false, needsConfirm: true, warnings, message: warnings[0] }, { status: 409 });
    }

    await SickBayEntry.updateOne({ _id: r.entry._id }, { $set: { ...fields, kind: r.entry.kind, updatedBy: r.user._id } }, { runValidators: true });
    const name = nameOf(r.student);
    await logHealth(r.user, r.schoolId, { action: "update", entityId: String(r.student._id), entityName: name, description: `Corrected a sick bay entry for ${name}`, entityType: "sick-bay" });

    // Tell the parent if they haven't been told yet and now should be, or the pupil now has to leave school
    const nowLeaves = LEAVES_SCHOOL.includes(fields.outcome) && !LEAVES_SCHOOL.includes(r.entry.outcome);
    const notToldYet = !r.entry.parentToldAt && fields.tellParent;
    if (nowLeaves || notToldYet) {
      notifySickBayLater({ entry: { _id: r.entry._id, kind: r.entry.kind, at: new Date(fields.at), outcome: fields.outcome, tellParent: fields.tellParent }, student: r.student, schoolId: r.schoolId, recorderId: r.user._id, again: nowLeaves });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof SickBayInputError) return fail(error.message);
    console.error("[Sick bay log PATCH error]", error);
    return fail("Couldn't save this entry", 500);
  }
}

/** DELETE /api/health/log/:id  School leaders, learning specialists and admins only. */
export async function DELETE(req: NextRequest, ctx: Ctx) {
  try {
    const r = await load(req, ctx);
    if ("response" in r) return r.response;
    if (!canDeleteEntry(r.access)) return fail("Only a school leader can delete a sick bay entry", 403);
    await SickBayEntry.deleteOne({ _id: r.entry._id });
    const name = nameOf(r.student);
    await logHealth(r.user, r.schoolId, { action: "delete", entityId: String(r.student._id), entityName: name, description: `Deleted a sick bay entry for ${name}`, entityType: "sick-bay" });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[Sick bay log DELETE error]", error);
    return fail("Couldn't delete this entry", 500);
  }
}
