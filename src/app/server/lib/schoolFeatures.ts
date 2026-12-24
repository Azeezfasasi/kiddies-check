import { NextResponse } from "next/server";
import mongoose from "mongoose";
import SchoolFeatureSettings from "@/app/server/models/SchoolFeatureSettings";
import SchoolMember from "@/app/server/models/SchoolMember";
import { isPlatformRole } from "@/utils/roles";
import {
  ALL_ON,
  type FeatureLevel,
  type FeatureLevels,
  featureMessage,
  PARENT_ALWAYS_READS,
  SCHOOL_FEATURE_KEYS,
  type SchoolFeatureKey,
} from "@/utils/schoolFeatures";

/**
 * Server side of the per-school feature switches (see src/utils/schoolFeatures.ts).
 * Every API route of a switchable feature calls featureGate() once it knows which school
 * the request is about; GET counts as viewing, anything else as a change.
 */

export type FeatureDetail = { level: FeatureLevel; reason: string; until: Date | null; changedAt: Date | null };
type Loaded = { levels: FeatureLevels; details: Partial<Record<SchoolFeatureKey, FeatureDetail>> };

const TTL_MS = 15_000;
const cache = new Map<string, { at: number; value: Loaded }>();

export function clearFeatureCache(schoolId?: string) {
  if (schoolId) cache.delete(String(schoolId));
  else cache.clear();
}

/** The school's current levels. Entries past their `until` date no longer apply. */
export async function loadSchoolFeatures(schoolId: string): Promise<Loaded> {
  const id = String(schoolId);
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const doc = mongoose.isValidObjectId(id) ? await SchoolFeatureSettings.findOne({ school: id }).select("features").lean<FeatureDoc | null>() : null;
  const value = parseFeatures(doc);
  cache.set(id, { at: Date.now(), value });
  return value;
}

type FeatureDoc = { school?: unknown; features?: { key: string; level: FeatureLevel; reason?: string; until?: Date | null; changedAt?: Date }[] };

function parseFeatures(doc: FeatureDoc | null): Loaded {
  const levels = { ...ALL_ON };
  const details: Loaded["details"] = {};
  const now = Date.now();
  for (const f of doc?.features || []) {
    if (!(SCHOOL_FEATURE_KEYS as string[]).includes(f.key) || f.level === "on") continue;
    if (f.until && new Date(f.until).getTime() <= now) continue;
    const key = f.key as SchoolFeatureKey;
    levels[key] = f.level;
    details[key] = { level: f.level, reason: f.reason || "", until: f.until ?? null, changedAt: f.changedAt ?? null };
  }
  return { levels, details };
}

/** Levels for many schools in one query (schools without settings are all On). */
export async function featureLevelsForSchools(schoolIds: string[]): Promise<Map<string, FeatureLevels>> {
  const docs = await SchoolFeatureSettings.find({ school: { $in: schoolIds.filter((x) => mongoose.isValidObjectId(x)) } }).select("school features").lean<FeatureDoc[]>();
  const bySchool = new Map(docs.map((d) => [String(d.school), d]));
  return new Map(schoolIds.map((id) => [id, parseFeatures(bySchool.get(id) || null).levels]));
}

export const schoolFeatureLevels = async (schoolId: string) => (await loadSchoolFeatures(schoolId)).levels;

type GateUser = { _id?: unknown; role?: string; schoolId?: unknown; managedSchools?: unknown[] } | null | undefined;

/** Platform admins and KiddiesCheck staff roles are never locked out. */
export const bypassesSchoolFeatures = (user: GateUser) => !!user && (user.role === "admin" || isPlatformRole(user.role));

export type GateMode = "read" | "write";
export const modeOf = (req: Request): GateMode => (req.method === "GET" || req.method === "HEAD" ? "read" : "write");

export function featureRefusal(key: SchoolFeatureKey, level: FeatureLevel) {
  const message = featureMessage(key, level);
  return NextResponse.json(
    { success: false, message, error: message, code: level === "off" ? "FEATURE_OFF" : "FEATURE_READ_ONLY", feature: key },
    { status: 403 }
  );
}

/** Is this user allowed to do `mode` with `key` at the school, given its level? */
export function allowedAt(user: GateUser, key: SchoolFeatureKey, level: FeatureLevel, mode: GateMode) {
  if (level === "on" || bypassesSchoolFeatures(user)) return true;
  if (mode !== "read") return false;
  if (level === "read-only") return true;
  return user?.role === "parent" && PARENT_ALWAYS_READS.includes(key);
}

/**
 * Returns a 403 response when the feature is locked for this request, otherwise null.
 * With no school (nothing to check against) it lets the request through.
 */
export async function featureGate(user: GateUser, schoolId: unknown, key: SchoolFeatureKey, mode: GateMode): Promise<Response | null> {
  if (!schoolId || bypassesSchoolFeatures(user)) return null;
  const id = String(schoolId);
  if (!mongoose.isValidObjectId(id)) return null;
  const level = (await schoolFeatureLevels(id))[key];
  return allowedAt(user, key, level, mode) ? null : featureRefusal(key, level);
}

/** featureGate with the mode taken from the request method. */
export const featureGateFor = (req: Request, user: GateUser, schoolId: unknown, key: SchoolFeatureKey) => featureGate(user, schoolId, key, modeOf(req));

/** The schools a user belongs to (account school, managed schools and active memberships). */
export async function homeSchoolsOf(user: GateUser): Promise<string[]> {
  if (!user) return [];
  const ids = new Set<string>();
  if (user.schoolId) ids.add(String(user.schoolId));
  for (const s of user.managedSchools || []) if (s) ids.add(String(s));
  if (user._id) {
    const memberships = await SchoolMember.find({ user: user._id, status: "active" }).select("school").lean<{ school?: unknown }[]>();
    for (const m of memberships) if (m.school) ids.add(String(m.school));
  }
  return [...ids];
}

/**
 * For requests that don't name a school: uses the school the dashboard has selected (X-School-Id)
 * when the user belongs to it, otherwise refuses only when every one of the user's schools has it locked.
 */
export async function featureGateHome(req: Request, user: GateUser, key: SchoolFeatureKey): Promise<Response | null> {
  if (!user || bypassesSchoolFeatures(user)) return null;
  const mode = modeOf(req);
  const schools = await homeSchoolsOf(user);
  if (!schools.length) return null;
  const selected = req.headers.get("x-school-id");
  if (selected && schools.includes(selected)) return featureGate(user, selected, key, mode);
  let refusal: Response | null = null;
  for (const s of schools) {
    const r = await featureGate(user, s, key, mode);
    if (!r) return null;
    refusal = r;
  }
  return refusal;
}

/** Of these schools, the ones where the user may use the feature (for lists that span schools). */
export async function schoolsAllowing(user: GateUser, schoolIds: string[], key: SchoolFeatureKey, mode: GateMode) {
  if (bypassesSchoolFeatures(user)) return schoolIds;
  const out: string[] = [];
  for (const s of schoolIds) if (allowedAt(user, key, (await schoolFeatureLevels(s))[key], mode)) out.push(s);
  return out;
}

/** featureGateFor for routes that only have the signed-in user's id. */
export async function featureGateForUserId(req: Request, userId: unknown, schoolId: unknown, key: SchoolFeatureKey) {
  if (!userId || !schoolId) return null;
  const User = (await import("@/app/server/models/User")).default;
  const user = await User.findById(String(userId)).select("role").lean<{ role?: string } | null>();
  return featureGateFor(req, user, schoolId, key);
}
