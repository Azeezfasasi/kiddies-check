import crypto from "crypto";
import mongoose, { Types } from "mongoose";
import School from "@/app/server/models/School";
import SchoolMember from "@/app/server/models/SchoolMember";
import { generateInvitationEmail, invitationLink, sendEmailViaBrevo } from "@/app/server/lib/invitationEmail";

/**
 * Quick fixes from the setup checklist. Invitation reminders are only ever sent when a person
 * asks for them (never automatically), and:
 *  - skip people who have accepted, are disabled or have no email address;
 *  - skip anyone sent an invitation in the last 3 days. Each person is claimed with one atomic
 *    update before their email goes out, so a double-click or a second request at the same
 *    moment can't email anyone twice;
 *  - send in batches through the existing email provider, at most 200 a request;
 *  - report how many were sent, skipped and failed, with the reasons.
 */

export const RESEND_GAP_DAYS = 3;
export const RESEND_MAX = 200;
const BATCH = 10;

export type InviteRole = "teacher" | "parent";
export type SkipReason = "accepted" | "disabled" | "recent" | "no-email" | "not-found" | "limit";
export const SKIP_TEXT: Record<SkipReason, string> = {
  accepted: "Already accepted",
  disabled: "Account disabled or removed from the school",
  recent: `Sent an invitation in the last ${RESEND_GAP_DAYS} days`,
  "no-email": "No email address",
  "not-found": "No longer invited",
  limit: `Over the ${RESEND_MAX} per send limit: send again for the rest`,
};

type MemberLean = {
  _id: Types.ObjectId;
  status: string;
  invitationToken?: string;
  invitedAt?: Date;
  lastInvitedAt?: Date;
  user: { _id: Types.ObjectId; email?: string; firstName?: string; lastName?: string; accountStatus?: string } | null;
};
type Person = { id: string; name: string };
export type ResendResult = {
  sent: Person[];
  skipped: (Person & { reason: SkipReason })[];
  failed: (Person & { reason: string })[];
};

const nameOf = (m: MemberLean) => [m.user?.firstName, m.user?.lastName].filter(Boolean).join(" ") || m.user?.email || "Invited person";
const lastSent = (m: { lastInvitedAt?: Date; invitedAt?: Date }) => m.lastInvitedAt || m.invitedAt || null;

/** Sorts the requested invitations into who would get an email now and who is skipped, and why. */
export async function planResend(schoolId: string, role: InviteRole, memberIds: string[] | "all", now = new Date()) {
  const school = new Types.ObjectId(schoolId);
  const ids = memberIds === "all" ? null : memberIds.filter((x) => mongoose.isValidObjectId(x)).map((x) => new Types.ObjectId(x));
  const members = await SchoolMember.find({ school, role, ...(ids ? { _id: { $in: ids } } : { status: "invited" }) })
    .select("+invitationToken status invitedAt lastInvitedAt user")
    .populate("user", "email firstName lastName accountStatus")
    .lean<MemberLean[]>();
  const cutoff = now.getTime() - RESEND_GAP_DAYS * 864e5;
  const toSend: MemberLean[] = [];
  const skipped: ResendResult["skipped"] = [];
  const found = new Set(members.map((m) => String(m._id)));
  if (ids) for (const id of ids) if (!found.has(String(id))) skipped.push({ id: String(id), name: "Unknown", reason: "not-found" });

  for (const m of members.sort((a, b) => nameOf(a).localeCompare(nameOf(b)))) {
    const who = { id: String(m._id), name: nameOf(m) };
    if (m.status === "active") skipped.push({ ...who, reason: "accepted" });
    else if (m.status !== "invited" || !m.user || ["suspended", "deleted"].includes(m.user.accountStatus || "")) skipped.push({ ...who, reason: "disabled" });
    else if (!m.user.email) skipped.push({ ...who, reason: "no-email" });
    else if (lastSent(m) && new Date(lastSent(m)!).getTime() > cutoff) skipped.push({ ...who, reason: "recent" });
    else if (toSend.length >= RESEND_MAX) skipped.push({ ...who, reason: "limit" });
    else toSend.push(m);
  }
  return { toSend, skipped };
}

type Sender = (to: string, subject: string, html: string) => Promise<unknown>;

export async function resendInvitations(schoolId: string, role: InviteRole, memberIds: string[] | "all", opts: { send?: Sender; now?: Date } = {}): Promise<ResendResult> {
  const now = opts.now || new Date();
  const send = opts.send || sendEmailViaBrevo;
  const { toSend, skipped } = await planResend(schoolId, role, memberIds, now);
  const result: ResendResult = { sent: [], skipped, failed: [] };
  if (!toSend.length) return result;

  const school = await School.findById(schoolId).select("name").lean<{ name?: string } | null>();
  const schoolName = school?.name || "your school";
  const cutoff = new Date(now.getTime() - RESEND_GAP_DAYS * 864e5);

  for (let i = 0; i < toSend.length; i += BATCH) {
    await Promise.all(
      toSend.slice(i, i + BATCH).map(async (m) => {
        const who = { id: String(m._id), name: nameOf(m) };
        // Claim this person: only one request can move lastInvitedAt forward, so nobody is emailed twice
        const claim = await SchoolMember.updateOne(
          {
            _id: m._id,
            status: "invited",
            $or: [{ lastInvitedAt: { $lte: cutoff } }, { lastInvitedAt: null, invitedAt: { $lte: cutoff } }, { lastInvitedAt: null, invitedAt: null }],
          },
          { $set: { lastInvitedAt: now, ...(!m.invitationToken && { invitationToken: crypto.randomBytes(32).toString("hex") }) } }
        );
        if (!claim.modifiedCount) {
          result.skipped.push({ ...who, reason: "recent" });
          return;
        }
        try {
          const token = m.invitationToken || (await SchoolMember.findById(m._id).select("+invitationToken").lean<{ invitationToken?: string } | null>())?.invitationToken || null;
          const link = invitationLink("new-user", token, schoolId, m.user!.email!);
          await send(m.user!.email!, `Reminder: you've been invited to join ${schoolName} on Kiddies Check`, generateInvitationEmail(schoolName, role, link, "new-user"));
          result.sent.push(who);
        } catch (e) {
          // Not sent: put the date back so it can be tried again straight away
          await SchoolMember.updateOne({ _id: m._id, lastInvitedAt: now }, m.lastInvitedAt ? { $set: { lastInvitedAt: m.lastInvitedAt } } : { $unset: { lastInvitedAt: "" } }).catch(() => {});
          result.failed.push({ ...who, reason: (e as Error)?.message || "The email service didn't accept it" });
        }
      })
    );
  }
  return result;
}

/** Totals by reason, for messages like "2 sent in the last 3 days, 1 disabled". */
export function skipSummary(skipped: { reason: SkipReason }[]) {
  const counts = new Map<SkipReason, number>();
  for (const s of skipped) counts.set(s.reason, (counts.get(s.reason) || 0) + 1);
  return [...counts.entries()].map(([reason, count]) => ({ reason, count, text: SKIP_TEXT[reason] }));
}

/** Active teachers and school leaders of the school: the people who can be a class teacher (same list as Class Assignment). */
export async function isClassTeacherCandidate(schoolId: string, userId: string) {
  if (!mongoose.isValidObjectId(userId)) return false;
  return !!(await SchoolMember.exists({ school: schoolId, user: userId, role: { $in: ["teacher", "school-leader"] }, status: "active" }));
}
