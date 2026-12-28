import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/app/server/db/connect";
import MeetingBooking from "@/app/server/models/MeetingBooking";
import Student from "@/app/server/models/Student";
import { fail } from "@/app/server/lib/payroll";
import { runAfterResponse } from "@/app/server/lib/push/fanout";
import { staffOf } from "@/app/server/lib/staffAttendance";
import { type BookingDoc, idOf, loadDay, meetingAccess, notifyNotes, recordRefusal, schoolClock, type StudentDoc } from "@/app/server/lib/meetings";
import { MeetingInputError, readRecord } from "@/utils/meetings";

type Ctx = { params: Promise<{ bookingId: string }> };

/**
 * PUT /api/meetings/bookings/:bookingId/record { outcome?: "attended" | "no-show" | "", notes? }
 * After the meeting has started, and for a while after the day:
 *   - the teacher who held it: whether the family came, and notes (seen by the parent, school
 *     leaders and learning specialists)
 *   - school leaders, learning specialists and admins: whether the family came
 * The parent is told the first time notes are written.
 */
export async function PUT(req: NextRequest, { params }: Ctx) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const { bookingId } = await params;
    if (!mongoose.isValidObjectId(bookingId)) return fail("Booking not found", 404);
    const body = await req.json().catch(() => ({}));
    await connectDB();
    const booking = await MeetingBooking.findById(bookingId).lean<BookingDoc | null>();
    if (!booking || booking.status !== "booked") return fail("Booking not found", 404);
    const day = await loadDay(String(booking.day));
    if (!day) return fail("Booking not found", 404);
    const schoolId = String(day.school);
    const access = await meetingAccess(auth.user, schoolId, "write");
    if (!access.ok) return fail(access.message, access.status);
    if (access.who === "parent") return fail("Booking not found", 404);
    const me = String(auth.user._id);
    const isTeacher = idOf(booking.teacher) === me;
    if (!isTeacher && !access.manages) return fail("You can record your own meetings only", 403);
    if (!access.canWrite) return fail("Meetings are view-only for your school right now", 403);

    const input = readRecord(body);
    if (input.notes !== undefined && !isTeacher && input.notes !== (booking.teacherNotes || "")) return fail("Only the teacher who held the meeting can write notes", 403);
    const { tz } = await schoolClock(schoolId);
    const refusal = recordRefusal(day, booking, tz);
    if (refusal) return fail(refusal, 409);

    const outcome = input.outcome ?? booking.outcome ?? "";
    const notes = input.notes ?? booking.teacherNotes ?? "";
    if (notes && !outcome) return fail("Say whether the family came first");
    const now = new Date();
    const set: Record<string, unknown> = {};
    if (outcome !== (booking.outcome || "")) Object.assign(set, { outcome, outcomeAt: outcome ? now : null, outcomeBy: outcome ? auth.user._id : null });
    if (notes !== (booking.teacherNotes || "")) Object.assign(set, { teacherNotes: notes, ...(booking.notesAt && booking.teacherNotes ? { notesEditedAt: now } : { notesAt: notes ? now : null }) });
    if (Object.keys(set).length) {
      const u = await MeetingBooking.updateOne({ _id: booking._id, status: "booked" }, { $set: set });
      if (!u.matchedCount) return fail("Booking not found", 404);
    }

    // The parent hears about the notes once; changing them later doesn't send again
    if (notes && !booking.notesToldAt) {
      const student = await Student.findById(booking.student).select("firstName lastName school class parent guardian").lean<StudentDoc | null>();
      if (student) {
        const teacherName = (await staffOf(schoolId)).find((s) => s.id === idOf(booking.teacher))?.name || "Your child's teacher";
        runAfterResponse("Meeting notes alert", () => notifyNotes({ booking: { ...booking, teacherNotes: notes }, day, student, teacherName }));
      }
    }
    return NextResponse.json({ success: true, outcome, notes });
  } catch (error) {
    if (error instanceof MeetingInputError) return fail(error.message);
    console.error("[Meeting record PUT error]", error);
    return fail("Couldn't save the meeting record", 500);
  }
}
