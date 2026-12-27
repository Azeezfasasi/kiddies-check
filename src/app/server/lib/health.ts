import mongoose from "mongoose";
import ActivityLog from "@/app/server/models/ActivityLog";
import Class from "@/app/server/models/Class";
import SchoolMember from "@/app/server/models/SchoolMember";
import Subject from "@/app/server/models/Subject";
import { allowedAt, type GateMode, schoolFeatureLevels } from "@/app/server/lib/schoolFeatures";
import { featureMessage } from "@/utils/schoolFeatures";
import { emptyHealthRecord, type HealthRecordFields } from "@/utils/health";

/**
 * Who can see and change pupil health records at a school:
 *   - KiddiesCheck admins, at any school they switch to: every pupil, can edit
 *   - school leaders and learning specialists of the school: every pupil, can edit
 *   - teachers: pupils in the classes they lead (class teacher) or teach a subject in, can edit
 *   - parents: their own children, view only
 * Nobody else, including KiddiesCheck support roles: health information is sensitive.
 *
 * Teachers who aren't assigned to any class or subject see nobody (the page tells them to ask
 * their school leader), rather than the whole school.
 */

type HealthUser = {
  _id: unknown;
  role?: string;
  email?: string;
  firstName?: string;
  lastName?: string;
  schoolId?: unknown;
  managedSchools?: unknown[];
} | null | undefined;

export type HealthWho = "admin" | "leader" | "specialist" | "teacher" | "parent";

export type HealthAccess =
  | {
      ok: true;
      who: HealthWho;
      canEdit: boolean;
      /** null: every class at the school */
      classIds: string[] | null;
      /** Set for parents: only children linked to this account */
      parentId: string | null;
      status?: undefined;
      message?: undefined;
    }
  | { ok: false; status: number; message: string; who?: undefined };

async function isMemberAs(user: NonNullable<HealthUser>, schoolId: string, role: string) {
  if (user.schoolId && String(user.schoolId) === schoolId) return true;
  // Learning specialists work in one school, so managedSchools doesn't widen their access
  if (role === "school-leader" && user.managedSchools?.some((id) => String(id) === schoolId)) return true;
  return !!(await SchoolMember.exists({ user: user._id, school: schoolId, role, status: "active" }));
}

/** The classes a teacher leads or teaches a subject in, at this school. */
export async function teacherClassIds(userId: unknown, schoolId: string) {
  const [led, subjects] = await Promise.all([
    Class.find({ school: schoolId, classTeacher: userId }).select("_id").lean<{ _id: unknown }[]>(),
    Subject.find({ school: schoolId, teacher: userId }).select("classes").lean<{ classes?: unknown[] }[]>(),
  ]);
  return [...new Set([...led.map((c) => String(c._id)), ...subjects.flatMap((s) => (s.classes || []).map(String))])];
}

export async function healthAccess(user: HealthUser, schoolId: unknown, mode: GateMode): Promise<HealthAccess> {
  if (!user) return { ok: false, status: 401, message: "Sign in first" };
  if (typeof schoolId !== "string" || !mongoose.isValidObjectId(schoolId)) return { ok: false, status: 400, message: "Choose a school first" };

  let who: HealthWho;
  if (user.role === "admin") who = "admin";
  else if (user.role === "school-leader" && (await isMemberAs(user, schoolId, "school-leader"))) who = "leader";
  else if (user.role === "learning-specialist" && (await isMemberAs(user, schoolId, "learning-specialist"))) who = "specialist";
  else if (user.role === "teacher" && (await isMemberAs(user, schoolId, "teacher"))) who = "teacher";
  else if (user.role === "parent") who = "parent";
  else return { ok: false, status: 403, message: "Health records are for the school's staff and each child's parents" };

  const canEdit = who !== "parent";
  if (mode === "write" && !canEdit) return { ok: false, status: 403, message: "Only the school can change a health record. Please tell your child's school about any changes." };

  const level = (await schoolFeatureLevels(schoolId))["health-records"];
  if (!allowedAt(user, "health-records", level, mode)) return { ok: false, status: 403, message: featureMessage("health-records", level) };

  return {
    ok: true,
    who,
    canEdit: canEdit && allowedAt(user, "health-records", level, "write"),
    classIds: who === "teacher" ? await teacherClassIds(user._id, schoolId) : null,
    parentId: who === "parent" ? String(user._id) : null,
  };
}

