import crypto from "crypto";
import mongoose, { Types } from "mongoose";
import Student from "@/app/server/models/Student";
import School from "@/app/server/models/School";
import Class from "@/app/server/models/Class";
import Subject from "@/app/server/models/Subject";
import SchoolMember from "@/app/server/models/SchoolMember";
import User from "@/app/server/models/User";
import StudentBill from "@/app/server/models/StudentBill";
import ReportCard from "@/app/server/models/ReportCard";
import Assessment from "@/app/server/models/Assessment";
import Attendance from "@/app/server/models/Attendance";
import Transfer from "@/app/server/models/Transfer";
import HealthRecord from "@/app/server/models/HealthRecord";
import { HEALTH_FIELDS } from "@/utils/health";

/**
 * Moving students, staff and parents between schools (platform admins only).
 *
 * Students: the old record stays with the old school, inactive and marked "transferred out",
 * with all its history. A new record is created at the new school (new enrolment number, new
 * class, same parent) that points back to the old one, so the new school can read the
 * previous school's published report cards and summaries without being able to change them.
 *
 * Parents follow their child: they join the new school, and keep the old school only while
 * they still have another child there.
 *
 * Staff: membership at the old school ends (kept, inactive), a new one starts at the new
 * school, and the classes and subjects they led at the old school are handed to someone else
 * (or left unassigned) as chosen in the wizard.
 *
 * Each transfer is previewed first (dry run, nothing saved), then performed in one database
 * transaction and logged in Transfer.
 */

export class TransferError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

const isId = (v: unknown): v is string => typeof v === "string" && Types.ObjectId.isValid(v);
const fullName = (p?: { firstName?: string; lastName?: string } | null) => [p?.firstName, p?.lastName].filter(Boolean).join(" ").trim();
const STAFF_ROLES = ["school-leader", "learning-specialist", "teacher", "staff"];

async function loadSchools(fromSchoolId: unknown, toSchoolId: unknown) {
  if (!isId(fromSchoolId) || !isId(toSchoolId)) throw new TransferError("Choose both schools");
  if (fromSchoolId === toSchoolId) throw new TransferError("Choose a different school to transfer to");
  const [from, to] = await Promise.all([
    School.findById(fromSchoolId).select("name isActive").lean(),
    School.findById(toSchoolId).select("name isActive").lean(),
  ]);
  if (!from) throw new TransferError("The current school wasn't found", 404);
  if (!to) throw new TransferError("The new school wasn't found", 404);
  if (to.isActive === false) throw new TransferError(`${to.name} is not active, so nobody can be transferred to it`);
  return { from, to };
}

async function nextEnrolmentNo(schoolId: Types.ObjectId | string) {
  const rows = await Student.find({ school: schoolId, enrollmentNo: /^KIDSTU-\d+$/ }).select("enrollmentNo").lean();
  const max = rows.reduce((m, r) => Math.max(m, Number(String(r.enrollmentNo).slice(7)) || 0), 0);
  return `KIDSTU-${String(max + 1).padStart(6, "0")}`;
}

/** Make sure `userId` has an active membership with `role` at `schoolId` (reactivating an old one). */
async function ensureActiveMembership(userId: unknown, schoolId: unknown, role: string, adminId: unknown, session: mongoose.ClientSession) {
  const existing = await SchoolMember.findOne({ user: userId, school: schoolId }).session(session);
  if (existing) {
    const wasActive = existing.status === "active";
    // A parent who is already staff there keeps their staff role; otherwise use the transfer's role
    if (!(role === "parent" && wasActive && existing.role !== "parent")) existing.role = role as typeof existing.role;
    existing.status = "active";
    existing.acceptedAt = existing.acceptedAt || new Date();
    await existing.save({ session });
    return wasActive ? "already-member" : "reactivated";
  }
  await SchoolMember.create([{ user: userId, school: schoolId, role, status: "active", invitedBy: adminId, acceptedAt: new Date() }], { session });
  return "added";
}

