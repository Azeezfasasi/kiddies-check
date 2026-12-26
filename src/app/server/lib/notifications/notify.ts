import UserNotification from "@/app/server/models/UserNotification";
import PushMessage from "@/app/server/models/PushMessage";
import User from "@/app/server/models/User";
import { sendToUser } from "@/app/server/lib/push/send";
import { schoolFeatureLevels } from "@/app/server/lib/schoolFeatures";
import { safeLink, wantsPush, type PushKind } from "@/utils/push";

/**
 * Tells one person about one event: an entry under their bell, then a phone notification if they
 * want that alert. Every alert goes through here, so every push is also in the bell.
 *
 * key: unique per event per person; a repeated event does nothing.
 * group: combine with the person's unread entry of the same group (e.g. new messages from one
 *   school). title and body then describe the whole entry: pass functions of the new count.
 * replace: rewrite this existing entry instead (e.g. an absence alert that was corrected).
 * school: the school's "Push notifications" switch applies: off, nothing; view only, the bell only.
 */
export type NotifyInput = {
  userId: unknown;
  kind: PushKind;
  key: string;
  title: string | ((count: number) => string);
  body: string | ((count: number) => string);
  url: string;
  school?: unknown;
  group?: string;
  replace?: unknown;
  /** Phone notifications with the same tag replace each other. Default: the group, else the kind. */
  tag?: string;
  /** Send to the phone too (still only if the person and the school want it). Default true. */
  push?: boolean;
  /** Hold the phone notification until then (quiet hours); the bell entry is there now */
  pushAt?: Date | null;
  /** Queue the phone notification for the queue runner instead of sending it here */
  deferPush?: boolean;
  /** Don't send the phone notification after this (the bell entry stays) */
  expiresAt?: Date;
};

export type NotifyResult = {
  status: "created" | "combined" | "replaced" | "duplicate" | "skipped";
  notificationId?: string;
  reason?: string;
  push?: { devices: number; results: { device: string; outcome: string; message?: string }[] } | { skipped: string };
};

const text = (v: NotifyInput["title"], count: number, max: number) => String(typeof v === "function" ? v(count) : v).slice(0, max);
const isDuplicate = (e: unknown) => (e as { code?: number })?.code === 11000;

/** The school's "Push notifications" switch: on, read-only (bell only) or off. */
export async function pushLevel(schoolId: unknown) {
  if (!schoolId) return "on" as const;
  return (await schoolFeatureLevels(String(schoolId)))["push-notifications"] || "on";
}

export async function notifyUser(o: NotifyInput): Promise<NotifyResult> {
  const level = await pushLevel(o.school);
  if (level === "off") return { status: "skipped", reason: "Push notifications are off for this school" };

  const url = safeLink(o.url);
  const now = new Date();
  let id: unknown;
  let status: NotifyResult["status"] = "created";
  let count = 1;

  if (await UserNotification.exists({ user: o.userId, keys: o.key })) return { status: "duplicate" };

  if (o.replace) {
    const r = await UserNotification.updateOne(
      { _id: o.replace, user: o.userId, keys: { $ne: o.key } },
      { $push: { keys: { $each: [o.key], $slice: -200 } }, $set: { kind: o.kind, title: text(o.title, 1, 120), body: text(o.body, 1, 300), url, readAt: null, lastAt: now, count: 1 } }
    ).catch((e) => (isDuplicate(e) ? { matchedCount: -1 } : Promise.reject(e)));
    if (r.matchedCount === -1) return { status: "duplicate" };
    if (r.matchedCount === 1) {
      id = o.replace;
      status = "replaced";
    }
  }

  if (!id && o.group) {
    const open = await UserNotification.findOne({ user: o.userId, group: o.group, readAt: null }).select("_id count").lean<{ _id: unknown; count?: number }>();
    if (open) {
      count = (open.count || 1) + 1;
      const r = await UserNotification.updateOne(
        { _id: open._id, readAt: null, keys: { $ne: o.key } },
        { $push: { keys: { $each: [o.key], $slice: -200 } }, $inc: { count: 1 }, $set: { title: text(o.title, count, 120), body: text(o.body, count, 300), url, lastAt: now } }
      ).catch((e) => (isDuplicate(e) ? { modifiedCount: -1 } : Promise.reject(e)));
      if (r.modifiedCount === -1) return { status: "duplicate" };
      if (r.modifiedCount === 1) {
        id = open._id;
        status = "combined";
      }
      // Otherwise it was read or changed meanwhile: start a new entry below
      else count = 1;
    }
  }

  if (!id) {
    try {
      const doc = await UserNotification.create({
        user: o.userId,
        school: o.school || null,
        kind: o.kind,
        keys: [o.key],
        group: o.group || null,
        title: text(o.title, 1, 120),
        body: text(o.body, 1, 300),
        url,
        lastAt: now,
      });
      id = doc._id;
    } catch (e) {
      if (isDuplicate(e)) return { status: "duplicate" };
      throw e;
    }
  }

  const result: NotifyResult = { status, notificationId: String(id) };
  if (o.push === false) return result;
  if (level !== "on") return { ...result, push: { skipped: "Bell only: push notifications are view only for this school" } };

  const user = await User.findById(o.userId).select("role push").lean<{ role?: string; push?: { enabled?: boolean; alerts?: Record<string, boolean> } }>();
  if (!user) return { ...result, push: { skipped: "No such account" } };
  if (!wantsPush(user.push || {}, user.role, o.kind)) return { ...result, push: { skipped: "Turned off by the person" } };
  result.push = await sendToUser({
    userId: o.userId,
    kind: o.kind,
    key: o.key,
    school: o.school,
    notification: id,
    expiresAt: o.expiresAt,
    notBefore: o.pushAt || undefined,
    defer: o.deferPush,
    // Combined or replaced entries share a tag, so the phone replaces the earlier notification
    payload: { title: text(o.title, count, 120), body: text(o.body, count, 300), url, tag: o.tag || o.group || o.kind },
  });
  return result;
}

/** Phone notifications still waiting for entries that are now read are no longer needed. */
async function dropWaitingPushes(notificationIds: unknown[]) {
  if (!notificationIds.length) return;
  await PushMessage.updateMany({ notification: { $in: notificationIds }, status: "queued" }, { $set: { status: "skipped", skipReason: "Already read in the app" } });
}

/** Marks entries read: the given ones (own only), or all. Returns how many are still unread. */
export async function markRead(userId: unknown, ids: string[] | "all") {
  const filter = ids === "all" ? { user: userId, readAt: null } : { user: userId, readAt: null, _id: { $in: ids } };
  const changing = await UserNotification.find(filter).select("_id").lean<{ _id: unknown }[]>();
  if (changing.length) {
    await UserNotification.updateMany({ _id: { $in: changing.map((n) => n._id) }, readAt: null }, { $set: { readAt: new Date() } });
    await dropWaitingPushes(changing.map((n) => n._id));
  }
  return UserNotification.countDocuments({ user: userId, readAt: null });
}

/** Marks read the person's entry that holds this event (e.g. they opened the message itself). */
export async function markReadByKey(userId: unknown, key: string) {
  const found = await UserNotification.find({ user: userId, keys: key, readAt: null }).select("_id").lean<{ _id: unknown }[]>();
  if (!found.length) return 0;
  await UserNotification.updateMany({ _id: { $in: found.map((n) => n._id) } }, { $set: { readAt: new Date() } });
  await dropWaitingPushes(found.map((n) => n._id));
  return found.length;
}
