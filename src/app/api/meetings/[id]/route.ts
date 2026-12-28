import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/app/server/db/connect";
import MeetingBooking from "@/app/server/models/MeetingBooking";
import MeetingDay from "@/app/server/models/MeetingDay";
import Student from "@/app/server/models/Student";
import User from "@/app/server/models/User";
import { fail } from "@/app/server/lib/payroll";
import { runAfterResponse } from "@/app/server/lib/push/fanout";
import { staffOf } from "@/app/server/lib/staffAttendance";
import {
  announceDay,
  type BookingDoc,
  bookedOn,
  bookingTimes,
  checkRefs,
  childTeachers,
  type DayDoc,
  dayOver,
  dayShape,
  dayTeachers,
  familiesNotBooked,
  idOf,
  inScope,
  isRecorded,
  loadDay,
  meetingAccess,
  nameOf,
  notifyDayCancelled,
  recordRefusal,
  schoolClock,
  schoolOf,
  settingOf,
  slotEnd,
  type StudentDoc,
  teacherMap,
  teacherSlots,
  whereText,
} from "@/app/server/lib/meetings";
import { MeetingInputError, readMeetingDay } from "@/utils/meetings";

type Ctx = { params: Promise<{ id: string }> };
type Person = { _id: unknown; firstName?: string; lastName?: string };
type ClassRef = { _id: unknown; name?: string } | null;

/** After the meeting: whether the family came, and the teacher's notes. */
const recordOf = (b: BookingDoc) => ({ outcome: b.outcome || "", teacherNotes: b.teacherNotes || "", notesAt: b.notesAt || null, notesEditedAt: b.notesEditedAt || null });

/** Fields that can't change once a parent has booked: the slots would move under them. */
const LOCKED = ["date", "startTime", "endTime", "slotMinutes", "gapMinutes"] as const;

/**
 * One child's teachers for the day, each with their slots: free, taken (by another family),
 * blocked (the teacher isn't free), yours (this child's booking) or busy (the parent has another
 * meeting then). Used for the parent's page and when the school books for a parent.
 */
function childView(day: DayDoc, child: StudentDoc & { class?: ClassRef }, ctx: { map: Awaited<ReturnType<typeof teacherMap>>; staff: { id: string; name: string }[]; bookings: BookingDoc[]; parentId: string; tz: string }) {
  const teachers = childTeachers(day, ctx.map, child.class, new Set(ctx.staff.map((s) => s.id)));
  const parentTimes = new Set(ctx.parentId ? ctx.bookings.filter((b) => idOf(b.parent) === ctx.parentId).map((b) => b.time) : []);
  return {
    id: String(child._id),
    name: nameOf(child),
    className: child.class?.name || "",
    hasParent: !!child.parent,
    teachers: teachers
      .map((t) => {
        const mine = ctx.bookings.find((b) => idOf(b.teacher) === t.id && String(b.student) === String(child._id));
        const taken = new Set(ctx.bookings.filter((b) => idOf(b.teacher) === t.id).map((b) => b.time));
        return {
          id: t.id,
          name: ctx.staff.find((s) => s.id === t.id)?.name || "Teacher",
          roles: t.roles,
          away: !!settingOf(day, t.id).away,
          booking: mine ? { id: String(mine._id), time: mine.time, end: slotEnd(day, mine.time), ...bookingTimes(day, mine.time, ctx.tz), format: mine.format, note: mine.note || "", where: whereText(day, mine.format, t.id), ...recordOf(mine) } : null,
          slots: teacherSlots(day, t.id).map((s) => ({
            time: s.time,
            end: s.end,
            state: mine?.time === s.time ? "yours" : taken.has(s.time) ? "taken" : s.blocked ? "blocked" : parentTimes.has(s.time) ? "busy" : "free",
          })),
        };
      })
      .sort((a, b) => (a.roles[0] === "Class teacher" ? -1 : b.roles[0] === "Class teacher" ? 1 : a.name.localeCompare(b.name))),
  };
}

