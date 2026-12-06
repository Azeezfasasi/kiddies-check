import { withAudit } from "@/app/server/lib/audit";
import { featureGateFor } from "@/app/server/lib/schoolFeatures";
import { type NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/utils/db";
import StaffAttendanceSettings from "@/app/server/models/StaffAttendanceSettings";
import { canManage, getSettings, isId, isTime, readFix } from "@/app/server/lib/staffAttendance";

// PUT /api/staff-attendance/settings  { schoolId, startTime, graceMinutes, schoolDays, timezone, locationCheck: { enabled, lat, lng, radius } }
async function putHandler(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const body = await req.json().catch(() => ({}));
    if (!isId(body.schoolId)) return NextResponse.json({ success: false, message: "schoolId is required" }, { status: 400 });
    await connectDB();
    if (!(await canManage(auth.user, body.schoolId))) {
      return NextResponse.json({ success: false, message: "Only school leaders can change staff sign-in rules" }, { status: 403 });
    }
    const locked = await featureGateFor(req, auth.user, body.schoolId, "staff-attendance");
    if (locked) return locked;
    const bad = (message: string) => NextResponse.json({ success: false, message }, { status: 400 });
    const set: Record<string, unknown> = { updatedBy: auth.user._id };

    if (body.startTime !== undefined) {
      if (!isTime(body.startTime)) return bad("Enter the start time as HH:MM");
      set.startTime = body.startTime;
    }
    if (body.graceMinutes !== undefined) {
      const g = Number(body.graceMinutes);
      if (!Number.isInteger(g) || g < 0 || g > 120) return bad("Grace period must be 0 to 120 minutes");
      set.graceMinutes = g;
    }
    if (body.schoolDays !== undefined) {
      const days = Array.isArray(body.schoolDays) ? [...new Set<number>(body.schoolDays.map(Number))].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort() : [];
      if (!days.length) return bad("Choose at least one school day");
      set.schoolDays = days;
    }
    if (body.timezone !== undefined) {
      try {
        new Intl.DateTimeFormat("en", { timeZone: String(body.timezone) });
      } catch {
        return bad("Unknown time zone");
      }
      set.timezone = String(body.timezone);
    }
    if (body.locationCheck !== undefined) {
      const lc = body.locationCheck || {};
      const radius = Number(lc.radius ?? 200);
      if (!Number.isFinite(radius) || radius < 50 || radius > 2000) return bad("Distance must be 50 to 2000 metres");
      const fix = readFix({ lat: lc.lat, lng: lc.lng, accuracy: 0 });
      if (lc.enabled && !fix) return bad("Set the school's location first: tap “Use my location” while you're at school");
      set.locationCheck = { enabled: !!lc.enabled, lat: fix?.lat, lng: fix?.lng, radius: Math.round(radius) };
    }

    await StaffAttendanceSettings.findOneAndUpdate({ school: body.schoolId }, { $set: set, $setOnInsert: { school: body.schoolId } }, { upsert: true });
    return NextResponse.json({ success: true, settings: await getSettings(body.schoolId) });
  } catch (error) {
    console.error("[Staff attendance settings error]", error);
    return NextResponse.json({ success: false, message: "Couldn't save the settings" }, { status: 500 });
  }
}

export const PUT = withAudit(putHandler);
