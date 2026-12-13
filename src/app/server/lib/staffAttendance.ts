import { Types } from "mongoose";
import SchoolMember from "@/app/server/models/SchoolMember";
import User from "@/app/server/models/User";
import StaffAttendanceSettings from "@/app/server/models/StaffAttendanceSettings";
import StaffAttendance from "@/app/server/models/StaffAttendance";
import { canAccessSchool } from "@/app/server/lib/schoolAccess";

/**
 * Staff sign-in register. Staff sign themselves in and out (optionally only near the school),
 * or report themselves away; school leaders see the register and can record or correct any day.
 * Times are kept as real instants; "day" and lateness use the school's own time zone.
 */

export const STAFF_ROLES = ["school-leader", "learning-specialist", "teacher", "staff", "bursar"];
export const AWAY_REASONS = ["sick", "leave", "official", "other"] as const;
export type AwayReason = (typeof AWAY_REASONS)[number];

export class StaffAttendanceError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export type StaffSettings = {
  startTime: string;
  graceMinutes: number;
  schoolDays: number[];
  timezone: string;
  locationCheck: { enabled: boolean; lat?: number; lng?: number; radius: number };
};

export const DEFAULT_SETTINGS: StaffSettings = {
  startTime: "07:45",
  graceMinutes: 15,
  schoolDays: [1, 2, 3, 4, 5],
  timezone: "Africa/Lagos",
  locationCheck: { enabled: false, radius: 200 },
};

export const isId = (v: unknown): v is string => typeof v === "string" && Types.ObjectId.isValid(v);
export const isTime = (v: unknown): v is string => typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
export const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
export const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const validZone = (tz: unknown) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: String(tz) });
    return true;
  } catch {
    return false;
  }
};

export async function getSettings(schoolId: string): Promise<StaffSettings> {
  const s = await StaffAttendanceSettings.findOne({ school: schoolId }).lean<Partial<StaffSettings> | null>();
  return {
    startTime: isTime(s?.startTime) ? s!.startTime! : DEFAULT_SETTINGS.startTime,
    graceMinutes: typeof s?.graceMinutes === "number" ? s.graceMinutes : DEFAULT_SETTINGS.graceMinutes,
    schoolDays: Array.isArray(s?.schoolDays) && s!.schoolDays!.length ? s!.schoolDays! : DEFAULT_SETTINGS.schoolDays,
    timezone: s?.timezone && validZone(s.timezone) ? s.timezone : DEFAULT_SETTINGS.timezone,
    locationCheck: {
      enabled: !!s?.locationCheck?.enabled && typeof s.locationCheck.lat === "number" && typeof s.locationCheck.lng === "number",
      lat: s?.locationCheck?.lat,
      lng: s?.locationCheck?.lng,
      radius: s?.locationCheck?.radius || DEFAULT_SETTINGS.locationCheck.radius,
    },
  };
}

/** The school's local date, weekday and minutes past midnight for an instant. */
export function localParts(tz: string, at = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "short" })
      .formatToParts(at)
      .map((p) => [p.type, p.value])
  );
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday);
  return { day: `${parts.year}-${parts.month}-${parts.day}`, weekday, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}

/** "2026-12-05" + "07:30" in the school's zone → the real instant. */
export function zonedToDate(day: string, hhmm: string, tz: string) {
  const guess = Date.parse(`${day}T${hhmm}:00Z`);
  const p = localParts(tz, new Date(guess));
  const shownAsUtc = Date.parse(`${p.day}T${String(Math.floor(p.minutes / 60)).padStart(2, "0")}:${String(p.minutes % 60).padStart(2, "0")}:00Z`);
  return new Date(guess - (shownAsUtc - guess));
}

export const weekdayOf = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();
export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** Minutes after the start time, and whether that counts as late (after the grace period). */
export function lateness(minutesOfDay: number, s: StaffSettings) {
  const after = minutesOfDay - toMinutes(s.startTime);
  return { late: after > s.graceMinutes, minutesLate: Math.max(0, after) };
}

