import mongoose from "mongoose";
import { schoolFeatureLevels, schoolsAllowing } from "@/app/server/lib/schoolFeatures";
import SchoolMessage from "@/app/server/models/SchoolMessage";
import SchoolMessageRecipient from "@/app/server/models/SchoolMessageRecipient";
import SchoolMember from "@/app/server/models/SchoolMember";
import Student from "@/app/server/models/Student";
import Class from "@/app/server/models/Class";
import Subject from "@/app/server/models/Subject";
import School from "@/app/server/models/School";
import User, { type UserDocument } from "@/app/server/models/User";
import { canActOnSchool } from "@/app/server/lib/schoolMembers";
import { sendBulkEmail } from "@/app/server/utils/emailService";
import emailTemplates from "@/app/server/templates/emailTemplates";
import { can } from "@/utils/roles";

export const MESSAGE_ROLES = ["teacher", "learning-specialist", "school-leader", "parent", "staff", "bursar"] as const;
export type MessageRole = (typeof MESSAGE_ROLES)[number];
export const MESSAGE_ROLE_LABELS: Record<MessageRole, string> = {
  teacher: "Teachers",
  "learning-specialist": "Learning specialists",
  "school-leader": "School leaders",
  parent: "Parents",
  staff: "Other staff",
  bursar: "Bursars",
};

// Teachers may message these roles, for classes they teach
const TEACHER_ROLES: MessageRole[] = ["parent", "teacher"];

const isLeader = (role: string) =>
  role === "admin" || role === "school-leader" || role === "learning-specialist" || can(role, "school-manager", "edit");

/** Classes a teacher teaches: class teacher of, or teaches a subject to. */
export async function classesTaughtBy(userId: unknown, schoolId: string) {
  const [asClassTeacher, subjects] = await Promise.all([
    Class.find({ school: schoolId, classTeacher: userId, isActive: { $ne: false } }).select("_id").lean(),
    Subject.find({ school: schoolId, teacher: userId }).select("classes").lean(),
  ]);
  const ids = new Set<string>(asClassTeacher.map((c) => String(c._id)));
  for (const s of subjects) for (const c of s.classes || []) ids.add(String(c));
  return [...ids];
}

export interface SendPermission {
  canSend: boolean;
  scope: "school" | "class" | null;
  roles: MessageRole[];
  /** Classes the sender may target (all school classes for leaders, taught classes for teachers) */
  classIds: string[];
}

/** What this user may send at this school. */
export async function sendPermission(user: UserDocument, schoolId: string): Promise<SendPermission> {
  const none: SendPermission = { canSend: false, scope: null, roles: [], classIds: [] };
  if (!user) return none;

  if (isLeader(user.role)) {
    if (!(await canActOnSchool(user, schoolId))) return none;
    const classes = await Class.find({ school: schoolId, isActive: { $ne: false } }).select("_id").lean();
    return { canSend: true, scope: "school", roles: [...MESSAGE_ROLES], classIds: classes.map((c) => String(c._id)) };
  }

  // Bursars message the whole school's parents and staff (fees, payment deadlines)
  if (user.role === "bursar") {
    const inSchool =
      (user.schoolId && String(user.schoolId) === schoolId) ||
      !!(await SchoolMember.exists({ user: user._id, school: schoolId, role: "bursar", status: "active" }));
    if (!inSchool) return none;
    const classes = await Class.find({ school: schoolId, isActive: { $ne: false } }).select("_id").lean();
    return { canSend: true, scope: "school", roles: [...MESSAGE_ROLES], classIds: classes.map((c) => String(c._id)) };
  }

  if (user.role === "teacher") {
    const inSchool =
      (user.schoolId && String(user.schoolId) === schoolId) ||
      !!(await SchoolMember.exists({ user: user._id, school: schoolId, status: "active" }));
    if (!inSchool) return none;
    const classIds = await classesTaughtBy(user._id, schoolId);
    if (classIds.length === 0) return none;
    return { canSend: true, scope: "class", roles: TEACHER_ROLES, classIds };
  }

  return none;
}

