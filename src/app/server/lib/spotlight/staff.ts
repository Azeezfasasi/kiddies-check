import type { Types } from "mongoose";
import StaffAttendance from "@/app/server/models/StaffAttendance";
import { staffOf } from "@/app/server/lib/staffAttendance";

/**
 * Staff attendance for Spotlight, from the staff sign-in register (StaffAttendance).
 *
 *   staffPresent  staff-days signed in (on time or late), out of expected staff-days:
 *                 roster x working days, less days staff were recorded away (sick, leave,
 *                 official duty), so approved absence doesn't count against a school.
 *   staffOnTime   sign-ins on time, out of all sign-ins.
 *
 * A school only counts from its first staff sign-in onwards, so schools that haven't
 * started using the register show "no data" rather than 0%.
 */

type Id = Types.ObjectId;
const str = (v: unknown) => String(v);
const pct = (num: number, den: number) => (den > 0 ? Math.round((num / den) * 1000) / 10 : null);

interface Rec { school: string; user: string; day: string; status: "present" | "late" | "away" }

export interface StaffFigures {
  staffPresent: number | null;
  staffOnTime: number | null;
  signedIn: number;
  late: number;
  away: number;
  expected: number;
}

export interface StaffData {
  /** Staff on each school's register (school id → user ids). */
  roster: Map<string, Set<string>>;
  /** First day each school used the register. */
  trackedFrom: Map<string, string>;
  /** Figures for these days, optionally limited to some schools and/or people. */
  figures(days: Set<string>, schools?: Set<string> | null, people?: Set<string> | null): StaffFigures;
}

/** Loads the register for the given schools over [from, to] (YYYY-MM-DD). */
export async function loadStaff(schoolIds: Id[], from: string | null, to: string | null): Promise<StaffData> {
  const [records, firsts, rosters] = await Promise.all([
    from && to
      ? StaffAttendance.find({ school: { $in: schoolIds }, day: { $gte: from, $lte: to } }).select("school user day status").lean<{ school: unknown; user: unknown; day: string; status: Rec["status"] }[]>()
      : [],
    StaffAttendance.aggregate<{ _id: unknown; first: string }>([{ $match: { school: { $in: schoolIds } } }, { $group: { _id: "$school", first: { $min: "$day" } } }]),
    Promise.all(schoolIds.map(async (id) => [str(id), new Set((await staffOf(str(id))).map((s) => s.id))] as const)),
  ]);
  const roster = new Map(rosters);
  const trackedFrom = new Map(firsts.map((f) => [str(f._id), f.first]));
  const recs: Rec[] = records.map((r) => ({ school: str(r.school), user: str(r.user), day: r.day, status: r.status }));

  return {
    roster,
    trackedFrom,
    figures(days, schools = null, people = null) {
      let expected = 0, signedIn = 0, late = 0, away = 0;
      for (const [school, staff] of roster) {
        if (schools && !schools.has(school)) continue;
        const first = trackedFrom.get(school);
        if (!first) continue; // this school hasn't started signing in
        const tracked = [...days].filter((d) => d >= first);
        if (!tracked.length) continue;
        const members = people ? [...staff].filter((u) => people.has(u)) : [...staff];
        expected += members.length * tracked.length;
      }
      for (const r of recs) {
        if (!days.has(r.day)) continue;
        if (schools && !schools.has(r.school)) continue;
        if (!roster.get(r.school)?.has(r.user)) continue;
        if (people && !people.has(r.user)) continue;
        const first = trackedFrom.get(r.school);
        if (first && r.day < first) continue;
        if (r.status === "away") away += 1;
        else {
          signedIn += 1;
          if (r.status === "late") late += 1;
        }
      }
      const due = Math.max(0, expected - away);
      return {
        staffPresent: due > 0 ? Math.min(100, pct(signedIn, due) ?? 0) : null,
        staffOnTime: pct(signedIn - late, signedIn),
        signedIn,
        late,
        away,
        expected: due,
      };
    },
  };
}

const n = (v: number) => v.toLocaleString("en-US");

/** The sub-metrics under each staff KPI. */
export function staffDetail(f: StaffFigures) {
  if (f.expected === 0 && f.signedIn === 0) {
    return {
      staffPresent: [{ label: "No staff sign-ins recorded yet", value: "–" }],
      staffOnTime: [{ label: "No staff sign-ins recorded yet", value: "–" }],
    };
  }
  return {
    staffPresent: [
      { label: "Staff-days signed in", value: `${n(f.signedIn)} of ${n(f.expected)}` },
      { label: "Away (sick, leave, duty)", value: n(f.away) },
    ],
    staffOnTime: [
      { label: "On time", value: n(f.signedIn - f.late) },
      { label: "Late", value: n(f.late) },
    ],
  };
}
