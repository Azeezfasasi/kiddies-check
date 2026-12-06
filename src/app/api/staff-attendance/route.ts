import { withAudit } from "@/app/server/lib/audit";
import { featureGateFor } from "@/app/server/lib/schoolFeatures";
import { type NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/utils/db";
import StaffAttendance from "@/app/server/models/StaffAttendance";
import {
  AWAY_REASONS,
  canManage,
  getSettings,
  isDay,
  isId,
  isTime,
  lateness,
  localParts,
  staffOf,
  StaffAttendanceError,
  staffRegister,
  toMinutes,
  weekdayOf,
  zonedToDate,
} from "@/app/server/lib/staffAttendance";

const fail = (error: unknown) => {
  if (error instanceof StaffAttendanceError) return NextResponse.json({ success: false, message: error.message }, { status: error.status });
  console.error("[Staff attendance error]", error);
  return NextResponse.json({ success: false, message: "Couldn't load or save staff attendance. Please try again." }, { status: 500 });
};

async function leader(req: NextRequest, schoolId: unknown) {
  const auth = await authenticateRequest(req);
  if ("response" in auth) return { response: auth.response };
  if (!isId(schoolId)) return { response: NextResponse.json({ success: false, message: "schoolId is required" }, { status: 400 }) };
  await connectDB();
  if (!(await canManage(auth.user, schoolId))) {
    return { response: NextResponse.json({ success: false, message: "Only school leaders can see the staff register" }, { status: 403 }) };
  }
  const locked = await featureGateFor(req, auth.user, schoolId, "staff-attendance");
  if (locked) return { response: locked };
  return { user: auth.user, schoolId };
}

// GET /api/staff-attendance?schoolId=&from=YYYY-MM-DD&to=YYYY-MM-DD  (defaults to today)
export async function GET(req: NextRequest) {
  try {
    const ctx = await leader(req, req.nextUrl.searchParams.get("schoolId"));
    if ("response" in ctx) return ctx.response;
    const p = req.nextUrl.searchParams;
    const register = await staffRegister(ctx.schoolId, p.get("from"), p.get("to"));
    return NextResponse.json({ success: true, ...register });
  } catch (error) {
    return fail(error);
  }
}

// POST /api/staff-attendance  { schoolId, userId, day, kind: "in" | "away" | "clear", signIn?, signOut?, awayReason?, note?, reason? }
// A leader records or corrects a day; times are the school's local HH:MM.
async function postHandler(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const ctx = await leader(req, body.schoolId);
    if ("response" in ctx) return ctx.response;
    const settings = await getSettings(ctx.schoolId);
    const now = localParts(settings.timezone);
    if (!isId(body.userId)) throw new StaffAttendanceError("Choose a staff member");
    if (!isDay(body.day)) throw new StaffAttendanceError("Choose a date");
    if (body.day > now.day) throw new StaffAttendanceError("You can't record a day that hasn't happened yet");
    const staff = await staffOf(ctx.schoolId);
    if (!staff.some((s) => s.id === body.userId)) throw new StaffAttendanceError("That person isn't on this school's staff", 404);
    const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 200) : "";
    const key = { school: ctx.schoolId, user: body.userId, day: body.day };
    const entry = (action: string) => ({ by: ctx.user._id, at: new Date(), action, reason });

    if (body.kind === "clear") {
      await StaffAttendance.deleteOne(key);
      return NextResponse.json({ success: true, record: null });
    }

    if (body.kind === "away") {
      if (!AWAY_REASONS.includes(body.awayReason)) throw new StaffAttendanceError("Choose a reason: sick, leave, official duty or other");
      const note = typeof body.note === "string" ? body.note.trim().slice(0, 300) : "";
      await StaffAttendance.findOneAndUpdate(
        key,
        { $set: { status: "away", awayReason: body.awayReason, note, source: "leader" }, $unset: { signInAt: 1, signOutAt: 1, minutesLate: 1 }, $push: { history: entry(`leader-away:${body.awayReason}`) } },
        { upsert: true }
      );
      return NextResponse.json({ success: true });
    }

    if (body.kind === "in") {
      if (!isTime(body.signIn)) throw new StaffAttendanceError("Enter the time they arrived");
      if (body.signOut !== undefined && body.signOut !== "" && !isTime(body.signOut)) throw new StaffAttendanceError("Enter a valid leaving time");
      if (isTime(body.signOut) && toMinutes(body.signOut) <= toMinutes(body.signIn)) throw new StaffAttendanceError("The leaving time must be after the arrival time");
      const isSchoolDay = settings.schoolDays.includes(weekdayOf(body.day));
      const { late, minutesLate } = isSchoolDay ? lateness(toMinutes(body.signIn), settings) : { late: false, minutesLate: 0 };
      const set: Record<string, unknown> = {
        status: late ? "late" : "present",
        signInAt: zonedToDate(body.day, body.signIn, settings.timezone),
        minutesLate: late ? minutesLate : 0,
        source: "leader",
      };
      const unset: Record<string, 1> = { awayReason: 1, note: 1 };
      if (isTime(body.signOut)) set.signOutAt = zonedToDate(body.day, body.signOut, settings.timezone);
      else unset.signOutAt = 1;
      await StaffAttendance.findOneAndUpdate(key, { $set: set, $unset: unset, $push: { history: entry("leader-in") } }, { upsert: true });
      return NextResponse.json({ success: true });
    }

    throw new StaffAttendanceError("kind must be in, away or clear");
  } catch (error) {
    return fail(error);
  }
}

export const POST = withAudit(postHandler);