type OkAccess = Extract<HealthAccess, { ok: true }>;

/** The Student query for the pupils this person can see at the school. */
export function visibleStudents(access: OkAccess, schoolId: string): Record<string, unknown> {
  const filter: Record<string, unknown> = { school: schoolId, isActive: { $ne: false } };
  if (access.classIds) filter.class = { $in: access.classIds };
  if (access.parentId) filter.parent = access.parentId;
  return filter;
}

type StudentRef = { school?: unknown; class?: unknown; parent?: unknown; isActive?: boolean | null };

export function canSeeStudent(access: OkAccess, schoolId: string, s: StudentRef | null | undefined) {
  if (!s || String(s.school) !== schoolId || s.isActive === false) return false;
  const classId = s.class && typeof s.class === "object" && "_id" in s.class ? String((s.class as { _id: unknown })._id) : String(s.class);
  if (access.classIds && !access.classIds.includes(classId)) return false;
  if (access.parentId && String(s.parent || "") !== access.parentId) return false;
  return true;
}

// ---- Shapes ---------------------------------------------------------------------------------

export type HealthDoc = Partial<HealthRecordFields> & { _id?: unknown; student?: unknown; updatedAt?: Date; reviewedAt?: Date | null; updatedBy?: unknown };

/** A stored record as the form expects it, filled out with empty values. */
export function recordShape(doc: HealthDoc | null, fallbackNotes = ""): HealthRecordFields {
  const base = emptyHealthRecord(fallbackNotes);
  if (!doc) return base;
  return {
    allergies: (doc.allergies || []).map((a) => ({ name: a.name, severity: a.severity, reaction: a.reaction || "", action: a.action || "" })),
    conditions: (doc.conditions || []).map((c) => ({ name: c.name, notes: c.notes || "", action: c.action || "" })),
    medicines: (doc.medicines || []).map((m) => ({ name: m.name, dose: m.dose || "", when: m.when || "", atSchool: !!m.atSchool, notes: m.notes || "" })),
    bloodGroup: doc.bloodGroup || "",
    genotype: doc.genotype || "",
    dietary: doc.dietary || "",
    contacts: (doc.contacts || []).map((c) => ({ name: c.name, relationship: c.relationship || "", phone: c.phone, canPickUp: !!c.canPickUp })),
    doctor: { name: doc.doctor?.name || "", phone: doc.doctor?.phone || "", clinic: doc.doctor?.clinic || "" },
    notes: doc.notes || "",
  };
}

// ---- Audit ----------------------------------------------------------------------------------

const VIEW_LOG_GAP_MS = 10 * 60 * 1000;

/**
 * Health records write their own log entries (not the generic audit wrapper, which would copy
 * the request body). Entries name the pupil and the fields that changed, never what they say.
 * Opening the same record again within 10 minutes isn't logged twice.
 */
export async function logHealth(
  user: NonNullable<HealthUser>,
  schoolId: string,
  entry: { action: "view" | "update" | "create"; entityId: string; entityName: string; description: string }
) {
  try {
    if (entry.action === "view") {
      const recent = await ActivityLog.exists({
        user: user._id,
        entityType: "health-record",
        entityId: entry.entityId,
        action: "view",
        timestamp: { $gte: new Date(Date.now() - VIEW_LOG_GAP_MS) },
      });
      if (recent) return;
    }
    await ActivityLog.create({
      user: user._id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      userRole: user.role,
      school: schoolId,
      entityType: "health-record",
      ...entry,
    });
  } catch (error) {
    console.warn("[Health log error]", error);
  }
}
