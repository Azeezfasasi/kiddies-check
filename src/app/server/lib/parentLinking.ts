/**
 * Links children to their parent's account through the parent / guardian email on the
 * student record.
 *
 * - When staff save a student, a parent account with that email is linked straight away.
 *   If there is no account yet, the parent can be invited; they're linked when they join.
 * - When a parent signs in or accepts an invitation, children waiting for their email are
 *   linked (only children with no parent yet, and only for a confirmed email).
 * - Staff accounts are never linked automatically: a teacher who is also a parent is linked
 *   by hand from the student's "Assign parent" window.
 * - A child who already has a different parent is never switched without the staff
 *   member confirming it.
 */
import crypto from "crypto";
import { Types } from "mongoose";
import Student from "@/app/server/models/Student";
import User from "@/app/server/models/User";
import School from "@/app/server/models/School";
import SchoolMember from "@/app/server/models/SchoolMember";
import SchoolMessage from "@/app/server/models/SchoolMessage";
import SchoolMessageRecipient from "@/app/server/models/SchoolMessageRecipient";
import ActivityLog from "@/app/server/models/ActivityLog";
import { schoolFeatureLevels, bypassesSchoolFeatures } from "@/app/server/lib/schoolFeatures";
import { sendEmailViaBrevo, generateInvitationEmail, invitationLink } from "@/app/server/lib/invitationEmail";
import { roleLabel } from "@/utils/roles";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Case-insensitive matching on guardian.email (uses the collated index on Student). */
export const EMAIL_COLLATION = { locale: "en", strength: 2 } as const;

export const normalizeEmail = (value: unknown) => (typeof value === "string" ? value.trim().toLowerCase() : "");
export const isEmail = (value: string) => EMAIL.test(value);

const str = (v: unknown) => (v == null ? "" : String(v));
const fullName = (u: { firstName?: string; lastName?: string; email?: string } | null | undefined) =>
  [u?.firstName, u?.lastName].filter(Boolean).join(" ") || u?.email || "this parent";
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

type Actor = { _id: unknown; role?: string; email?: string; firstName?: string; lastName?: string; schoolName?: string };
type LeanUser = { _id: Types.ObjectId; firstName?: string; lastName?: string; email: string; role: string; isActive?: boolean; accountStatus?: string };

export type GuardianLookup =
  | { status: "empty" }
  | { status: "invalid" }
  | { status: "parent"; parent: { _id: string; name: string; email: string } }
  /** An account exists but hasn't been activated yet (invitation not accepted). */
  | { status: "pending"; parent: { _id: string; name: string; email: string } }
  | { status: "staff"; role: string; roleLabel: string; name: string }
  | { status: "none" };

/** What happens to a parent / guardian email, before the student is saved. */
export async function lookupGuardian(email: string): Promise<GuardianLookup> {
  const clean = normalizeEmail(email);
  if (!clean) return { status: "empty" };
  if (!isEmail(clean)) return { status: "invalid" };
  const user = await User.findOne({ email: clean, accountStatus: { $ne: "deleted" } })
    .select("firstName lastName email role isActive accountStatus")
    .lean<LeanUser | null>();
  if (!user) return { status: "none" };
  if (user.role !== "parent") return { status: "staff", role: user.role, roleLabel: roleLabel(user.role).toLowerCase(), name: fullName(user) };
  const parent = { _id: str(user._id), name: fullName(user), email: user.email };
  return user.isActive ? { status: "parent", parent } : { status: "pending", parent };
}

/** Makes sure the parent has a membership at the school (reactivating a removed one). */
async function ensureParentMembership(parentId: unknown, schoolId: string, invitedBy: unknown) {
  const member = await SchoolMember.findOne({ school: schoolId, user: parentId });
  if (!member) {
    await SchoolMember.create({ school: schoolId, user: parentId, role: "parent", status: "active", invitedBy, invitedAt: new Date(), acceptedAt: new Date() }).catch(
      (e) => {
        // Two saves at once can both try to create it; the unique index keeps one
        if (e?.code !== 11000) throw e;
      }
    );
  } else if (member.status === "removed" || member.status === "inactive") {
    member.status = "active";
    await member.save();
  }
}