export interface Audience {
  roles: string[];
  classIds: string[];
}

/** Checks an audience against the sender's permission; returns an error message or null. */
export function checkAudience(audience: Audience, permission: SendPermission): string | null {
  if (!audience.roles.length) return "Choose at least one group to send to";
  const badRole = audience.roles.find((r) => !permission.roles.includes(r as MessageRole));
  if (badRole) return `You can't send messages to ${MESSAGE_ROLE_LABELS[badRole as MessageRole] || badRole}`;
  if (permission.scope === "class" && audience.classIds.length === 0) return "Choose at least one of your classes";
  const badClass = audience.classIds.find((id) => !permission.classIds.includes(id));
  if (badClass) return "You can only send to classes you teach";
  return null;
}

/** The people an audience covers right now, excluding the sender. */
export async function resolveAudience(schoolId: string, audience: Audience, senderId?: unknown) {
  const school = new mongoose.Types.ObjectId(schoolId);
  const classIds = audience.classIds.map((id) => new mongoose.Types.ObjectId(id));
  const byClass = classIds.length > 0;
  const found = new Map<string, MessageRole>();
  const add = (id: unknown, role: MessageRole) => {
    if (id && !found.has(String(id))) found.set(String(id), role);
  };

  if (audience.roles.includes("parent")) {
    const students = await Student.find({ school, isActive: { $ne: false }, parent: { $ne: null }, ...(byClass ? { class: { $in: classIds } } : {}) })
      .select("parent")
      .lean();
    students.forEach((s) => add(s.parent, "parent"));
  }

  if (audience.roles.includes("teacher")) {
    if (byClass) {
      const [classes, subjects] = await Promise.all([
        Class.find({ _id: { $in: classIds }, school }).select("classTeacher").lean(),
        Subject.find({ school, classes: { $in: classIds }, teacher: { $ne: null } }).select("teacher").lean(),
      ]);
      classes.forEach((c) => add(c.classTeacher, "teacher"));
      subjects.forEach((s) => add(s.teacher, "teacher"));
    } else {
      await addStaff("teacher");
    }
  }

  for (const role of ["learning-specialist", "school-leader", "staff", "bursar"] as MessageRole[]) {
    if (audience.roles.includes(role)) await addStaff(role);
  }

  async function addStaff(role: MessageRole) {
    const [members, legacy] = await Promise.all([
      SchoolMember.find({ school, role, status: "active", user: { $ne: null } }).select("user").lean(),
      role === "staff" ? Promise.resolve([]) : User.find({ schoolId: school, role }).select("_id").lean(),
    ]);
    members.forEach((m) => add(m.user, role));
    legacy.forEach((u) => add(u._id, role));
  }

  if (senderId) found.delete(String(senderId));
  if (found.size === 0) return [];

  const users = await User.find({ _id: { $in: [...found.keys()] }, isActive: true, accountStatus: { $ne: "deleted" } })
    .select("firstName lastName email")
    .lean();
  return users.map((u) => ({
    userId: String(u._id),
    email: u.email,
    name: `${u.firstName || ""} ${u.lastName || ""}`.trim(),
    role: found.get(String(u._id)) as MessageRole,
  }));
}

const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL || process.env.FRONTEND_URL || "http://localhost:3000").replace(/\/$/, "");

/**
 * Sends one message: works out recipients, creates their inbox entries and emails them.
 * Claims the message first (queued/scheduled -> sending) so it is only ever sent once,
 * even if the cron job and an inbox visit try at the same moment.
 */
