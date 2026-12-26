import { after } from "next/server";
import School from "@/app/server/models/School";
import SchoolMessage from "@/app/server/models/SchoolMessage";
import SchoolMessageRecipient from "@/app/server/models/SchoolMessageRecipient";
import { notifyUser } from "@/app/server/lib/notifications/notify";
import { processPushQueue } from "@/app/server/lib/push/send";
import { pushHeldUntil } from "@/utils/alertTiming";
import { MESSAGE_PUSH_TTL_MS, messageAlertText } from "@/utils/pushAlerts";

/**
 * "New message from Example School." under each recipient's bell and on their phone, once a message
 * has actually been sent (scheduled ones when their time comes). Never the subject or the text.
 * Unread messages from the same school combine into one entry. Between 8pm and 7am the bell entry
 * is there straight away and the phone notification waits until 7am. Email is unchanged.
 */

/** More recipients than this: the phone notifications are queued and sent by the queue runner. */
const SEND_INLINE_UP_TO = 25;
const CONCURRENCY = 8;

export async function notifyMessageRecipients(messageId: unknown) {
  const message = await SchoolMessage.findById(messageId).select("school sender status").lean<{ _id: unknown; school?: unknown; sender?: unknown; status?: string } | null>();
  if (!message || message.status !== "sent") return { told: 0 };
  const [recipients, school] = await Promise.all([
    SchoolMessageRecipient.find({ message: message._id }).select("user").lean<{ user: unknown }[]>(),
    School.findById(message.school).select("name").lean<{ name?: string } | null>(),
  ]);
  const schoolName = school?.name || "your school";
  // The sender is never told about their own message
  const users = [...new Set(recipients.map((r) => String(r.user)))].filter((u) => u !== String(message.sender || ""));
  const heldUntil = pushHeldUntil();
  const many = users.length > SEND_INLINE_UP_TO;
  const expiresAt = new Date(Date.now() + MESSAGE_PUSH_TTL_MS);
  const outcome: Record<string, number> = {};

  for (let i = 0; i < users.length; i += CONCURRENCY) {
    await Promise.all(
      users.slice(i, i + CONCURRENCY).map(async (userId) => {
        try {
          const r = await notifyUser({
            userId,
            kind: "messages",
            key: `message:${String(message._id)}`,
            group: `messages:${String(message.school)}`,
            title: (n) => messageAlertText(n, schoolName).title,
            body: (n) => messageAlertText(n, schoolName).body,
            url: "/dashboard/messages",
            school: message.school,
            pushAt: heldUntil,
            deferPush: many,
            expiresAt,
          });
          outcome[r.status] = (outcome[r.status] || 0) + 1;
        } catch (error) {
          outcome.error = (outcome.error || 0) + 1;
          console.error("[Push message alert]", (error as Error)?.message);
        }
      })
    );
  }
  // A big audience: send the queued phone notifications now (the 5-minute runner finishes any left)
  const sent = many && !heldUntil ? await processPushQueue({ limit: 300, timeBudgetMs: 25_000 }).catch(() => null) : null;
  return { told: users.length, outcome, held: heldUntil, sent };
}

/** Runs after the response has gone, so sending a message isn't slowed down. */
export function notifyMessageRecipientsLater(messageId: unknown) {
  const job = () => notifyMessageRecipients(messageId).catch((error) => console.error("[Push message alerts]", (error as Error)?.message));
  try {
    after(job);
  } catch {
    // Outside a request (scripts): just run it
    void job();
  }
}
