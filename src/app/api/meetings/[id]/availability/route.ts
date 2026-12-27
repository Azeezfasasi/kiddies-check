import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/app/server/db/connect";
import MeetingDay from "@/app/server/models/MeetingDay";
import { fail } from "@/app/server/lib/payroll";
import { staffOf } from "@/app/server/lib/staffAttendance";
import { bookedOn, dayOver, dayTeachers, idOf, loadDay, meetingAccess, schoolClock, teacherMap, teacherSlots } from "@/app/server/lib/meetings";
import { type Block, clock12, isTime, MeetingInputError, readLink, toMin } from "@/utils/meetings";

type Ctx = { params: Promise<{ id: string }> };
const MAX_BLOCKS = 20;

function readBlocks(v: unknown): Block[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > MAX_BLOCKS) throw new MeetingInputError(`Block out at most ${MAX_BLOCKS} times`);
  return v.map((b) => {
    const start = String((b as Block)?.start || "");
    const end = String((b as Block)?.end || "");
    if (!isTime(start) || !isTime(end) || toMin(end) <= toMin(start)) throw new MeetingInputError("Each blocked time needs a start and a later end");
    return { start, end };
  });
}

/**
 * PUT /api/meetings/:id/availability { teacherId?, blocked: [{start, end}], onlineLink, away }
 * A teacher's own times for the day: when they're not free, their online meeting link, or that
 * they're not taking part. Teachers change their own; leaders and specialists anyone's. A time
 * with a booking can't be blocked: the booking has to be moved or cancelled first.
 */
export async function PUT(req: NextRequest, { params }: Ctx) {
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
    if (access.who === "parent") return fail("Only staff can change a teacher's times", 403);
    const teacherId = String(body.teacherId || auth.user._id);
    if (!mongoose.isValidObjectId(teacherId)) return fail("Choose a teacher");
    if (teacherId !== String(auth.user._id) && !access.manages) return fail("You can change your own times only", 403);
    if (day.status === "cancelled") return fail("This meeting day has been cancelled", 409);
    const { tz } = await schoolClock(schoolId);
    if (dayOver(day, tz)) return fail("This meeting day is over", 409);

    const [map, staff] = await Promise.all([teacherMap(schoolId), staffOf(schoolId)]);
    if (!dayTeachers(day, map, new Set(staff.map((s) => s.id))).has(teacherId)) return fail("That teacher isn't taking part in this meeting day", 403);

    const setting = { teacher: teacherId, blocked: readBlocks(body.blocked), onlineLink: readLink(body.onlineLink), away: body.away === true };
    const next = { ...day, teacherSettings: [...(day.teacherSettings || []).filter((s) => String(s.teacher) !== teacherId), setting] };
    const blockedNow = new Set(teacherSlots(next, teacherId).filter((s) => s.blocked).map((s) => s.time));
    const clashes = (await bookedOn(day._id)).filter((b) => idOf(b.teacher) === teacherId && blockedNow.has(b.time)).map((b) => clock12(b.time));
    if (clashes.length) return fail(`There ${clashes.length === 1 ? "is a booking" : "are bookings"} at ${clashes.join(", ")}. Ask the school to move or cancel ${clashes.length === 1 ? "it" : "them"} first`, 409);

    // Replace this teacher's entry (pull then push, so two teachers saving at once don't overwrite each other)
    await MeetingDay.updateOne({ _id: day._id }, { $pull: { teacherSettings: { teacher: teacherId } } });
    await MeetingDay.updateOne({ _id: day._id }, { $push: { teacherSettings: setting } });
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof MeetingInputError) return fail(error.message);
    console.error("[Meeting availability PUT error]", error);
    return fail("Couldn't save your times", 500);
  }
}
