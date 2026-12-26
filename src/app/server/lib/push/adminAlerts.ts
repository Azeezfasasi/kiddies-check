import User from "@/app/server/models/User";
import { notifyEach, runAfterResponse } from "@/app/server/lib/push/fanout";
import { demoRequestText, registrationAlertText } from "@/utils/pushAlerts";

/**
 * Platform admins: new sign-ups waiting for approval and new demo requests, under the bell and on
 * the phone. Several unread ones combine into one entry ("3 new registrations..."). The email to
 * the team is unchanged. No names on the lock screen: the page shows who.
 */

/** Live admin accounts (the same people the demo request email goes to). */
async function liveAdmins() {
  const admins = await User.find({
    role: "admin",
    isActive: { $ne: false },
    accountStatus: { $nin: ["suspended", "deleted"] },
    approvalStatus: { $nin: ["pending", "rejected"] },
  })
    .select("_id")
    .lean<{ _id: unknown }[]>();
  return admins.map((a) => String(a._id));
}

export async function notifyAdminsOfRegistration(userId: unknown) {
  return notifyEach(
    await liveAdmins(),
    () => ({
      kind: "registrations",
      key: `registration:${String(userId)}`,
      group: "registrations",
      title: (n) => registrationAlertText(n).title,
      body: (n) => registrationAlertText(n).body,
      url: "/dashboard/manage-registration",
    }),
    "Push registration alert"
  );
}

export async function notifyAdminsOfDemoRequest(quoteId: unknown) {
  return notifyEach(
    await liveAdmins(),
    () => ({
      kind: "demo-requests",
      key: `demo-request:${String(quoteId)}`,
      group: "demo-requests",
      title: (n) => demoRequestText(n).title,
      body: (n) => demoRequestText(n).body,
      url: "/dashboard/quote-requests",
    }),
    "Push demo request alert"
  );
}

/** After the response, so signing up or asking for a demo isn't slowed down. */
export const notifyAdminsOfRegistrationLater = (userId: unknown) => runAfterResponse("Push registration alert", () => notifyAdminsOfRegistration(userId));
export const notifyAdminsOfDemoRequestLater = (quoteId: unknown) => runAfterResponse("Push demo request alert", () => notifyAdminsOfDemoRequest(quoteId));
