import UserNotification from "@/app/server/models/UserNotification";
import User from "@/app/server/models/User";
import { sendToUser } from "@/app/server/lib/push/send";
import { safeLink, wantsPush, type PushKind } from "@/utils/push";

/**
 * Tells one person about one event: an entry under their bell, then a phone notification if they
 * want that alert. Every alert goes through here, so every push is also in the bell.
 *
 * key: unique per event per person; a repeated event does nothing.
 * group: combine with the person's unread entry of the same group (e.g. "messages"). title and body
 *   should then describe the whole entry; pass a function to get the new count first.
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
  /** Send to the phone too (still only if the person wants this alert). Default true. */
  push?: boolean;
  /** Don't send the phone notification after this (the bell entry stays) */
  expiresAt?: Date;
};

export type NotifyResult = {
  status: "created" | "combined" | "duplicate";
  notificationId?: string;
  push?: { devices: number; results: { device: string; outcome: string; message?: string }[] } | { skipped: string };
};

const text = (v: NotifyInput["title"], count: number, max: number) => String(typeof v === "function" ? v(count) : v).slice(0, max);
const isDuplicate = (e: unknown) => (e as { code?: number })?.code === 11000;

export async function notifyUser(o: NotifyInput): Promise<NotifyResult> {
  const url = safeLink(o.url);
  const now = new Date();
  let id: unknown;
  let status: NotifyResult["status"] = "created";
  let count = 1;

  if (await UserNotification.exists({ user: o.userId, keys: o.key })) return { status: "duplicate" };

  if (o.group) {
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
    // Combined entries share a tag, so the phone replaces the earlier notification
    payload: { title: text(o.title, count, 120), body: text(o.body, count, 300), url, tag: o.group || o.kind },
  });
  return result;
}

/** Marks entries read: the given ones (own only), or all. Returns how many are still unread. */
export async function markRead(userId: unknown, ids: string[] | "all") {
  const filter = ids === "all" ? { user: userId, readAt: null } : { user: userId, readAt: null, _id: { $in: ids } };
  await UserNotification.updateMany(filter, { $set: { readAt: new Date() } });
  return UserNotification.countDocuments({ user: userId, readAt: null });
}
