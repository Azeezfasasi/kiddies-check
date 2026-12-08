import StarsRulesSettings from "@/app/server/models/StarsRulesSettings";
import { DEFAULT_STARS_RULES, normalizeRules, type StarsRules } from "@/utils/starsRules";
import { isPlatformRole } from "@/utils/roles";
import { toKey } from "@/app/server/lib/spotlight/period";

/** Admins and KiddiesCheck platform staff (except viewers) can change the stars rules. */
export const canEditStarsRules = (role?: string) => role === "admin" || (isPlatformRole(role) && role !== "viewer");

/** Monday of the week containing `date`, as YYYY-MM-DD. */
export function mondayOf(date = new Date()) {
  const d = new Date(date);
  const day = d.getDay();
  d.setDate(d.getDate() + (day === 0 ? -6 : 1 - day));
  return toKey(d);
}

type Version = { effectiveFrom: string; rules: unknown; by?: unknown; at?: Date };

let cache: { at: number; versions: Version[] } | null = null;
async function versions(): Promise<Version[]> {
  if (cache && Date.now() - cache.at < 15_000) return cache.versions;
  const doc = await StarsRulesSettings.findOne({ key: "global" }).select("versions").lean<{ versions?: Version[] } | null>();
  const v = [...(doc?.versions ?? [])].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  cache = { at: Date.now(), versions: v };
  return v;
}
export const clearStarsRulesCache = () => {
  cache = null;
};

/** The rules for a week (by its first day): the latest version that applies from on or before it. */
export async function rulesFor(weekStart: string): Promise<StarsRules> {
  const found = [...(await versions())].reverse().find((v) => v.effectiveFrom <= weekStart);
  return found ? normalizeRules(found.rules) : DEFAULT_STARS_RULES;
}

/** Saves new rules, applying from this week (replacing any earlier save made this week). */
export async function saveRules(rules: StarsRules, by: unknown) {
  const effectiveFrom = mondayOf();
  const doc = (await StarsRulesSettings.findOne({ key: "global" })) ?? new StarsRulesSettings({ key: "global" });
  const kept = (doc.versions as Version[]).filter((v) => v.effectiveFrom !== effectiveFrom);
  doc.set("versions", [...kept, { effectiveFrom, rules, by, at: new Date() }].slice(-200));
  await doc.save();
  clearStarsRulesCache();
  return effectiveFrom;
}

/** Every saved version, newest first, for the page's history. */
export async function rulesHistory() {
  const doc = await StarsRulesSettings.findOne({ key: "global" })
    .select("versions")
    .populate("versions.by", "firstName lastName")
    .lean<{ versions?: (Version & { by?: { firstName?: string; lastName?: string } | null })[] } | null>();
  return [...(doc?.versions ?? [])]
    .sort((a, b) => +new Date(b.at ?? 0) - +new Date(a.at ?? 0))
    .map((v) => ({
      effectiveFrom: v.effectiveFrom,
      at: v.at ?? null,
      by: v.by ? `${v.by.firstName ?? ""} ${v.by.lastName ?? ""}`.trim() || "Admin" : "Admin",
      rules: normalizeRules(v.rules),
    }));
}