/** GET /api/meetings/:id[?studentId=]  the day as the person needs it (see each branch). */
export async function GET(req: NextRequest, { params }: Ctx) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const { id } = await params;
    await connectDB();
    const day = await loadDay(id);
    if (!day) return fail("Meeting day not found", 404);
    const schoolId = String(day.school);
    const access = await meetingAccess(auth.user, schoolId, "read");
    if (!access.ok) return fail(access.message, access.status);
    if (!access.manages && day.status === "draft") return fail("Meeting day not found", 404);

    const [{ tz }, map, staff, bookings, school] = await Promise.all([schoolClock(schoolId), teacherMap(schoolId), staffOf(schoolId), bookedOn(day._id), schoolOf(schoolId)]);
    const schoolName = school.name || "";
    const me = String(auth.user._id);
    const studentId = new URL(req.url).searchParams.get("studentId");

    // Parents: their children taking part, with each child's teachers and slots
    if (access.who === "parent") {
      const children = await Student.find({ parent: auth.user._id, school: schoolId, isActive: { $ne: false } })
        .select("firstName lastName school class parent")
        .populate("class", "name")
        .lean<(StudentDoc & { class?: ClassRef })[]>();
      const kids = children.filter((c) => inScope(day, c.class));
      if (!kids.length) return fail("Meeting day not found", 404);
      return NextResponse.json({
        success: true,
        schoolName,
        who: "parent",
        canWrite: access.canWrite,
        day: dayShape(day, tz, { forParent: true }),
        children: kids.map((k) => childView(day, k, { map, staff, bookings, parentId: me, tz })),
      });
    }

    // The school booking for a parent: the same view, for one pupil
    if (studentId) {
      if (!access.manages) return fail("Only school leaders and learning specialists can book for a parent", 403);
      if (!mongoose.isValidObjectId(studentId)) return fail("Pupil not found", 404);
      const child = await Student.findById(studentId).select("firstName lastName school class parent isActive").populate("class", "name").lean<(StudentDoc & { class?: ClassRef }) | null>();
      if (!child || String(child.school) !== schoolId || child.isActive === false) return fail("Pupil not found", 404);
      if (!inScope(day, child.class)) return fail(`${child.firstName || "This pupil"}'s class isn't taking part in this meeting day`);
      return NextResponse.json({ success: true, child: childView(day, child, { map, staff, bookings, parentId: idOf(child.parent), tz }) });
    }

    const staffIds = new Set(staff.map((s) => s.id));
    const taking = dayTeachers(day, map, staffIds);
    const studentIds = [...new Set(bookings.map((b) => String(b.student)))];
    const parentIds = [...new Set(bookings.map((b) => idOf(b.parent)).filter(Boolean))];
    const [students, parents] = await Promise.all([
      Student.find({ _id: { $in: studentIds } }).select("firstName lastName class guardian").populate("class", "name").lean<(StudentDoc & { class?: ClassRef })[]>(),
      User.find({ _id: { $in: parentIds } }).select("firstName lastName").lean<Person[]>(),
    ]);
    const studentOf = new Map(students.map((s) => [String(s._id), s]));
    const parentName = (b: BookingDoc) => nameOf(parents.find((p) => String(p._id) === idOf(b.parent))) || studentOf.get(String(b.student))?.guardian?.name || "";
    const bookingRow = (b: BookingDoc) => {
      const s = studentOf.get(String(b.student));
      return {
        id: String(b._id),
        time: b.time,
        end: slotEnd(day, b.time),
        teacherId: idOf(b.teacher),
        teacher: staff.find((t) => t.id === idOf(b.teacher))?.name || "Teacher",
        studentId: String(b.student),
        student: nameOf(s),
        className: s?.class?.name || "",
        parent: parentName(b),
        format: b.format,
        note: b.note || "",
        byStaff: idOf(b.bookedBy) !== idOf(b.parent),
        ...bookingTimes(day, b.time, tz),
        where: whereText(day, b.format, idOf(b.teacher)),
        ...recordOf(b),
        // Recording: the teacher (outcome and notes); leaders and specialists (outcome only)
        canRecord: access.canWrite && !recordRefusal(day, b, tz),
      };
    };

    // Teachers: their own list and settings
    if (!access.manages) {
      if (!taking.has(me)) return fail("You're not taking part in this meeting day", 403);
      const s = settingOf(day, me);
      const mine = bookings.filter((b) => idOf(b.teacher) === me);
      return NextResponse.json({
        success: true,
        schoolName,
        who: access.who,
        canWrite: access.canWrite,
        day: dayShape(day, tz),
        me: { id: me, name: staff.find((x) => x.id === me)?.name || "", roles: [...taking.get(me)!], blocked: s.blocked || [], onlineLink: s.onlineLink || "", away: !!s.away },
        slots: teacherSlots(day, me).map((slot) => {
          const b = mine.find((x) => x.time === slot.time);
          return { time: slot.time, end: slot.end, blocked: slot.blocked, booking: b ? bookingRow(b) : null };
        }),
      });
    }

    // Leaders, learning specialists and admins: the whole day
    const pupilFilter: Record<string, unknown> = { school: schoolId, isActive: { $ne: false } };
    if (day.classes?.length) pupilFilter.class = { $in: day.classes };
    const pupils = await Student.find(pupilFilter).select("firstName lastName class parent").populate("class", "name").sort({ firstName: 1, lastName: 1 }).lean<(StudentDoc & { class?: ClassRef })[]>();
    return NextResponse.json({
      success: true,
      schoolName,
      who: access.who,
      manages: true,
      canWrite: access.canWrite,
      day: dayShape(day, tz),
      locked: bookings.length > 0,
      teachers: [...taking.entries()]
        .map(([t, roles]) => {
          const s = settingOf(day, t);
          const slots = teacherSlots(day, t);
          const booked = bookings.filter((b) => idOf(b.teacher) === t).length;
          return { id: t, name: staff.find((x) => x.id === t)?.name || "Teacher", roles: [...roles], away: !!s.away, blocked: s.blocked || [], onlineLink: s.onlineLink || "", booked, free: slots.filter((x) => !x.blocked).length - booked };
        })
        .sort((a, b) => a.name.localeCompare(b.name)),
      bookings: bookings.map(bookingRow).sort((a, b) => a.time.localeCompare(b.time) || a.teacher.localeCompare(b.teacher)),
      pupils: pupils.map((p) => ({ id: String(p._id), name: nameOf(p), className: p.class?.name || "", hasParent: !!p.parent })),
      families: { pupils: pupils.length, booked: new Set(bookings.map((b) => String(b.student))).size, notBooked: [...(await familiesNotBooked(day)).keys()].length },
      nudgedAt: day.nudgedAt || null,
    });
  } catch (error) {
    console.error("[Meeting day GET error]", error);
    return fail("Couldn't load the meeting day", 500);
  }
}

