import mongoose from "mongoose";
import SchoolMember from "@/app/server/models/SchoolMember";
import User from "@/app/server/models/User";

export type InvitationProblem = "replaced" | "accepted" | "invalid";

/**
 * Why an invitation link didn't match, in words the invited person can act on.
 *
 * A link stops working when the invitation is cancelled (the member removed), and a new
 * invitation for the same person gets a new link, so an older email can point nowhere.
 * Uses the email and school from the link itself, so it only tells people about their own
 * invitation.
 */
export async function explainMissingInvitation(schoolId: string, email: string | null | undefined): Promise<{ code: InvitationProblem; error: string }> {
  const invalid = {
    code: "invalid" as const,
    error: "This invitation link is no longer valid. It may have been cancelled. Ask your school to invite you again.",
  };
  const address = String(email || "").trim().toLowerCase();
  if (!address || !mongoose.Types.ObjectId.isValid(schoolId)) return invalid;

  const user = await User.findOne({ email: address }).select("_id").lean();
  if (!user) return invalid;
  const member = await SchoolMember.findOne({ school: schoolId, user: user._id }).select("status").lean();
  if (member?.status === "invited") {
    return {
      code: "replaced",
      error: "This link is from an older invitation that has been replaced. Open the most recent invitation email from KiddiesCheck, or ask your school to resend it.",
    };
  }
  if (member?.status === "active") {
    return { code: "accepted", error: "You've already joined this school. Sign in with your email and password." };
  }
  return invalid;
}