export async function dispatchMessage(messageId: unknown) {
  const now = new Date();
  const message = await SchoolMessage.findOneAndUpdate(
    {
      _id: messageId,
      $or: [{ status: "queued" }, { status: "scheduled", scheduledFor: { $lte: now } }],
    },
    { $set: { status: "sending" } },
    { new: true }
  );
  if (!message) return null;

  try {
    const recipients = await resolveAudience(
      String(message.school),
      { roles: message.audience.roles, classIds: (message.audience.classIds || []).map(String) },
      message.sender
    );

    if (recipients.length) {
      await SchoolMessageRecipient.insertMany(
        recipients.map((r) => ({ message: message._id, school: message.school, user: r.userId, role: r.role })),
        { ordered: false }
      ).catch((error) => {
        // Duplicate entries (a retried send) are fine; anything else is a real failure
        if (error?.code !== 11000 && !error?.writeErrors?.every((e) => e.code === 11000)) throw error;
      });
    }

    const [school, sender] = await Promise.all([
      School.findById(message.school).select("name").lean(),
      User.findById(message.sender).select("firstName lastName").lean(),
    ]);
    const html = emailTemplates.schoolMessage({
      schoolName: school?.name || "Your school",
      senderName: sender ? `${sender.firstName || ""} ${sender.lastName || ""}`.trim() : "Your school",
      subject: message.subject,
      bodyHtml: message.bodyHtml,
      event: message.event,
      attachments: message.attachments,
      inboxUrl: `${appUrl()}/dashboard/messages`,
    });

    let emailed = 0;
    if (recipients.length) {
      const result = await sendBulkEmail(
        recipients.map((r) => ({ email: r.email, name: r.name })),
        `${school?.name ? `${school.name}: ` : ""}${message.subject}`,
        html
      );
      emailed = result.sent;
      if (emailed > 0) {
        await SchoolMessageRecipient.updateMany({ message: message._id }, { $set: { emailed: true } });
      }
    }

    message.status = "sent";
    message.sentAt = new Date();
    message.recipientCount = recipients.length;
    message.emailedCount = emailed;
    message.error = "";
    await message.save();
    return message;
  } catch (error) {
    console.error("[School message dispatch error]", error);
    message.status = "failed";
    message.error = error.message || "Failed to send";
    await message.save();
    return message;
  }
}

/** Sends scheduled messages whose time has come (bounded so a request never runs long). */
/**
 * The inbox entries a person may see: everything addressed to them, except messages from schools
 * where messaging is switched off (KiddiesCheck notices still show).
 */
export async function inboxFilter(user: UserDocument): Promise<Record<string, unknown>> {
  const mySchools = (await SchoolMessageRecipient.distinct("school", { user: user._id })).map(String);
  const open = new Set(await schoolsAllowing(user, mySchools, "messages", "read"));
  const closed = mySchools.filter((s) => !open.has(s));
  const visible: Record<string, unknown> = { user: user._id };
  if (closed.length) {
    const notices = await SchoolMessage.find({ school: { $in: closed }, senderRole: "admin" }).distinct("_id");
    visible.$or = [{ school: { $nin: closed } }, { message: { $in: notices } }];
  }
  return visible;
}

// The daily cron is the backstop; between runs, inbox visits send scheduled messages that are due.
// Checking at most once a minute per server instance keeps them on time without a query per request.
let lastDispatchCheck = 0;
export async function dispatchDueMessagesSoon(limit = 2) {
  if (Date.now() - lastDispatchCheck < 60_000) return { due: 0, sent: 0 };
  lastDispatchCheck = Date.now();
  return dispatchDueMessages(limit);
}

export async function dispatchDueMessages(limit = 5) {
  const due = await SchoolMessage.find({ status: "scheduled", scheduledFor: { $lte: new Date() } })
    .sort({ scheduledFor: 1 })
    // Look further ahead than `limit` so held messages (below) can't block the rest of the queue
    .limit(limit * 10)
    .select("_id school senderRole")
    .lean();
  let sent = 0;
  let tried = 0;
  for (const m of due) {
    if (tried >= limit) break;
    // A school whose messages are paused keeps its scheduled messages until they're switched back on
    if (m.senderRole !== "admin" && (await schoolFeatureLevels(String(m.school))).messages !== "on") continue;
    tried += 1;
    const result = await dispatchMessage(m._id);
    if (result?.status === "sent") sent += 1;
  }
  return { due: tried, sent };
}
