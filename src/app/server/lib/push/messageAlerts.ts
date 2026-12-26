import School from "@/app/server/models/School";
import SchoolMessage from "@/app/server/models/SchoolMessage";
import SchoolMessageRecipient from "@/app/server/models/SchoolMessageRecipient";
import { notifyEach, runAfterResponse } from "@/app/server/lib/push/fanout";
import { MESSAGE_PUSH_TTL_MS, messageAlertText } from "@/utils/pushAlerts";

/**
 * "New message from Example School." under each recipient's bell and on their phone, once a message
 * has actually been sent (scheduled ones when their time comes). Never the subject or the text.
 * Unread messages from the same school combine into one entry. Between 8pm and 7am the bell entry
 * is there straight away and the phone notification waits until 7am. Email is unchanged.
 */
export async function notifyMessageRecipients(messageId: unknown) {
  const message = await SchoolMessage.findById(messageId).select("school sender status").lean<{ _id: unknown; school?: unknown; sender?: unknown; status?: string } | null>();
  if (!message || message.status !== "sent") return { told: 0 };
  const [recipients, school] = await Promise.all([
    SchoolMessageRecipient.find({ message: message._id }).select("user").lean<{ user: unknown }[]>(),
    School.findById(message.school).select("name").lean<{ name?: string } | null>(),
  ]);
  const schoolName = school?.name || "your school";
  // The sender is never told about their own message
  const users = recipients.map((r) => String(r.user)).filter((u) => u !== String(message.sender || ""));
  const expiresAt = new Date(Date.now() + MESSAGE_PUSH_TTL_MS);
  return notifyEach(
    users,
    () => ({
      kind: "messages",
      key: `message:${String(message._id)}`,
      group: `messages:${String(message.school)}`,
      title: (n) => messageAlertText(n, schoolName).title,
      body: (n) => messageAlertText(n, schoolName).body,
      url: "/dashboard/messages",
      school: message.school,
      expiresAt,
    }),
    "Push message alert"
  );
}

/** Runs after the response has gone, so sending a message isn't slowed down. */
export function notifyMessageRecipientsLater(messageId: unknown) {
  runAfterResponse("Push message alerts", () => notifyMessageRecipients(messageId));
}