/** An inbox notice from KiddiesCheck to the parent. In-app only: no email. */
async function tellParent(parentId: unknown, schoolId: string, children: { firstName?: string; lastName?: string }[]) {
  if (!children.length) return;
  const sender = await User.findOne({ role: "admin" }).select("_id").lean<{ _id: unknown } | null>();
  if (!sender) return;
  const school = await School.findById(schoolId).select("name").lean<{ name?: string } | null>();
  const names = children.map((c) => esc([c.firstName, c.lastName].filter(Boolean).join(" ")));
  const list = names.length === 1 ? `<strong>${names[0]}</strong>` : `${names.slice(0, -1).map((n) => `<strong>${n}</strong>`).join(", ")} and <strong>${names.at(-1)}</strong>`;
  const subject = names.length === 1 ? "Your child has been linked to your account" : "Your children have been linked to your account";
  const bodyHtml =
    `<p>${list} ${names.length === 1 ? "has" : "have"} been linked to your account at <strong>${esc(school?.name || "your school")}</strong>.</p>` +
    `<p>You can now follow attendance, assessments and report cards from your dashboard.</p>` +
    `<p>If this isn't your child, please tell the school so they can correct it.</p>`;
  try {
    const message = await SchoolMessage.create({
      school: schoolId,
      sender: sender._id,
      senderRole: "admin",
      subject,
      bodyHtml,
      audience: { roles: [], classIds: [] },
      status: "sent",
      sentAt: new Date(),
      recipientCount: 1,
    });
    await SchoolMessageRecipient.create({ message: message._id, school: schoolId, user: parentId, role: "parent" });
  } catch (e) {
    console.error("[Parent link notice error]", e);
  }
}

async function logLink(actor: Actor | null, schoolId: string, student: { _id: unknown; firstName?: string; lastName?: string; parent?: unknown }, parent: LeanUser, how: string) {
  try {
    await ActivityLog.create({
      user: actor?._id ?? parent._id,
      email: actor?.email ?? parent.email,
      firstName: actor?.firstName ?? parent.firstName,
      lastName: actor?.lastName ?? parent.lastName,
      userRole: actor?.role ?? parent.role,
      school: schoolId,
      schoolName: actor?.schoolName,
      action: "assign-parent",
      entityType: "student",
      entityId: str(student._id),
      entityName: `${student.firstName ?? ""} ${student.lastName ?? ""}`.trim(),
      description: `Linked parent ${fullName(parent)} to student ${student.firstName ?? ""} ${student.lastName ?? ""} (${how})`,
      changes: { before: { parent: student.parent ? str(student.parent) : null }, after: { parent: str(parent._id) } },
      status: "success",
    });
  } catch (e) {
    console.warn("[Activity Log Error]", e);
  }
}

/** Sends a parent invitation to an email with no account yet (same as Invite Members). */
async function inviteParent(email: string, schoolId: string, inviter: Actor, guardianName: string) {
  const school = await School.findById(schoolId).select("name").lean<{ name: string } | null>();
  if (!school) return { ok: false as const, reason: "School not found" };
  const levels = await schoolFeatureLevels(schoolId);
  if (levels["invite-members"] !== "on" && !bypassesSchoolFeatures(inviter as { role?: string })) {
    return { ok: false as const, reason: "Invitations are switched off for this school" };
  }

  const [first, ...rest] = guardianName.trim().split(/\s+/).filter(Boolean);
  const fromEmail = email.split("@")[0].split(/[._-]/);
  const token = crypto.randomBytes(32).toString("hex");
  let user;
  try {
    user = await User.create({
      email,
      firstName: first || fromEmail[0] || "Parent",
      lastName: rest.join(" ") || fromEmail[1] || "Account",
      password: "temp-" + crypto.randomBytes(16).toString("hex"),
      role: "parent",
      schoolId,
      isEmailVerified: false,
      isActive: false,
    });
  } catch (e) {
    // Someone else created the account a moment ago: link through that instead
    if ((e as { code?: number })?.code === 11000) return { ok: false as const, reason: "An account with this email was just created" };
    throw e;
  }
  await SchoolMember.create({ school: schoolId, user: user._id, role: "parent", status: "invited", invitationToken: token, invitedBy: inviter._id, invitedAt: new Date(), lastInvitedAt: new Date() });

  const link = invitationLink("new-user", token, schoolId, email);
  sendEmailViaBrevo(email, `You've been invited to join ${school.name} on Kiddies Check`, generateInvitationEmail(school.name, "parent", link, "new-user")).catch((err) =>
    console.error("Error sending parent invitation email:", err.message)
  );
  return { ok: true as const };
}

