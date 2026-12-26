import User from "@/app/server/models/User";
import Class from "@/app/server/models/Class";
import School from "@/app/server/models/School";
import { sendFeedbackNotificationEmail } from "@/app/server/utils/emailService";
import { roleLabel } from "@/utils/roles";
import { notifyEach } from "@/app/server/lib/push/fanout";
import { PUSH_ALERTS, type PushAlertKey } from "@/utils/push";
import { feedbackLink, feedbackReplyText } from "@/utils/pushAlerts";

const alertsRoles = (key: PushAlertKey) => [...(PUSH_ALERTS.find((a) => a.key === key)?.roles ?? [])] as string[];

interface FeedbackNotice {
  feedback: { _id: unknown; author: unknown; title: string; comment: string };
  student: { _id?: unknown; firstName?: string; lastName?: string; parent?: unknown; class?: unknown };
  schoolId: string;
  actor: { _id: unknown; firstName?: string; lastName?: string; role?: string };
  // Set for a reply; otherwise this is a new piece of feedback
  replyComment?: string;
  replyId?: unknown;
}

/** Staff on the thread get a phone notification for replies (parents are told by email as before). */
const FEEDBACK_PUSH_ROLES = new Set(alertsRoles("feedback"));

/**
 * Emails the people following a student's feedback thread: the student's parent and
 * class teacher, plus (for replies) whoever wrote the original feedback. The person
 * who posted is never emailed. Failures are logged and never break the request.
 */
export async function notifyFeedbackParticipants({ feedback, student, schoolId, actor, replyComment, replyId }: FeedbackNotice) {
  try {
    const recipientIds = new Set<string>();
    if (student.parent) recipientIds.add(String(student.parent));
    if (student.class) {
      const schoolClass = await Class.findById(student.class).select("classTeacher");
      if (schoolClass?.classTeacher) recipientIds.add(String(schoolClass.classTeacher));
    }
    if (replyComment !== undefined && feedback.author) recipientIds.add(String(feedback.author));
    recipientIds.delete(String(actor._id));
    if (recipientIds.size === 0) return;

    const [recipients, school] = await Promise.all([
      User.find({ _id: { $in: [...recipientIds] }, isActive: true }).select("firstName lastName email role"),
      School.findById(schoolId).select("name"),
    ]);

    const studentName = `${student.firstName || ""} ${student.lastName || ""}`.trim() || "your student";
    const authorName = `${actor.firstName || ""} ${actor.lastName || ""}`.trim() || "Someone";

    const results = await Promise.allSettled(
      recipients
        .filter((r) => r.email)
        .map((r) =>
          sendFeedbackNotificationEmail({
            toEmail: r.email,
            toName: `${r.firstName || ""} ${r.lastName || ""}`.trim() || "there",
            studentName,
            schoolName: school?.name || "your school",
            authorName,
            authorRole: roleLabel(actor.role),
            title: feedback.title,
            comment: replyComment ?? feedback.comment,
            isReply: replyComment !== undefined,
          })
        )
    );
    results.forEach((result) => {
      if (result.status === "rejected") console.error("[Feedback email error]", result.reason);
    });

    // A reply: the teachers on the thread also get it under their bell / on their phone. Never the
    // reply itself, only the pupil's first name. Unread replies on the same feedback combine.
    if (replyComment !== undefined && student._id) {
      const staff = recipients.filter((r) => FEEDBACK_PUSH_ROLES.has(String(r.role))).map((r) => String(r._id));
      const replyKey = String(replyId || Date.now());
      await notifyEach(
        staff,
        () => ({
          kind: "feedback",
          key: `feedback-reply:${String(feedback._id)}:${replyKey}`,
          group: `feedback:${String(feedback._id)}`,
          title: (n) => feedbackReplyText(n, student.firstName || "").title,
          body: (n) => feedbackReplyText(n, student.firstName || "").body,
          url: feedbackLink(student._id),
          school: schoolId,
        }),
        "Push feedback reply"
      );
    }
  } catch (error) {
    console.error("[Feedback notification error]", error);
  }
}
