import { withAudit } from "@/app/server/lib/audit";
import { featureGateFor } from "@/app/server/lib/schoolFeatures";
import { type NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/utils/db";
import StaffAttendance from "@/app/server/models/StaffAttendance";
import {
  addDays,
  AWAY_REASONS,
  checkLocation,
  getSettings,
  isId,
  isStaffAt,
  lateness,
  localParts,
  StaffAttendanceError,
  weekdayOf,
} from "@/app/server/lib/staffAttendance";

const fail = (error: unknown) => {
  if (error instanceof StaffAttendanceError) return NextResponse.json({ success: false, message: error.message }, { status: error.status });
  console.error("[Staff attendance (me) error]", error);
  return NextResponse.json({ success: false, message: "Couldn't update your attendance. Please try again." }, { status: 500 });
};

const view = (r: Record<string, unknown> | null) =>
  r && {
    status: r.status,
    signInAt: r.signInAt ?? null,
    signOutAt: r.signOutAt ?? null,
    minutesLate: r.minutesLate ?? 0,
    awayReason: r.awayReason ?? null,
    note: r.note ?? "",
    source: r.source,
    distance: (r.signInLocation as { distance?: number } | undefined)?.distance ?? null,
  };

async function load(req: NextRequest, schoolId: unknown) {
  const auth = await authenticateRequest(req);
  if ("response" in auth) return { response: auth.response };
  if (!isId(schoolId)) return { response: NextResponse.json({ success: false, message: "schoolId is required" }, { status: 400 }) };
  await connectDB();
  const locked = await featureGateFor(req, auth.user, schoolId, "staff-attendance");
  if (locked) return { response: locked };
  return { user: auth.user, schoolId, staff: await isStaffAt(auth.user, schoolId) };
}

// GET /api/staff-attendance/me?schoolId=  → today and this week for the signed-in staff member
export async function GET(req: NextRequest) {
  try {
    const ctx = await load(req, req.nextUrl.searchParams.get("schoolId"));
    if ("response" in ctx) return ctx.response;
    if (!ctx.staff) return NextResponse.json({ success: true, isStaff: false });
    const settings = await getSettings(ctx.schoolId);
    const now = localParts(settings.timezone);
    // Monday to Sunday of this week, school days only
    const monday = addDays(now.day, -((now.weekday + 6) % 7));
    const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i)).filter((d) => settings.schoolDays.includes(weekdayOf(d)));
    const [records, first] = await Promise.all([
      StaffAttendance.find({ school: ctx.schoolId, user: ctx.user._id, day: { $in: [...days, now.day] } }).lean(),
      StaffAttendance.findOne({ school: ctx.schoolId }).sort({ day: 1 }).select("day").lean<{ day: string } | null>(),
    ]);
    const trackingFrom = first?.day ?? now.day;
    const byDay = new Map(records.map((r) => [r.day, r]));
    return NextResponse.json({
      success: true,
      isStaff: true,
      settings: { startTime: settings.startTime, graceMinutes: settings.graceMinutes, locationCheck: settings.locationCheck.enabled, timezone: settings.timezone },
      today: { day: now.day, isSchoolDay: settings.schoolDays.includes(now.weekday), record: view(byDay.get(now.day) ?? null) },
      week: days.map((d) => ({ day: d, weekday: weekdayOf(d), status: byDay.get(d)?.status ?? null, future: d > now.day, tracked: d >= trackingFrom })),
    });
  } catch (error) {
    return fail(error);
  }
}

// POST /api/staff-attendance/me  { schoolId, action: "sign-in" | "sign-out" | "away" | "undo-away", location?, reason?, note? }
async function postHandler(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const ctx = await load(req, body.schoolId);
    if ("response" in ctx) return ctx.response;
    if (!ctx.staff) throw new StaffAttendanceError("Only staff of this school can sign in here", 403);
    const settings = await getSettings(ctx.schoolId);
    const at = new Date();
    const now = localParts(settings.timezone, at);
    const key = { school: ctx.schoolId, user: ctx.user._id, day: now.day };
    const existing = await StaffAttendance.findOne(key);
    const log = (action: string) => ({ by: ctx.user._id, at, action });

    if (body.action === "sign-in") {
      if (existing && existing.status !== "away") throw new StaffAttendanceError("You've already signed in today", 409);
      const signInLocation = checkLocation(settings, body.location);
      const { late, minutesLate } = settings.schoolDays.includes(now.weekday) ? lateness(now.minutes, settings) : { late: false, minutesLate: 0 };
      const doc = await StaffAttendance.findOneAndUpdate(
        key,
        {
          $set: { status: late ? "late" : "present", signInAt: at, minutesLate: late ? minutesLate : 0, signInLocation, source: "self" },
          $unset: { awayReason: 1, note: 1, signOutAt: 1, signOutLocation: 1 },
          $push: { history: log("sign-in") },
        },
        { upsert: true, new: true }
      ).lean();
      return NextResponse.json({ success: true, record: view(doc) });
    }

    if (body.action === "sign-out") {
      if (!existing || !existing.signInAt) throw new StaffAttendanceError("Sign in first", 409);
      if (existing.signOutAt) throw new StaffAttendanceError("You've already signed out today", 409);
      // Location is recorded if the phone shares it, but leaving is never blocked
      let signOutLocation;
      try {
        signOutLocation = checkLocation(settings, body.location);
      } catch {
        signOutLocation = undefined;
      }
      existing.signOutAt = at;
      if (signOutLocation) existing.signOutLocation = signOutLocation;
      existing.history.push(log("sign-out"));
      await existing.save();
      return NextResponse.json({ success: true, record: view(existing.toObject()) });
    }

    if (body.action === "away") {
      if (!AWAY_REASONS.includes(body.reason)) throw new StaffAttendanceError("Choose a reason: sick, leave, official duty or other");
      if (existing && existing.status !== "away") throw new StaffAttendanceError("You've already signed in today", 409);
      const note = typeof body.note === "string" ? body.note.trim().slice(0, 300) : "";
      const doc = await StaffAttendance.findOneAndUpdate(
        key,
        { $set: { status: "away", awayReason: body.reason, note, source: "self" }, $unset: { signInAt: 1, signOutAt: 1, minutesLate: 1 }, $push: { history: log(`away:${body.reason}`) } },
        { upsert: true, new: true }
      ).lean();
      return NextResponse.json({ success: true, record: view(doc) });
    }

    if (body.action === "undo-away") {
      if (!existing || existing.status !== "away") throw new StaffAttendanceError("You haven't reported being away today", 409);
      if (existing.source === "leader") throw new StaffAttendanceError("A school leader recorded this. Ask them to change it.", 403);
      await existing.deleteOne();
      return NextResponse.json({ success: true, record: null });
    }

    throw new StaffAttendanceError("Unknown action");
  } catch (error) {
    return fail(error);
  }
}

export const POST = withAudit(postHandler);
