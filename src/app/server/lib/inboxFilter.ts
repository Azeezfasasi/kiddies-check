import { after } from "next/server";
import { bypassesSchoolFeatures, schoolsAllowing } from "@/app/server/lib/schoolFeatures";
import SchoolMessage from "@/app/server/models/SchoolMessage";
import SchoolMessageRecipient from "@/app/server/models/SchoolMessageRecipient";
import type { UserDocument } from "@/app/server/models/User";

/*
 * Kept apart from schoolMessaging (which loads the email service and templates) so the unread
 * badge, called from every dashboard, stays a small function to start.
 */

/**
 * The inbox entries a person may see: everything addressed to them, except messages from schools
 * where messaging is switched off (KiddiesCheck notices still show).
 *
 * `scope` narrows which of their entries are checked for closed schools. A caller that only counts
 * unread entries passes `{ readAt: null }`, which gives the same count from fewer documents.
 */
export async function inboxFilter(user: UserDocument, scope: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const visible: Record<string, unknown> = { user: user._id };
  // KiddiesCheck staff see every school's messages, so there are no closed schools to look up
  if (bypassesSchoolFeatures(user)) return visible;
  const mySchools = (await SchoolMessageRecipient.distinct("school", { user: user._id, ...scope })).map(String);
  const open = new Set(await schoolsAllowing(user, mySchools, "messages", "read"));
  const closed = mySchools.filter((s) => !open.has(s));
  if (closed.length) {
    const notices = await SchoolMessage.find({ school: { $in: closed }, senderRole: "admin" }).distinct("_id");
    visible.$or = [{ school: { $nin: closed } }, { message: { $in: notices } }];
  }
  return visible;
}

// The daily cron is the backstop; between runs, badge checks send scheduled messages that are due.
// At most once a minute per server instance, one indexed lookup asks whether anything is due. Only
// then is the sending code (email service and templates) loaded, and the sending runs after the
// response has gone (`after`), so the badge never waits for it. Returns what it did, for the timing logs.
let lastDueCheck = 0;
export async function sendDueMessagesIfAny(limit = 2): Promise<"skipped" | "none" | "dispatching"> {
  if (Date.now() - lastDueCheck < 60_000) return "skipped";
  lastDueCheck = Date.now();
  const due = await SchoolMessage.exists({ status: "scheduled", scheduledFor: { $lte: new Date() } });
  if (!due) return "none";
  after(async () => {
    try {
      const { dispatchDueMessages } = await import("@/app/server/lib/schoolMessaging");
      await dispatchDueMessages(limit);
    } catch (error) {
      console.error("[Scheduled messages] dispatch failed:", error);
    }
  });
  return "dispatching";
}
