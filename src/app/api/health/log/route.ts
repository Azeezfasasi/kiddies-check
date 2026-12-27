import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/app/server/db/connect";
import HealthRecord from "@/app/server/models/HealthRecord";
import SickBayEntry from "@/app/server/models/SickBayEntry";
import Student from "@/app/server/models/Student";
import { fail } from "@/app/server/lib/payroll";
import { canSeeStudent, healthAccess, logHealth, visibleStudents } from "@/app/server/lib/health";
import { canChangeEntry, canDeleteEntry, entryShape, type EntryDoc, notifySickBayLater, recentDoses, schoolTimeZone } from "@/app/server/lib/sickBay";
import { LEAVES_SCHOOL, medicineWarnings, readSickBayEntry, SickBayInputError } from "@/utils/sickBay";

type StudentDoc = { _id: unknown; firstName?: string; lastName?: string; school: unknown; class?: { _id: unknown; name?: string } | null; parent?: unknown; isActive?: boolean };
type Populated = EntryDoc & { student?: { _id: unknown; firstName?: string; lastName?: string } | null; class?: { _id: unknown; name?: string } | null };

const MAX_ENTRIES = 500;
const DAY_MS = 86_400_000;
const nameOf = (s?: { firstName?: string; lastName?: string } | null) => `${s?.firstName || ""} ${s?.lastName || ""}`.trim();
const date = (v: string | null, fallback: Date) => {
  const d = v ? new Date(v) : fallback;
  return Number.isNaN(d.getTime()) ? fallback : d;
};

/**
 * GET /api/health/log?studentId=&from=&to=        one pupil's log (staff who can see them, or their parent)
 * GET /api/health/log?schoolId=&from=&to=&classId= the school's log for a period (staff), with counts
 * from/to are times (the page sends the start and end of the day in the user's time zone).
 */
export async function GET(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const q = new URL(req.url).searchParams;
    const studentId = q.get("studentId");
    const classId = q.get("classId");
    await connectDB();

    const filter: Record<string, unknown> = {};
    let schoolId: string;
    let access;
    if (studentId) {
      if (!mongoose.isValidObjectId(studentId)) return fail("Pupil not found", 404);
      const student = await Student.findById(studentId).select("school class parent isActive").lean<StudentDoc | null>();
      if (!student) return fail("Pupil not found", 404);
      schoolId = String(student.school);
      access = await healthAccess(auth.user, schoolId, "read");
      if (!access.ok) return fail(access.message, access.status);
      if (!canSeeStudent(access, schoolId, student)) return fail(access.who === "teacher" ? "You can see the log for pupils in the classes and subjects you teach" : "Pupil not found", access.who === "teacher" ? 403 : 404);
      Object.assign(filter, { school: schoolId, student: studentId });
    } else {
      schoolId = q.get("schoolId") || "";
      access = await healthAccess(auth.user, schoolId, "read");
      if (!access.ok) return fail(access.message, access.status);
      if (access.who === "parent") return fail("Choose a child first");
      filter.school = schoolId;
      if (access.classIds) {
        // Teachers: entries for pupils in the classes they lead or teach
        filter.student = { $in: (await Student.find(visibleStudents(access, schoolId)).select("_id").lean<{ _id: unknown }[]>()).map((s) => s._id) };
      }
      if (classId && mongoose.isValidObjectId(classId)) filter.class = classId;
    }
    const now = new Date();
    const to = date(q.get("to"), now);
    const from = date(q.get("from"), new Date(to.getTime() - (studentId ? 30 : 1) * DAY_MS));
    filter.at = { $gte: from, $lte: to };

    const entries = await SickBayEntry.find(filter)
      .sort({ at: -1, createdAt: -1 })
      .limit(MAX_ENTRIES)
      .populate("recordedBy", "firstName lastName")
      .populate("student", "firstName lastName")
      .populate("class", "name")
      .lean<Populated[]>();

    if (!studentId) {
      await logHealth(auth.user, schoolId, { action: "view", entityId: `sick-bay:${schoolId}`, entityName: "Sick bay log", description: "Viewed the sick bay log", entityType: "sick-bay" });
    }
    const ok = access as Extract<typeof access, { ok: true }>;
    return NextResponse.json({
      success: true,
      canLog: ok.who !== "parent" && ok.canEdit,
      timeZone: await schoolTimeZone(schoolId),
      entries: entries.map((e) =>
        entryShape(e, {
          student: { id: e.student?._id ? String(e.student._id) : String(e.student), name: nameOf(e.student) },
          className: e.class?.name || "",
          canChange: canChangeEntry(ok, auth.user._id, e, now.getTime()),
          canDelete: canDeleteEntry(ok),
        })
      ),
      counts: {
        visits: entries.filter((e) => e.kind === "visit").length,
        doses: entries.reduce((n, e) => n + (e.medicines?.length || 0), 0),
        sentHome: entries.filter((e) => LEAVES_SCHOOL.includes(e.outcome)).length,
        pupils: new Set(entries.map((e) => String(e.student?._id || e.student))).size,
      },
    });
  } catch (error) {
    console.error("[Sick bay log GET error]", error);
    return fail("Couldn't load the sick bay log", 500);
  }
}