async function runInTransaction<T>(work: (session: mongoose.ClientSession) => Promise<T>): Promise<T> {
  const session = await mongoose.startSession();
  try {
    let result: T;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

// ---------------------------------------------------------------------------------------------
// Students

export async function transferStudent(
  input: { studentId?: unknown; toSchoolId?: unknown; toClassId?: unknown; note?: unknown },
  admin: { _id: unknown },
  dryRun: boolean
) {
  if (!isId(input.studentId)) throw new TransferError("Choose the student");
  const student = await Student.findById(input.studentId).populate<{ class: { name?: string } | null }>("class", "name").populate<{ parent: { _id: Types.ObjectId; firstName?: string; lastName?: string; email?: string; schoolId?: Types.ObjectId } | null }>("parent", "firstName lastName email schoolId");
  if (!student) throw new TransferError("The student wasn't found", 404);
  if (student.transferredOut?.at) throw new TransferError("This student has already been transferred out of this school");
  if (student.isActive === false) throw new TransferError("This student is not active (deleted). Restore them first if they should move");

  const { from, to } = await loadSchools(String(student.school), input.toSchoolId);
  if (!isId(input.toClassId)) throw new TransferError(`Choose a class at ${to.name}`);
  const toClass = await Class.findOne({ _id: input.toClassId, school: to._id, isActive: { $ne: false } }).select("name").lean();
  if (!toClass) throw new TransferError(`That class isn't at ${to.name}`);

  const parent = student.parent;
  const [otherChildrenAtOld, parentMembershipNew, unpaidBills, history] = await Promise.all([
    parent ? Student.countDocuments({ parent: parent._id, school: from._id, isActive: { $ne: false }, _id: { $ne: student._id } }) : 0,
    parent ? SchoolMember.findOne({ user: parent._id, school: to._id }).select("status role").lean() : null,
    StudentBill.find({ student: student._id, school: from._id, status: { $in: ["unpaid", "partial"] } }).select("balance").lean(),
    Promise.all([
      ReportCard.countDocuments({ student: student._id, status: "published" }),
      Assessment.countDocuments({ student: student._id }),
      Attendance.countDocuments({ student: student._id }),
    ]),
  ]);
  const newEnrolment = await nextEnrolmentNo(to._id);
  const name = fullName(student);
  const preview = {
    type: "student" as const,
    name,
    from: { id: String(from._id), name: from.name, enrolment: student.enrollmentNo || null, class: student.class?.name || null },
    to: { id: String(to._id), name: to.name, enrolment: newEnrolment, class: toClass.name },
    parent: parent
      ? {
          name: fullName(parent) || parent.email,
          email: parent.email,
          newSchool: parentMembershipNew?.status === "active" ? "already a member" : "will join",
          oldSchool: otherChildrenAtOld > 0 ? `keeps access (${otherChildrenAtOld} other child${otherChildrenAtOld === 1 ? "" : "ren"} there)` : "access ends (no other children there)",
        }
      : null,
    staysAtOldSchool: { publishedReportCards: history[0], assessments: history[1], attendanceRecords: history[2] },
    warnings: [
      ...(unpaidBills.length
        ? [`${unpaidBills.length} unpaid or part-paid bill${unpaidBills.length === 1 ? "" : "s"} (₦${unpaidBills.reduce((s, b) => s + (Number(b.balance) || 0), 0).toLocaleString()}) stay with ${from.name}.`]
        : []),
      ...(!parent ? ["No parent is linked to this student, so no parent account moves with them."] : []),
    ],
  };
  if (dryRun) return { preview };

  const result = await runInTransaction(async (session) => {
    const now = new Date();
    const transferId = new Types.ObjectId();
    const newId = new Types.ObjectId();
    const enrolment = await nextEnrolmentNo(to._id); // re-read inside the transaction

    await Student.create(
      [
        {
          _id: newId,
          firstName: student.firstName,
          lastName: student.lastName,
          email: student.email,
          dateOfBirth: student.dateOfBirth,
          gender: student.gender,
          guardian: student.guardian,
          address: student.address,
          phone: student.phone,
          medicalInfo: student.medicalInfo,
          picture: student.picture,
          schoolType: student.schoolType,
          parent: parent?._id || null,
          parentAssignedAt: parent ? now : undefined,
          parentAssignedBy: parent ? admin._id : undefined,
          class: toClass._id,
          school: to._id,
          enrollmentNo: enrolment,
          qrCode: `KC-STU-${to._id}-${newId}-${crypto.randomBytes(4).toString("hex")}`.toUpperCase(),
          isActive: true,
          admissionDate: now,
          createdBy: admin._id,
          transferredIn: { school: from._id, student: student._id, at: now, transfer: transferId },
        },
      ],
      { session }
    );
    await Student.updateOne(
      { _id: student._id },
      { $set: { isActive: false, transferredOut: { school: to._id, student: newId, at: now, transfer: transferId } } },
      { session }
    );

    // The health record goes with the pupil: the new school gets a copy, the old one keeps its own
    const health = await HealthRecord.findOne({ school: from._id, student: student._id }).session(session).lean<Record<string, unknown> | null>();
    if (health) {
      const copy = Object.fromEntries([...HEALTH_FIELDS, "reviewedAt", "updatedBy"].map((k) => [k, health[k]]));
      await HealthRecord.create([{ ...copy, school: to._id, student: newId }], { session });
    }

    let parentChange: Record<string, string> | null = null;
    if (parent) {
      const joined = await ensureActiveMembership(parent._id, to._id, "parent", admin._id, session);
      let oldAccess = "kept";
      if (otherChildrenAtOld === 0) {
        const r = await SchoolMember.updateOne({ user: parent._id, school: from._id, role: "parent", status: "active" }, { $set: { status: "inactive" } }, { session });
        oldAccess = r.modifiedCount ? "ended" : "unchanged";
        if (String(parent.schoolId || "") === String(from._id)) await User.updateOne({ _id: parent._id }, { $set: { schoolId: to._id } }, { session });
      }
      parentChange = { newSchool: joined, oldSchool: oldAccess };
    }

    await Transfer.create(
      [
        {
          _id: transferId,
          type: "student",
          fromSchool: from._id,
          toSchool: to._id,
          student: student._id,
          newStudent: newId,
          user: parent?._id,
          name,
          performedBy: admin._id,
          note: typeof input.note === "string" ? input.note.slice(0, 500) : undefined,
          details: { oldEnrolment: student.enrollmentNo, newEnrolment: enrolment, oldClass: student.class?.name, newClass: toClass.name, parent: parentChange, healthRecord: !!health },
        },
      ],
      { session }
    );
    return { transferId: String(transferId), newStudentId: String(newId), newEnrolment: enrolment };
  });
  return { preview, result };
}

// ---------------------------------------------------------------------------------------------
// Staff

export async function transferStaff(
  input: { userId?: unknown; fromSchoolId?: unknown; toSchoolId?: unknown; role?: unknown; classHandover?: unknown; subjectHandover?: unknown; note?: unknown },
  admin: { _id: unknown },
  dryRun: boolean
) {
  if (!isId(input.userId)) throw new TransferError("Choose the staff member");
  const { from, to } = await loadSchools(input.fromSchoolId, input.toSchoolId);
  const user = await User.findById(input.userId).select("firstName lastName email role schoolId").lean();
  if (!user) throw new TransferError("That person wasn't found", 404);
  const membership = await SchoolMember.findOne({ user: user._id, school: from._id, status: "active", role: { $in: STAFF_ROLES } }).lean();
  if (!membership) throw new TransferError(`${fullName(user) || user.email} isn't active staff at ${from.name}`);
  const role = typeof input.role === "string" && STAFF_ROLES.includes(input.role) ? input.role : membership.role;

  const [classes, subjects, colleagues, newMembership] = await Promise.all([
    Class.find({ school: from._id, classTeacher: user._id, isActive: { $ne: false } }).select("name").sort({ name: 1 }).lean(),
    Subject.find({ school: from._id, teacher: user._id, isActive: { $ne: false } }).select("name").sort({ name: 1 }).lean(),
    SchoolMember.find({ school: from._id, status: "active", role: { $in: STAFF_ROLES }, user: { $ne: user._id } })
      .populate<{ user: { _id: Types.ObjectId; firstName?: string; lastName?: string; email?: string } | null }>("user", "firstName lastName email")
      .lean(),
    SchoolMember.findOne({ user: user._id, school: to._id }).select("status role").lean(),
  ]);
  const colleagueIds = new Set(colleagues.filter((c) => c.user).map((c) => String(c.user._id)));

  const readHandover = (raw: unknown, items: { _id: Types.ObjectId; name?: string }[], what: string) => {
    const map = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    return items.map((it) => {
      const choice = map[String(it._id)];
      if (choice === undefined || choice === null || choice === "") return { id: String(it._id), name: it.name, to: null as string | null };
      if (!isId(choice) || !colleagueIds.has(choice)) throw new TransferError(`Choose someone at ${from.name} to take over ${what} ${it.name}, or leave it unassigned`);
      return { id: String(it._id), name: it.name, to: choice };
    });
  };
  const classPlan = readHandover(input.classHandover, classes, "class");
  const subjectPlan = readHandover(input.subjectHandover, subjects, "subject");
  const colleagueName = (id: string | null) => {
    if (!id) return "Unassigned";
    const c = colleagues.find((x) => x.user && String(x.user._id) === id);
    return fullName(c?.user) || c?.user?.email || "Unknown";
  };

  const name = fullName(user) || user.email;
  const preview = {
    type: "staff" as const,
    name,
    email: user.email,
    from: { id: String(from._id), name: from.name, role: membership.role },
    to: { id: String(to._id), name: to.name, role, membership: newMembership?.status === "active" ? "already a member" : "will join" },
    classes: classPlan.map((c) => ({ ...c, toName: colleagueName(c.to) })),
    subjects: subjectPlan.map((s) => ({ ...s, toName: colleagueName(s.to) })),
    colleagues: colleagues
      .filter((c) => c.user)
      .map((c) => ({ id: String(c.user._id), name: fullName(c.user) || c.user.email, role: c.role }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    warnings: [
      ...(classPlan.some((c) => !c.to) || subjectPlan.some((s) => !s.to) ? [`Anything left unassigned will have no teacher at ${from.name} until the school assigns one.`] : []),
    ],
  };
  if (dryRun) return { preview };

  const result = await runInTransaction(async (session) => {
    await SchoolMember.updateOne({ _id: membership._id }, { $set: { status: "inactive" } }, { session });
    const joined = await ensureActiveMembership(user._id, to._id, role, admin._id, session);
    for (const c of classPlan) {
      await Class.updateOne({ _id: c.id, school: from._id }, c.to ? { $set: { classTeacher: c.to } } : { $unset: { classTeacher: "" } }, { session });
    }
    for (const s of subjectPlan) {
      await Subject.updateOne({ _id: s.id, school: from._id }, s.to ? { $set: { teacher: s.to } } : { $unset: { teacher: "" } }, { session });
    }
    // Their main school becomes the new one; the account role follows a school role change
    const schoolAccountRoles = ["school-leader", "learning-specialist", "teacher"];
    const update: Record<string, unknown> = { schoolId: to._id };
    if (schoolAccountRoles.includes(user.role) && schoolAccountRoles.includes(role)) {
      const elsewhere = await SchoolMember.exists({ user: user._id, school: { $nin: [from._id, to._id] }, status: "active" }).session(session);
      if (!elsewhere) update.role = role;
    }
    await User.updateOne({ _id: user._id }, { $set: update }, { session });

    const [log] = await Transfer.create(
      [
        {
          type: "staff",
          fromSchool: from._id,
          toSchool: to._id,
          user: user._id,
          role,
          name,
          performedBy: admin._id,
          note: typeof input.note === "string" ? input.note.slice(0, 500) : undefined,
          details: {
            oldRole: membership.role,
            newMembership: joined,
            classes: preview.classes.map((c) => ({ name: c.name, to: c.toName })),
            subjects: preview.subjects.map((s) => ({ name: s.name, to: s.toName })),
          },
        },
      ],
      { session }
    );
    return { transferId: String(log._id) };
  });
  return { preview, result };
}

// ---------------------------------------------------------------------------------------------
// Parents (without moving children: those move with the student wizard)

export async function transferParent(
  input: { userId?: unknown; fromSchoolId?: unknown; toSchoolId?: unknown; note?: unknown },
  admin: { _id: unknown },
  dryRun: boolean
) {
  if (!isId(input.userId)) throw new TransferError("Choose the parent");
  const { from, to } = await loadSchools(input.fromSchoolId, input.toSchoolId);
  const user = await User.findById(input.userId).select("firstName lastName email schoolId").lean();
  if (!user) throw new TransferError("That parent wasn't found", 404);
  const membership = await SchoolMember.findOne({ user: user._id, school: from._id, status: "active", role: "parent" }).lean();
  if (!membership) throw new TransferError(`${fullName(user) || user.email} isn't an active parent at ${from.name}`);

  const [children, newMembership] = await Promise.all([
    Student.find({ parent: user._id, school: from._id, isActive: { $ne: false } }).select("firstName lastName").lean(),
    SchoolMember.findOne({ user: user._id, school: to._id }).select("status").lean(),
  ]);
  const name = fullName(user) || user.email;
  const preview = {
    type: "parent" as const,
    name,
    email: user.email,
    from: { id: String(from._id), name: from.name, access: children.length ? "keeps access while their children are there" : "access ends" },
    to: { id: String(to._id), name: to.name, membership: newMembership?.status === "active" ? "already a member" : "will join" },
    childrenStaying: children.map((c) => fullName(c)),
    warnings: children.length
      ? [
          `${children.length} child${children.length === 1 ? " is" : "ren are"} still at ${from.name}. They stay there; to move a child too, use the Student transfer (the parent then follows automatically).`,
        ]
      : [],
  };
  if (dryRun) return { preview };

  const result = await runInTransaction(async (session) => {
    const joined = await ensureActiveMembership(user._id, to._id, "parent", admin._id, session);
    if (!children.length) {
      await SchoolMember.updateOne({ _id: membership._id }, { $set: { status: "inactive" } }, { session });
      if (String(user.schoolId || "") === String(from._id)) await User.updateOne({ _id: user._id }, { $set: { schoolId: to._id } }, { session });
    }
    const [log] = await Transfer.create(
      [
        {
          type: "parent",
          fromSchool: from._id,
          toSchool: to._id,
          user: user._id,
          role: "parent",
          name,
          performedBy: admin._id,
          note: typeof input.note === "string" ? input.note.slice(0, 500) : undefined,
          details: { newMembership: joined, oldAccess: children.length ? "kept" : "ended", childrenStaying: preview.childrenStaying },
        },
      ],
      { session }
    );
    return { transferId: String(log._id) };
  });
  return { preview, result };
}

// ---------------------------------------------------------------------------------------------
// Lookups for the wizard

export async function lookups(view: string, params: URLSearchParams) {
  const schoolId = params.get("schoolId");
  const q = (params.get("q") || "").trim();
  const rx = q ? new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") : null;

  if (view === "schools") {
    const schools = await School.find({ isActive: { $ne: false } }).select("name location address").sort({ name: 1 }).lean();
    return schools.map((s) => ({ id: String(s._id), name: s.name }));
  }
  if (!isId(schoolId)) throw new TransferError("schoolId is required");

  if (view === "classes") {
    const classes = await Class.find({ school: schoolId, isActive: { $ne: false } }).select("name").lean();
    return classes.map((c) => ({ id: String(c._id), name: c.name })).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  }
  if (view === "students") {
    const filter: Record<string, unknown> = { school: schoolId, isActive: { $ne: false } };
    if (rx) filter.$or = [{ firstName: rx }, { lastName: rx }, { enrollmentNo: rx }];
    const students = await Student.find(filter).select("firstName lastName enrollmentNo class parent").populate("class", "name").populate("parent", "firstName lastName").sort({ firstName: 1, lastName: 1 }).limit(50).lean();
    return students.map((s) => ({
      id: String(s._id),
      name: fullName(s),
      detail: [s.enrollmentNo, (s.class as { name?: string } | null)?.name].filter(Boolean).join(" · "),
      parent: fullName(s.parent as { firstName?: string; lastName?: string } | null) || null,
    }));
  }
  if (view === "staff" || view === "parents") {
    const roles = view === "staff" ? STAFF_ROLES : ["parent"];
    const members = await SchoolMember.find({ school: schoolId, status: "active", role: { $in: roles } })
      .populate<{ user: { _id: Types.ObjectId; firstName?: string; lastName?: string; email?: string } | null }>("user", "firstName lastName email")
      .lean();
    return members
      .filter((m) => m.user && (!rx || rx.test(fullName(m.user)) || rx.test(m.user.email || "")))
      .map((m) => ({ id: String(m.user._id), name: fullName(m.user) || m.user.email, detail: [m.role.replace(/-/g, " "), m.user.email].join(" · ") }))
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 50);
  }
  throw new TransferError("Unknown lookup");
}

export async function recentTransfers(limit = 30) {
  const rows = await Transfer.find({})
    .sort({ createdAt: -1 })
    .limit(limit)
    .populate("fromSchool", "name")
    .populate("toSchool", "name")
    .populate("performedBy", "firstName lastName")
    .lean();
  return rows.map((t) => ({
    id: String(t._id),
    type: t.type,
    name: t.name,
    from: (t.fromSchool as { name?: string } | null)?.name || "—",
    to: (t.toSchool as { name?: string } | null)?.name || "—",
    by: fullName(t.performedBy as { firstName?: string; lastName?: string } | null),
    at: t.createdAt,
    details: t.details,
    note: t.note,
  }));
}
