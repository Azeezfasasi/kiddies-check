import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/app/server/db/connect";
import MeetingBooking from "@/app/server/models/MeetingBooking";
import Student from "@/app/server/models/Student";
import { fail } from "@/app/server/lib/payroll";
import { type BookingDoc, checkBooking, clashMessage, idOf, loadDay, meetingAccess, MeetingRefusal, notifyBookingLater, schoolClock, type StudentDoc } from "@/app/server/lib/meetings";
import { MeetingInputError } from "@/utils/meetings";

type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/meetings/:id/bookings { studentId, teacherId, time, format, note }
 * A parent books for their child while booking is open; a leader or learning specialist can book
 * for a parent until the day ends. The parent is told (bell, phone and email).
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const studentId = String(body.studentId || "");
    const teacherId = String(body.teacherId || "");
    if (!mongoose.isValidObjectId(studentId)) return fail("Choose a child");
    if (!mongoose.isValidObjectId(teacherId)) return fail("Choose a teacher");
    await connectDB();
    const day = await loadDay(id);
    if (!day) return fail("Meeting day not found", 404);
    const access = await meetingAccess(auth.user, String(day.school), "write");
    if (!access.ok) return fail(access.message, access.status);
    const student = await Student.findById(studentId).select("firstName lastName school class parent isActive guardian").lean<StudentDoc | null>();
    if (!student) return fail("Pupil not found", 404);
    const { tz } = await schoolClock(String(day.school));
    const checked = await checkBooking({ day, student, teacherId, time: String(body.time || ""), format: body.format, note: body.note, actor: auth.user, access, tz });

    let booking: BookingDoc;
    try {
      const doc = await MeetingBooking.create({
        school: day.school,
        day: day._id,
        teacher: teacherId,
        time: String(body.time),
        student: student._id,
        parent: student.parent || null,
        format: checked.format,
        note: checked.note,
        bookedBy: auth.user._id,
      });
      booking = doc.toObject() as BookingDoc;
    } catch (error) {
      const clash = clashMessage(error, student.firstName || "");
      if (clash) return fail(clash, 409);
      throw error;
    }
    const byStaff = idOf(auth.user._id) !== idOf(student.parent);
    notifyBookingLater({ booking, day, student, teacherName: checked.teacherName, change: byStaff ? "booked-by-school" : "booked" });
    return NextResponse.json({ success: true, id: String(booking._id) }, { status: 201 });
  } catch (error) {
    if (error instanceof MeetingRefusal) return fail(error.message, error.status);
    if (error instanceof MeetingInputError) return fail(error.message);
    console.error("[Meeting booking POST error]", error);
    return fail("Couldn't book the meeting", 500);
  }
}