export type GuardianResult =
  | { status: "none" }
  | { status: "linked"; parentName: string }
  | { status: "already-linked"; parentName: string }
  | { status: "invited"; email: string }
  | { status: "pending"; parentName: string }
  | { status: "not-invited"; reason?: string }
  | { status: "staff"; roleLabel: string; name: string }
  | { status: "conflict"; parentName: string; currentParentName: string }
  | { status: "invalid" };

/**
 * After a student is created or updated: links the guardian email's parent account, or
 * invites the parent when there is none. `replaceParent` must be true to switch a child
 * who already has a different parent.
 */
export async function applyGuardianEmail(opts: {
  studentId: unknown;
  schoolId: string;
  actor: Actor;
  invite: boolean;
  replaceParent?: boolean;
}): Promise<GuardianResult> {
  const student = await Student.findById(opts.studentId).select("firstName lastName guardian parent school");
  if (!student) return { status: "none" };
  const email = normalizeEmail(student.guardian?.email);
  if (!email) return { status: "none" };
  if (!isEmail(email)) return { status: "invalid" };

  const user = await User.findOne({ email, accountStatus: { $ne: "deleted" } })
    .select("firstName lastName email role isActive accountStatus")
    .lean<LeanUser | null>();

  if (!user) {
    if (!opts.invite) return { status: "not-invited" };
    const invited = await inviteParent(email, opts.schoolId, opts.actor, student.guardian?.name || "");
    return invited.ok ? { status: "invited", email } : { status: "not-invited", reason: invited.reason };
  }
  if (user.role !== "parent") return { status: "staff", roleLabel: roleLabel(user.role).toLowerCase(), name: fullName(user) };
  // Invitation not accepted yet: they're linked when they accept it
  if (!user.isActive) return { status: "pending", parentName: fullName(user) };

  if (student.parent && str(student.parent) === str(user._id)) return { status: "already-linked", parentName: fullName(user) };
  if (student.parent && !opts.replaceParent) {
    const current = await User.findById(student.parent).select("firstName lastName email").lean<LeanUser | null>();
    // A parent account that no longer exists doesn't block the link
    if (current) return { status: "conflict", parentName: fullName(user), currentParentName: fullName(current) };
  }

  const before = { _id: student._id, firstName: student.firstName, lastName: student.lastName, parent: student.parent };
  await Student.updateOne({ _id: student._id }, { parent: user._id, parentAssignedAt: new Date(), parentAssignedBy: opts.actor._id, updatedAt: new Date() });
  await ensureParentMembership(user._id, opts.schoolId, opts.actor._id);
  await logLink(opts.actor, opts.schoolId, before, user, "matched by parent / guardian email");
  await tellParent(user._id, opts.schoolId, [student]);
  return { status: "linked", parentName: fullName(user) };
}

/**
 * Links children waiting for this parent's email: on sign-in and when an invitation is
 * accepted. Only children with no parent yet, and only once the email is confirmed.
 * Schools that removed the parent are left alone.
 */
export async function linkWaitingChildren(userId: unknown, extraEmails: string[] = []): Promise<number> {
  const user = await User.findById(userId).select("firstName lastName email role isActive isEmailVerified accountStatus").lean<
    (LeanUser & { isEmailVerified?: boolean }) | null
  >();
  if (!user || user.role !== "parent" || !user.isActive || !user.isEmailVerified || user.accountStatus === "deleted") return 0;
  const emails = [...new Set([user.email, ...extraEmails].map(normalizeEmail).filter(Boolean))];

  const waiting = await Student.find({ "guardian.email": { $in: emails }, parent: null, isActive: true })
    .collation(EMAIL_COLLATION)
    .select("firstName lastName school")
    .lean<{ _id: Types.ObjectId; firstName?: string; lastName?: string; school: Types.ObjectId }[]>();
  if (!waiting.length) return 0;

  const removedAt = new Set(
    (await SchoolMember.find({ user: user._id, school: { $in: waiting.map((s) => s.school) }, status: "removed" }).select("school").lean()).map((m) => str(m.school))
  );
  const bySchool = new Map<string, typeof waiting>();
  for (const s of waiting) {
    const school = str(s.school);
    if (removedAt.has(school)) continue;
    bySchool.set(school, [...(bySchool.get(school) ?? []), s]);
  }

  let linked = 0;
  for (const [schoolId, children] of bySchool) {
    const done: typeof children = [];
    for (const child of children) {
      // parent: null again, so a link made a moment ago by staff is never overwritten
      const res = await Student.updateOne({ _id: child._id, parent: null }, { parent: user._id, parentAssignedAt: new Date(), parentAssignedBy: null, updatedAt: new Date() });
      if (res.modifiedCount) {
        done.push(child);
        await logLink(null, schoolId, { ...child, parent: null }, user, "parent signed in with the parent / guardian email");
      }
    }
    if (!done.length) continue;
    linked += done.length;
    await ensureParentMembership(user._id, schoolId, null);
    await tellParent(user._id, schoolId, done);
  }
  return linked;
}