export function distanceMetres(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

export type Fix = { lat: number; lng: number; accuracy: number };
export function readFix(v: unknown): Fix | null {
  const o = v as Partial<Fix> | null;
  if (!o || typeof o.lat !== "number" || typeof o.lng !== "number" || Math.abs(o.lat) > 90 || Math.abs(o.lng) > 180) return null;
  return { lat: o.lat, lng: o.lng, accuracy: typeof o.accuracy === "number" && o.accuracy >= 0 ? Math.round(o.accuracy) : 0 };
}

/**
 * When the school checks location: the phone must be within the radius, allowing for GPS
 * accuracy (up to 100 m of it). Returns the fix with its distance, or throws a clear message.
 */
export function checkLocation(s: StaffSettings, raw: unknown) {
  if (!s.locationCheck.enabled) return undefined;
  const fix = readFix(raw);
  if (!fix) throw new StaffAttendanceError("Your school checks location when you sign in. Allow location for KiddiesCheck and try again.", 422);
  const distance = distanceMetres(fix, { lat: s.locationCheck.lat!, lng: s.locationCheck.lng! });
  if (distance - Math.min(fix.accuracy, 100) > s.locationCheck.radius) {
    const away = distance >= 1000 ? `${(distance / 1000).toFixed(1)} km` : `${distance} m`;
    throw new StaffAttendanceError(`You seem to be about ${away} from school. Sign in when you get there, or ask a school leader to record it.`, 422);
  }
  return { ...fix, distance };
}

type Scoped = { _id: unknown; role: string; schoolId?: unknown };

/** Is this person on the school's staff? */
export async function isStaffAt(user: Scoped, schoolId: string) {
  if (await SchoolMember.exists({ user: user._id, school: schoolId, status: "active", role: { $in: STAFF_ROLES } })) return true;
  return STAFF_ROLES.includes(user.role) && String(user.schoolId ?? "") === schoolId;
}

/** School leaders (and platform admins) run the register. */
export async function canManage(user: Scoped & { managedSchools?: unknown[] }, schoolId: string) {
  if (user.role === "admin") return true;
  if (user.role !== "school-leader") return false;
  return canAccessSchool(user as Parameters<typeof canAccessSchool>[0], schoolId);
}

/** Everyone on the school's staff, by name. */
export async function staffOf(schoolId: string) {
  const members = await SchoolMember.find({ school: schoolId, status: "active", role: { $in: STAFF_ROLES } })
    .populate<{ user: { _id: Types.ObjectId; firstName?: string; lastName?: string; email?: string; avatar?: string; isActive?: boolean } | null }>("user", "firstName lastName email avatar isActive")
    .lean();
  const seen = new Set<string>();
  const out: { id: string; name: string; email: string; role: string; avatar?: string }[] = [];
  for (const m of members) {
    if (!m.user || m.user.isActive === false || seen.has(String(m.user._id))) continue;
    seen.add(String(m.user._id));
    out.push({ id: String(m.user._id), name: `${m.user.firstName || ""} ${m.user.lastName || ""}`.trim() || m.user.email || "Staff", email: m.user.email || "", role: m.role, avatar: m.user.avatar });
  }
  // Older accounts linked by User.schoolId only
  const legacy = await User.find({ schoolId, role: { $in: STAFF_ROLES }, isActive: { $ne: false } }).select("firstName lastName email role avatar").lean();
  for (const u of legacy) {
    if (seen.has(String(u._id))) continue;
    out.push({ id: String(u._id), name: `${u.firstName || ""} ${u.lastName || ""}`.trim() || u.email || "Staff", email: u.email || "", role: u.role, avatar: u.avatar });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export const MAX_DAYS = 93;

/**
 * The register for a date range (defaults to today): staff, their records and a per-person summary.
 * A past school day with no record counts as absent, but only from the school's first sign-in on.
 */
export async function staffRegister(schoolId: string, fromDay?: string | null, toDay?: string | null) {
  const settings = await getSettings(schoolId);
  const now = localParts(settings.timezone);
  const to = isDay(toDay) ? toDay : now.day;
  const from = isDay(fromDay) ? fromDay : to;
  if (from > to) throw new StaffAttendanceError("The start date must be before the end date");
  const span = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
  if (span > MAX_DAYS) throw new StaffAttendanceError(`Choose up to ${MAX_DAYS} days at a time`);

  const days = Array.from({ length: span }, (_, i) => addDays(from, i));
  const schoolDays = days.filter((d) => settings.schoolDays.includes(weekdayOf(d)));
  const [staff, records, first] = await Promise.all([
    staffOf(schoolId),
    StaffAttendance.find({ school: schoolId, day: { $gte: from, $lte: to } }).lean(),
    StaffAttendance.findOne({ school: schoolId }).sort({ day: 1 }).select("day").lean<{ day: string } | null>(),
  ]);
  // Days before the school's first sign-in aren't held against anyone
  const trackingFrom = first?.day ?? now.day;
  const staffIds = new Set(staff.map((s) => s.id));

  const rows = records
    .filter((r) => staffIds.has(String(r.user)))
    .map((r) => ({
      user: String(r.user),
      day: r.day,
      status: r.status,
      signInAt: r.signInAt ?? null,
      signOutAt: r.signOutAt ?? null,
      minutesLate: r.minutesLate ?? 0,
      awayReason: r.awayReason ?? null,
      note: r.note ?? "",
      source: r.source,
      distance: r.signInLocation?.distance ?? null,
      minutes: r.signInAt && r.signOutAt ? Math.round((+new Date(r.signOutAt) - +new Date(r.signInAt)) / 60000) : null,
    }));

  // Per person over the range: a school day that's over with no record counts as absent
  const pastSchoolDays = schoolDays.filter((d) => d < now.day && d >= trackingFrom);
  const summary = staff.map((s) => {
    const mine = rows.filter((r) => r.user === s.id);
    const onSchoolDays = mine.filter((r) => settings.schoolDays.includes(weekdayOf(r.day)));
    const inDays = onSchoolDays.filter((r) => r.status !== "away");
    const recordedPast = new Set(onSchoolDays.map((r) => r.day));
    // Today only counts once they've signed in, so the rate doesn't dip every morning
    const expected = schoolDays.filter((d) => d >= trackingFrom && (d < now.day || (d === now.day && recordedPast.has(d)))).length;
    return {
      user: s.id,
      present: inDays.filter((r) => r.status === "present").length,
      late: inDays.filter((r) => r.status === "late").length,
      away: onSchoolDays.filter((r) => r.status === "away").length,
      absent: pastSchoolDays.filter((d) => !recordedPast.has(d)).length,
      minutes: mine.reduce((n, r) => n + (r.minutes ?? 0), 0),
      rate: expected ? Math.min(100, Math.round((inDays.length / expected) * 100)) : null,
    };
  });

  return { settings, today: now.day, trackingFrom, from, to, schoolDays, staff, records: rows, summary };
}
