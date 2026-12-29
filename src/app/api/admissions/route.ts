import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/app/server/db/connect";
import ProspectiveStudent from "@/app/server/models/ProspectiveStudent";
import { fail } from "@/app/server/lib/payroll";
import { admissionsAccess, allClasses, ensureForm, moveLegacy, staffView } from "@/app/server/lib/admissions";
import { getSettings, localParts } from "@/app/server/lib/staffAttendance";
import { STATUSES } from "@/utils/admissions";

const MAX_LISTED = 1000;

/**
 * GET /api/admissions?schoolId=: the school's applications, newest first, with a count for each
 * step, the form's web address and the classes (for enrolling). For school leaders, learning
 * specialists and admins.
 */
export async function GET(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const schoolId = req.nextUrl.searchParams.get("schoolId");
    await connectDB();
    const access = await admissionsAccess(auth.user, schoolId, "read");
    if (!access.ok) return fail(access.message, access.status);
    const school = schoolId as string;

    await moveLegacy(school);
    const [form, rows, classes, settings] = await Promise.all([
      ensureForm(school),
      ProspectiveStudent.find({ school })
        .populate("classId", "name section")
        .populate("history.by", "firstName lastName")
        .populate("staffNotes.by", "firstName lastName")
        .sort({ createdAt: -1 })
        .limit(MAX_LISTED)
        .lean(),
      allClasses(school),
      getSettings(school),
    ]);
    const applications = rows.map((r) => staffView(r as never));
    const stats = Object.fromEntries(STATUSES.map((s) => [s, 0])) as Record<string, number>;
    for (const a of applications) stats[a.status] += 1;

    return NextResponse.json({
      applications,
      stats,
      canEdit: access.canEdit,
      form: { slug: form.slug, isOpen: form.isOpen },
      classes,
      timezone: settings.timezone,
      today: localParts(settings.timezone).day,
    });
  } catch (error) {
    console.error("[Admissions GET]", error);
    return fail("Couldn't load applications", 500);
  }
}
