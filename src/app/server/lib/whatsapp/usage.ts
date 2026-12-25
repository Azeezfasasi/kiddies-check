import mongoose from "mongoose";
import School from "@/app/server/models/School";
import SchoolMember from "@/app/server/models/SchoolMember";
import WhatsAppMessage from "@/app/server/models/WhatsAppMessage";
import WhatsAppSettings from "@/app/server/models/WhatsAppSettings";
import { sendEmailViaBrevo } from "@/app/server/utils/brevoEmailService";
import { estimateLabel, lagosMonthStart, monthKey, usageLevel } from "@/utils/whatsappDelivery";
import { whatsappConfig } from "./config";

/**
 * Monthly limits and cost. Each school may send up to its limit of WhatsApp messages per Lagos
 * calendar month (set by a platform admin, or the platform default). Leaders are told once at 80%
 * and once when the limit is reached; after that alerts go by email until the next month.
 */

type Id = mongoose.Types.ObjectId | string;

/** Messages that count: sent, or possibly sent (Meta doesn't charge for failed ones). */
export const COUNTED = ["sent", "delivered", "read", "unknown"];

/** The school's limit: its own if an admin set one, otherwise the platform default. */
export async function schoolLimit(schoolId: Id) {
  const s = await WhatsAppSettings.findOne({ school: schoolId }).select("monthlyLimit").lean<{ monthlyLimit?: number | null } | null>();
  return typeof s?.monthlyLimit === "number" ? s.monthlyLimit : whatsappConfig().defaultMonthlyLimit;
}

/** This month's messages and estimated cost for one school. */
export async function monthlyUsage(schoolId: Id, now = new Date()) {
  const [row] = await WhatsAppMessage.aggregate<{ n: number; cost: number }>([
    { $match: { school: new mongoose.Types.ObjectId(String(schoolId)), status: { $in: COUNTED }, sentAt: { $gte: lagosMonthStart(now) } } },
    { $group: { _id: null, n: { $sum: 1 }, cost: { $sum: { $ifNull: ["$estimatedCost", 0] } } } },
  ]);
  const limit = await schoolLimit(schoolId);
  return { month: monthKey(now), ...usageLevel(row?.n || 0, limit), estimatedCost: Math.round((row?.cost || 0) * 100) / 100 };
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

async function emailLeaders(schoolId: Id, subject: string, text: string) {
  try {
    const members = await SchoolMember.find({ school: schoolId, role: "school-leader", status: "active", user: { $ne: null } })
      .populate("user", "email isActive")
      .lean<{ user?: { email?: string; isActive?: boolean } | null }[]>();
    const to = [...new Set(members.map((m) => (m.user?.isActive === false ? "" : m.user?.email || "")).filter(Boolean))];
    if (!to.length) return;
    await sendEmailViaBrevo({ to, subject, htmlContent: `<p>${esc(text)}</p><p>Open Dashboard &gt; WhatsApp Alerts in Kiddies Check to see this month's messages.</p>`, textContent: text });
  } catch (error) {
    console.error("[WhatsApp limit notice failed]", (error as Error)?.message);
  }
}

/** Tells the school's leaders once a month at 80% and once when the limit is reached. */
export async function noticeLimit(schoolId: Id, used: number, limit: number, now = new Date()) {
  const level = usageLevel(used, limit);
  if (!level.warn && !level.reached) return;
  const month = monthKey(now);
  const field = level.reached ? "limitReachedFor" : "limitWarnedFor";
  const claimed = await WhatsAppSettings.updateOne({ school: schoolId, [field]: { $ne: month } }, { $set: { [field]: month } });
  if (!claimed.modifiedCount) return;
  const school = (await School.findById(schoolId).select("name").lean<{ name?: string } | null>())?.name || "your school";
  if (level.reached) {
    await emailLeaders(
      schoolId,
      "WhatsApp alerts: monthly limit reached",
      `${school} has used all ${limit} WhatsApp alerts for this month. Until next month, alerts go to parents by email instead. A platform admin can raise the limit if needed.`
    );
  } else {
    await emailLeaders(
      schoolId,
      "WhatsApp alerts: 80% of this month's limit used",
      `${school} has sent ${used} of its ${limit} WhatsApp alerts this month. When the limit is reached, alerts go to parents by email until next month.`
    );
  }
}

/**
 * Counts per school during one queue run, so each send doesn't count the month again.
 * `allow` says whether one more message fits; `record` adds a sent one.
 */
export function createUsageTracker(now = new Date()) {
  const cache = new Map<string, { used: number; limit: number }>();
  const load = async (schoolId: Id) => {
    const key = String(schoolId);
    if (!cache.has(key)) {
      const u = await monthlyUsage(schoolId, now);
      cache.set(key, { used: u.used, limit: u.limit });
    }
    return cache.get(key)!;
  };
  return {
    async allow(schoolId: Id) {
      const u = await load(schoolId);
      return u.used < u.limit;
    },
    async record(schoolId: Id) {
      const u = await load(schoolId);
      u.used++;
      await noticeLimit(schoolId, u.used, u.limit, now);
    },
    async reached(schoolId: Id) {
      const u = await load(schoolId);
      await noticeLimit(schoolId, u.used, u.limit, now);
    },
  };
}

export { estimateLabel };