/**
 * PATCH /api/meetings/:id
 *   { action: "save", ...meeting day }   change the day (dates and times are fixed once anyone has booked)
 *   { action: "publish" }                 a draft goes out: parents of the classes taking part are told
 *   { action: "cancel", reason }          cancels the day and its bookings; parents with bookings are told
 */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    await connectDB();
    const day = await loadDay(id);
    if (!day) return fail("Meeting day not found", 404);
    const schoolId = String(day.school);
    const access = await meetingAccess(auth.user, schoolId, "write");
    if (!access.ok) return fail(access.message, access.status);
    if (!access.manages) return fail("Only school leaders and learning specialists can change meeting days", 403);
    if (day.status === "cancelled") return fail("This meeting day has been cancelled", 409);
    const clock = await schoolClock(schoolId);

    if (body.action === "publish") {
      if (day.status !== "draft") return fail("This meeting day is already published", 409);
      if (dayOver(day, clock.tz)) return fail("This meeting day is over", 409);
      // Booking that would already have closed can't be published
      if (new Date(day.bookingClosesAt) <= new Date()) return fail("Booking for this day has already closed: change when booking closes first", 409);
      const r = await MeetingDay.updateOne({ _id: day._id, status: "draft" }, { $set: { status: "published", publishedAt: new Date(), updatedBy: auth.user._id, openAnnounce: new Date(day.bookingOpensAt) > new Date() ? "pending" : "none" } });
      if (!r.modifiedCount) return fail("This meeting day is already published", 409);
      runAfterResponse("Meeting day announcement", () => announceDay({ ...day, status: "published" }));
      return NextResponse.json({ success: true, message: "Published: parents are being told" });
    }

    if (body.action === "cancel") {
      const reason = String(body.reason ?? "").trim().slice(0, 300);
      const bookings = await bookedOn(day._id);
      if (bookings.some(isRecorded)) return fail("Teachers have recorded meetings on this day, so it can't be cancelled", 409);
      await MeetingDay.updateOne({ _id: day._id }, { $set: { status: "cancelled", cancelledAt: new Date(), updatedBy: auth.user._id } });
      if (bookings.length) await MeetingBooking.updateMany({ day: day._id, status: "booked" }, { $set: { status: "cancelled", cancelledAt: new Date(), cancelledBy: auth.user._id } });
      if (day.status === "published" && !dayOver(day, clock.tz)) runAfterResponse("Meeting day cancelled", () => notifyDayCancelled(day, bookings, reason));
      return NextResponse.json({ success: true, cancelledBookings: bookings.length });
    }

    if (body.action !== "save") return fail("Say what to do: save, publish or cancel");
    const fields = readMeetingDay(body, clock);
    const refs = await checkRefs(schoolId, fields.classes, fields.teachers);
    if (refs) return fail(refs);
    const bookings = await bookedOn(day._id);
    if (bookings.length) {
      const changed = LOCKED.filter((k) => String(fields[k]) !== String(day[k] ?? (k === "gapMinutes" ? 0 : "")));
      if (changed.length) return fail("Parents have already booked, so the date, times and meeting length can't change. Cancel the day and set up a new one instead", 409);
      // Classes or teachers taken out of the day would leave bookings behind
      const next = { ...day, ...fields } as unknown as DayDoc;
      const [map, staff] = await Promise.all([teacherMap(schoolId), staffOf(schoolId)]);
      const staffIds = new Set(staff.map((s) => s.id));
      const students = await Student.find({ _id: { $in: bookings.map((b) => b.student) } }).select("class").lean<StudentDoc[]>();
      const classOf = new Map(students.map((s) => [String(s._id), s.class]));
      const left = bookings.filter((b) => !childTeachers(next, map, classOf.get(String(b.student)), staffIds).some((t) => t.id === idOf(b.teacher)));
      if (left.length) return fail(`${left.length} booking${left.length === 1 ? " is" : "s are"} with classes or teachers you've taken out. Cancel ${left.length === 1 ? "it" : "them"} first, or keep those classes and teachers`, 409);
    }
    // Booking moved to open later than now: parents are told again when it opens
    const later = day.status === "published" && new Date(fields.bookingOpensAt) > new Date();
    // The date or times can only change before anyone books; a new evening-before reminder is then due
    const moved = fields.date !== day.date;
    await MeetingDay.updateOne(
      { _id: day._id },
      { $set: { ...fields, bookingOpensAt: new Date(fields.bookingOpensAt), bookingClosesAt: new Date(fields.bookingClosesAt), updatedBy: auth.user._id, ...(later ? { openAnnounce: "pending" } : {}), ...(moved ? { dayBeforeSentAt: null } : {}) } }
    );
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof MeetingInputError) return fail(error.message);
    console.error("[Meeting day PATCH error]", error);
    return fail("Couldn't save the meeting day", 500);
  }
}

/** DELETE /api/meetings/:id  a draft only (a published day is cancelled instead, so parents are told). */
export async function DELETE(req: NextRequest, { params }: Ctx) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const { id } = await params;
    await connectDB();
    const day = await loadDay(id);
    if (!day) return fail("Meeting day not found", 404);
    const access = await meetingAccess(auth.user, String(day.school), "write");
    if (!access.ok) return fail(access.message, access.status);
    if (!access.manages) return fail("Only school leaders and learning specialists can delete meeting days", 403);
    if (day.status !== "draft") return fail("Only a draft can be deleted: cancel a published day instead, so parents are told", 409);
    await MeetingDay.deleteOne({ _id: day._id, status: "draft" });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[Meeting day DELETE error]", error);
    return fail("Couldn't delete the meeting day", 500);
  }
}
