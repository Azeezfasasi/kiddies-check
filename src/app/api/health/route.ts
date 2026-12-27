import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/app/server/db/connect";
import HealthRecord from "@/app/server/models/HealthRecord";
import Student from "@/app/server/models/Student";
import { fail } from "@/app/server/lib/payroll";
import { healthAccess, type HealthDoc, visibleStudents } from "@/app/server/lib/health";
import { allowedAt, featureLevelsForSchools } from "@/app/server/lib/schoolFeatures";
import { healthHighlights, healthLevel } from "@/utils/health";

type StudentRow = {
  _id: unknown;
  firstName?: string;
  lastName?: string;
  picture?: string;
  school?: unknown;
  class?: { _id: unknown; name?: string } | null;
  guardian?: { name?: string; phone?: string; relationship?: string };
  medicalInfo?: string;
};

const MAX_PUPILS = 3000;

/**
 * GET /api/health?schoolId=
 * The pupils this person can see, each with a short health summary and the first emergency
 * contacts. Parents get their own children at every school, whatever schoolId says.
 */
export async function GET(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const user = auth.user;
    await connectDB();

    let students: StudentRow[];
    let who: string;
    let canEdit = false;
    let hint = "";
    if (user.role === "parent") {
      who = "parent";
      const mine = await Student.find({ parent: user._id, isActive: { $ne: false } })
        .select("firstName lastName picture school class guardian medicalInfo")
        .populate("class", "name")
        .lean<StudentRow[]>();
      const levels = await featureLevelsForSchools([...new Set(mine.map((s) => String(s.school)))]);
      const levelAt = (s: StudentRow) => levels.get(String(s.school))?.["health-records"] ?? "on";
      students = mine.filter((s) => allowedAt(user, "health-records", levelAt(s), "read"));
      canEdit = students.some((s) => allowedAt(user, "health-records", levelAt(s), "write"));
    } else {
      const schoolId = new URL(req.url).searchParams.get("schoolId");
      const access = await healthAccess(user, schoolId, "read");
      if (!access.ok) return fail(access.message, access.status);
      who = access.who;
      canEdit = access.canEdit;
      if (access.classIds && !access.classIds.length) {
        hint = "You aren't the class teacher of any class or the teacher of any subject yet, so no pupils show here. Ask your school leader to assign you on Class assignment.";
      }
      students = await Student.find(visibleStudents(access, schoolId!))
        .select("firstName lastName picture school class guardian medicalInfo")
        .populate("class", "name")
        .sort({ firstName: 1, lastName: 1 })
        .limit(MAX_PUPILS)
        .lean<StudentRow[]>();
    }

    const records = students.length
      ? await HealthRecord.find({ student: { $in: students.map((s) => s._id) } })
          .select("school student allergies conditions medicines dietary contacts updatedAt reviewedAt")
          .lean<(HealthDoc & { school?: unknown })[]>()
      : [];
    // A pupil's record belongs to the school they're at
    const recordOf = new Map(records.map((r) => [`${r.school}:${r.student}`, r]));

    const pupils = students.map((s) => {
      const r = recordOf.get(`${s.school}:${s._id}`) || null;
      const contacts = (r?.contacts || []).slice(0, 2).map((c) => ({ name: c.name, relationship: c.relationship || "", phone: c.phone }));
      const guardian = s.guardian?.phone ? { name: s.guardian.name || "Parent or guardian", relationship: s.guardian.relationship || "Guardian", phone: s.guardian.phone } : null;
      return {
        id: String(s._id),
        name: `${s.firstName || ""} ${s.lastName || ""}`.trim(),
        picture: s.picture || "",
        classId: s.class?._id ? String(s.class._id) : "",
        className: s.class?.name || "",
        hasRecord: !!r,
        level: healthLevel(r),
        highlights: healthHighlights(r),
        // Notes carried over from the pupil's profile, before anyone has filled in the record
        hasProfileNotes: !r && !!String(s.medicalInfo || "").trim(),
        contacts,
        guardian,
        missingContacts: !contacts.length && !guardian,
        updatedAt: r?.updatedAt || null,
        reviewedAt: r?.reviewedAt || null,
      };
    });

    const classes = [...new Map(pupils.filter((p) => p.classId).map((p) => [p.classId, p.className])).entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

    if (who === "teacher" && !pupils.length && !hint) hint = "There are no pupils in your classes yet.";

    return NextResponse.json({
      success: true,
      who,
      canEdit,
      hint,
      classes,
      pupils,
      counts: {
        total: pupils.length,
        severe: pupils.filter((p) => p.level === "severe").length,
        needs: pupils.filter((p) => p.level !== "none").length,
        missingContacts: pupils.filter((p) => p.missingContacts).length,
      },
    });
  } catch (error) {
    console.error("[Health list error]", error);
    return fail("Couldn't load health records", 500);
  }
}