export type ParentMatch = {
  studentId: string;
  studentName: string;
  className: string;
  guardianEmail: string;
  parentId: string;
  parentName: string;
};

/** Students at the school with no parent whose guardian email matches an active parent account. */
export async function findParentMatches(schoolId: string): Promise<{ matches: ParentMatch[]; staffEmails: number; noAccount: number }> {
  const students = await Student.find({ school: schoolId, isActive: true, parent: null, "guardian.email": { $nin: [null, ""] } })
    .select("firstName lastName guardian.email class")
    .populate("class", "name")
    .lean<{ _id: Types.ObjectId; firstName?: string; lastName?: string; guardian?: { email?: string }; class?: { name?: string } | null }[]>();
  const emails = [...new Set(students.map((s) => normalizeEmail(s.guardian?.email)).filter(isEmail))];
  if (!emails.length) return { matches: [], staffEmails: 0, noAccount: 0 };

  const users = await User.find({ email: { $in: emails }, accountStatus: { $ne: "deleted" } })
    .select("firstName lastName email role isActive")
    .lean<LeanUser[]>();
  const byEmail = new Map(users.map((u) => [u.email, u]));

  const matches: ParentMatch[] = [];
  let staffEmails = 0;
  let noAccount = 0;
  for (const s of students) {
    const email = normalizeEmail(s.guardian?.email);
    const u = byEmail.get(email);
    if (!u) {
      if (isEmail(email)) noAccount++;
      continue;
    }
    if (u.role !== "parent") {
      staffEmails++;
      continue;
    }
    if (!u.isActive) continue;
    matches.push({
      studentId: str(s._id),
      studentName: [s.firstName, s.lastName].filter(Boolean).join(" "),
      className: s.class?.name || "",
      guardianEmail: email,
      parentId: str(u._id),
      parentName: fullName(u),
    });
  }
  matches.sort((a, b) => a.parentName.localeCompare(b.parentName) || a.studentName.localeCompare(b.studentName));
  return { matches, staffEmails, noAccount };
}

/** Links the chosen matches (re-checked, so a stale list can't link the wrong parent). */
export async function linkParentMatches(schoolId: string, studentIds: string[], actor: Actor) {
  const wanted = new Set(studentIds.map(String));
  const { matches } = await findParentMatches(schoolId);
  const chosen = matches.filter((m) => wanted.has(m.studentId));
  const byParent = new Map<string, { firstName?: string; lastName?: string }[]>();
  let linked = 0;
  for (const m of chosen) {
    const res = await Student.updateOne(
      { _id: m.studentId, school: schoolId, parent: null },
      { parent: m.parentId, parentAssignedAt: new Date(), parentAssignedBy: actor._id, updatedAt: new Date() }
    );
    if (!res.modifiedCount) continue;
    linked++;
    const [firstName, ...rest] = m.studentName.split(" ");
    const parent = await User.findById(m.parentId).select("firstName lastName email role").lean<LeanUser | null>();
    if (parent) await logLink(actor, schoolId, { _id: m.studentId, firstName, lastName: rest.join(" "), parent: null }, parent, "Find parent matches");
    byParent.set(m.parentId, [...(byParent.get(m.parentId) ?? []), { firstName, lastName: rest.join(" ") }]);
  }
  for (const [parentId, children] of byParent) {
    await ensureParentMembership(parentId, schoolId, actor._id);
    await tellParent(parentId, schoolId, children);
  }
  return { linked, skipped: wanted.size - linked };
}

/** Bulk upload: link students whose guardian email belongs to an active parent account. */
export async function linkImportedStudents(schoolId: string, studentIds: unknown[], actor: Actor) {
  if (!studentIds.length) return 0;
  const { matches } = await findParentMatches(schoolId);
  const ids = new Set(studentIds.map(str));
  const res = await linkParentMatches(
    schoolId,
    matches.filter((m) => ids.has(m.studentId)).map((m) => m.studentId),
    actor
  );
  return res.linked;
}
