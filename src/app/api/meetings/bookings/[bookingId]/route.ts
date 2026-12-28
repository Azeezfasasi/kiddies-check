import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/app/server/db/connect";
import MeetingBooking from "@/app/server/models/MeetingBooking";
import Student from "@/app/server/models/Student";
import { fail } from "@/app/server/lib/payroll";
import { staffOf } from "@/app/server/lib/staffAttendance";
import {
  type BookingDoc,
  checkBooking,
  checkWindow,
  clashMessage,
  idOf,
  isRecorded,
  loadDay,
  meetingAccess,
  MeetingRefusal,
  notifyBookingLater,
  type OkAccess,
  RECORDED_MESSAGE,
  schoolClock,
  type StudentDoc,
} from "@/app/server/lib/meetings";
import { MeetingInputError } from "@/utils/meetings";

type Ctx = { params: Promise<{ bookingId: string }> };

/** The booking, its day and pupil, and the person's access, or a response to send. */
async function load(req: NextRequest, bookingId: string) {
  const auth = await authenticateRequest(req);
  if ("response" in auth) return { response: auth.response };
  if (!mongoose.isValidObjectId(bookingId)) return { response: fail("Booking not found", 404) };
  await connectDB();
  const booking = await MeetingBooking.findById(bookingId).lean<BookingDoc | null>();
  if (!booking || booking.status !== "booked") return { response: fail("Booking not found", 404) };
  const [day, student] = await Promise.all([
    loadDay(String(booking.day)),
    Student.findById(booking.student).select("firstName lastName school class parent isActive guardian").lean<StudentDoc | null>(),
  ]);
  if (!day || !student) return { response: fail("Booking not found", 404) };
  const access = await meetingAccess(auth.user, String(day.school), "write");
  if (!access.ok) return { response: fail(access.message, access.status) };
  const ok = access as OkAccess;
  // Parents: their own child's bookings only
  if (ok.who === "parent" && idOf(student.parent) !== String(auth.user._id)) return { response: fail("Booking not found", 404) };
  if (ok.who !== "parent" && !ok.manages) return { response: fail("Only school leaders and learning specialists can change bookings", 403) };
  if (isRecorded(booking)) return { response: fail(RECORDED_MESSAGE, 409) };
  const { tz } = await schoolClock(String(day.school));
  return { user: auth.user, booking, day, student, access: ok, tz };
}

/**
 * PATCH /api/meetings/bookings/:bookingId { time?, format?, note? }
 * Moves a booking to another of the same teacher's times, or changes the format or note.
 * Parents until booking closes; leaders and specialists until the day ends.
 */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  try {
    const { bookingId } = await params;
    const r = await load(req, bookingId);
    if ("response" in r) return r.response;
    const body = await req.json().catch(() => ({}));
    const teacherId = idOf(r.booking.teacher);
    const time = body.time === undefined ? r.booking.time : String(body.time);
    const checked = await checkBooking({
      day: r.day,
      student: r.student,
      teacherId,
      time,
      format: body.format === undefined ? r.booking.format : body.format,
      note: body.note === undefined ? r.booking.note : body.note,
      actor: r.user,
      access: r.access,
      tz: r.tz,
      existing: r.booking,
    });
    try {
      const u = await MeetingBooking.updateOne({ _id: r.booking._id, status: "booked" }, { $set: { time, format: checked.format, note: checked.note } });
      if (!u.matchedCount) return fail("Booking not found", 404);
    } catch (error) {
      const clash = clashMessage(error, r.student.firstName || "");
      if (clash) return fail(clash, 409);
      throw error;
    }
    const moved = time !== r.booking.time;
    // The parent is told when the time changes (by anyone), and when the school changes anything
    const byStaff = r.access.who !== "parent";
    if (moved || byStaff) notifyBookingLater({ booking: { ...r.booking, time, format: checked.format, note: checked.note }, day: r.day, student: r.student, teacherName: checked.teacherName, change: "moved" });
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof MeetingRefusal) return fail(error.message, error.status);
    if (error instanceof MeetingInputError) return fail(error.message);
    console.error("[Meeting booking PATCH error]", error);
    return fail("Couldn't change the booking", 500);
  }
}

/** DELETE /api/meetings/bookings/:bookingId  cancels it. A booking cancelled by the school is told to the parent. */
export async function DELETE(req: NextRequest, { params }: Ctx) {
  try {
    const { bookingId } = await params;
    const r = await load(req, bookingId);
    if ("response" in r) return r.response;
    checkWindow(r.day, r.access, r.tz);
    const u = await MeetingBooking.updateOne({ _id: r.booking._id, status: "booked" }, { $set: { status: "cancelled", cancelledAt: new Date(), cancelledBy: r.user._id } });
    if (!u.modifiedCount) return fail("Booking not found", 404);
    if (r.access.who !== "parent") {
      const teacherName = (await staffOf(String(r.day.school))).find((s) => s.id === idOf(r.booking.teacher))?.name || "the teacher";
      notifyBookingLater({ booking: r.booking, day: r.day, student: r.student, teacherName, change: "cancelled" });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof MeetingRefusal) return fail(error.message, error.status);
    console.error("[Meeting booking DELETE error]", error);
    return fail("Couldn't cancel the booking", 500);
  }
}
