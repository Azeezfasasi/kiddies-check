import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/app/server/db/connect";
import Class from "@/app/server/models/Class";
import MeetingBooking from "@/app/server/models/MeetingBooking";
import MeetingDay from "@/app/server/models/MeetingDay";
import Student from "@/app/server/models/Student";
import { fail } from "@/app/server/lib/payroll";
import { schoolsAllowing } from "@/app/server/lib/schoolFeatures";
import { staffOf } from "@/app/server/lib/staffAttendance";
import { checkRefs, type DayDoc, dayShape, dayTeachers, inScope, meetingAccess, nameOf, schoolClock, type StudentDoc, teacherMap } from "@/app/server/lib/meetings";
import { MeetingInputError, readMeetingDay } from "@/utils/meetings";

/** Past days stay listed for a school year, so parents can find teachers' notes. */
const RECENT_DAYS = 365;
const daysAgo = (today: string, n: number) => new Date(Date.parse(`${today}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

/**
 * GET /api/meetings?schoolId=   staff: the school's meeting days (teachers: the ones they take part in)
 * GET /api/meetings             parents: meeting days for their children, at any school
 * Upcoming days, and those of the last year.
 */
export async function GET(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    await connectDB();
    const user = auth.user;

    if (user.role === "parent") {
      const children = await Student.find({ parent: user._id, isActive: { $ne: false } })
        .select("firstName lastName school class")
        .populate("class", "name")
        .lean<(StudentDoc & { class?: { _id: unknown; name?: string } | null })[]>();
      const schools = await schoolsAllowing(user, [...new Set(children.map((c) => String(c.school)))], "meetings", "read");
      const clocks = new Map(await Promise.all(schools.map(async (s) => [s, await schoolClock(s)] as const)));
      const earliest = [...clocks.values()].map((c) => daysAgo(c.today, RECENT_DAYS)).sort()[0] || "";
      const days = schools.length
        ? await MeetingDay.find({ school: { $in: schools }, status: { $in: ["published", "cancelled"] }, date: { $gte: earliest } }).sort({ date: 1, startTime: 1 }).lean<DayDoc[]>()
        : [];
      const mine = await MeetingBooking.find({ day: { $in: days.map((d) => d._id) }, parent: user._id }).select("day status teacherNotes").lean<{ day: unknown; status: string; teacherNotes?: string }[]>();
      const out = days
        .map((d) => {
          const kids = children.filter((c) => String(c.school) === String(d.school) && inScope(d, c.class));
          const ours = mine.filter((b) => String(b.day) === String(d._id) && b.status === "booked");
          const booked = ours.length;
          const notes = ours.filter((b) => b.teacherNotes).length;
          // A cancelled day only shows if the parent had bookings on it
          if (!kids.length || (d.status === "cancelled" && !mine.some((b) => String(b.day) === String(d._id)))) return null;
          return { ...dayShape(d, clocks.get(String(d.school))!.tz, { forParent: true }), children: kids.map((k) => ({ id: String(k._id), name: nameOf(k), className: k.class?.name || "" })), booked, notes };
        })
        .filter(Boolean);
      return NextResponse.json({ success: true, who: "parent", days: out });
    }

    const schoolId = new URL(req.url).searchParams.get("schoolId") || "";
    const access = await meetingAccess(user, schoolId, "read");
    if (!access.ok) return fail(access.message, access.status);
    const { tz, today } = await schoolClock(schoolId);
    const filter: Record<string, unknown> = { school: schoolId, date: { $gte: daysAgo(today, RECENT_DAYS) } };
    if (!access.manages) filter.status = { $in: ["published", "cancelled"] };
    let days = await MeetingDay.find(filter).sort({ date: 1, startTime: 1 }).lean<DayDoc[]>();

    const [map, staff, classes] = await Promise.all([teacherMap(schoolId), staffOf(schoolId), access.manages ? Class.find({ school: schoolId }).select("name").sort({ name: 1 }).lean<{ _id: unknown; name?: string }[]>() : []]);
    const staffIds = new Set(staff.map((s) => s.id));
    const me = String(user._id);
    if (!access.manages) days = days.filter((d) => dayTeachers(d, map, staffIds).has(me));
    const counts = await MeetingBooking.aggregate<{ _id: { day: unknown; teacher: unknown }; n: number; open: number }>([
      { $match: { day: { $in: days.map((d) => d._id) }, status: "booked" } },
      {
        $group: {
          _id: { day: "$day", teacher: "$teacher" },
          n: { $sum: 1 },
          // Not yet recorded: no outcome and no notes
          open: { $sum: { $cond: [{ $and: [{ $eq: [{ $ifNull: ["$outcome", ""] }, ""] }, { $eq: [{ $ifNull: ["$teacherNotes", ""] }, ""] }] }, 1, 0] } },
        },
      },
    ]);
    const countOf = (dayId: unknown, teacher?: string, k: "n" | "open" = "n") => counts.filter((c) => String(c._id.day) === String(dayId) && (!teacher || String(c._id.teacher) === teacher)).reduce((n, c) => n + c[k], 0);

    return NextResponse.json({
      success: true,
      who: access.who,
      manages: access.manages,
      canWrite: access.canWrite,
      timeZone: tz,
      today,
      days: days.map((d) => ({
        ...dayShape(d, tz),
        teacherCount: dayTeachers(d, map, staffIds).size,
        booked: access.manages ? countOf(d._id) : countOf(d._id, me),
        toRecord: access.manages ? countOf(d._id, undefined, "open") : countOf(d._id, me, "open"),
      })),
      // For the meeting day form
      classes: classes.map((c) => ({ id: String(c._id), name: c.name || "Class" })),
      teachers: access.manages ? staff.filter((s) => s.role === "teacher" || [...map.values()].some((m) => m.has(s.id))).map((s) => ({ id: s.id, name: s.name })) : [],
    });
  } catch (error) {
    console.error("[Meetings GET error]", error);
    return fail("Couldn't load the meeting days", 500);
  }
}

/** POST /api/meetings { schoolId, ...meeting day }: a new day, as a draft (leaders, specialists, admins). */
export async function POST(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const body = await req.json().catch(() => ({}));
    const schoolId = String(body.schoolId || "");
    await connectDB();
    const access = await meetingAccess(auth.user, schoolId, "write");
    if (!access.ok) return fail(access.message, access.status);
    if (!access.manages) return fail("Only school leaders and learning specialists can set up meeting days", 403);

    const clock = await schoolClock(schoolId);
    const fields = readMeetingDay(body, clock);
    const valid = await checkRefs(schoolId, fields.classes, fields.teachers);
    if (valid) return fail(valid);
    const day = await MeetingDay.create({ ...fields, school: schoolId, status: "draft", createdBy: auth.user._id, updatedBy: auth.user._id });
    return NextResponse.json({ success: true, id: String(day._id) }, { status: 201 });
  } catch (error) {
    if (error instanceof MeetingInputError) return fail(error.message);
    console.error("[Meetings POST error]", error);
    return fail("Couldn't save the meeting day", 500);
  }
}