/**
 * POST /api/health/log
 * { studentId, kind: "visit"|"medicine", at, complaint, temperature, action, medicines: [{name, dose, at}],
 *   outcome, notes, tellParent, confirm }
 * A dose that looks like one of the pupil's allergies, or repeats a recent dose, comes back as 409
 * { warnings } unless confirm is true. The parent is told after the response.
 */
export async function POST(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const body = await req.json().catch(() => ({}));
    const studentId = String(body.studentId || "");
    if (!mongoose.isValidObjectId(studentId)) return fail("Choose a pupil");
    await connectDB();
    const student = await Student.findById(studentId).select("firstName lastName school class parent isActive").lean<StudentDoc | null>();
    if (!student) return fail("Pupil not found", 404);
    const schoolId = String(student.school);
    const access = await healthAccess(auth.user, schoolId, "write");
    if (!access.ok) return fail(access.message, access.status);
    if (access.who === "parent") return fail("The school keeps the sick bay log. Please tell the school if your child took medicine at home.", 403);
    if (!access.canEdit) return fail("You can't add to the sick bay log", 403);
    if (!canSeeStudent(access, schoolId, student)) return fail(access.who === "teacher" ? "You can log visits for pupils in the classes and subjects you teach" : "Pupil not found", access.who === "teacher" ? 403 : 404);

    const entry = readSickBayEntry(body);
    if (entry.medicines.length && body.confirm !== true) {
      const [record, recent, timeZone] = await Promise.all([
        HealthRecord.findOne({ school: schoolId, student: studentId }).select("allergies").lean<{ allergies?: { name: string; severity?: string }[] } | null>(),
        recentDoses(schoolId, studentId, new Date(entry.at)),
        schoolTimeZone(schoolId),
      ]);
      const warnings = medicineWarnings({ firstName: student.firstName || "", medicines: entry.medicines, allergies: record?.allergies || [], recent, timeZone });
      if (warnings.length) return NextResponse.json({ success: false, needsConfirm: true, warnings, message: warnings[0] }, { status: 409 });
    }

    const doc = await SickBayEntry.create({ ...entry, school: schoolId, student: studentId, class: student.class?._id || student.class || null, recordedBy: auth.user._id });
    const name = nameOf(student);
    await logHealth(auth.user, schoolId, {
      action: "create",
      entityId: studentId,
      entityName: name,
      description: entry.kind === "visit" ? `Logged a sick bay visit for ${name}` : `Logged medicine given to ${name}`,
      entityType: "sick-bay",
    });
    notifySickBayLater({ entry: doc, student, schoolId, recorderId: auth.user._id });
    return NextResponse.json({ success: true, id: String(doc._id) }, { status: 201 });
  } catch (error) {
    if (error instanceof SickBayInputError) return fail(error.message);
    console.error("[Sick bay log POST error]", error);
    return fail("Couldn't save this entry", 500);
  }
}
