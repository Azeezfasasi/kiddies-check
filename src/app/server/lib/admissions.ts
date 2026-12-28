import crypto from "crypto";
import mongoose from "mongoose";
import AdmissionForm from "@/app/server/models/AdmissionForm";
import Class from "@/app/server/models/Class";
import ProspectiveStudent from "@/app/server/models/ProspectiveStudent";
import School from "@/app/server/models/School";
import Student from "@/app/server/models/Student";
import { isMemberAs } from "@/app/server/lib/health";
import { allowedAt, type GateMode, schoolFeatureLevels } from "@/app/server/lib/schoolFeatures";
import { staffOf } from "@/app/server/lib/staffAttendance";
import { notifyEach, runAfterResponse } from "@/app/server/lib/push/fanout";
import { appUrl } from "@/app/server/lib/meetings";
import { sendEmailViaBrevo } from "@/app/server/utils/brevoEmailService";
import { type AdmissionEmail, linksEmail, receivedEmail } from "@/app/server/templates/admissionEmailTemplates";
import { featureMessage } from "@/utils/schoolFeatures";
import { can } from "@/utils/roles";
import {
  admissionsLink,
  answerText,
  type ClassOption,
  FILE_KEYS,
  FILE_LABELS,
  formQuestions,
  isSlug,
  LEGACY_STATUSES,
  makeReference,
  normalStatus,
  progressSteps,
  type Question,
  RESERVED_SLUGS,
  slugify,
  STATUS_LABELS,
  trackPath,
} from "@/utils/admissions";

/**
 * Online admissions, server side. Who can do what:
 *   - school leaders and learning specialists of the school, and KiddiesCheck admins: set up the
 *     application form, see every application and its documents, and move it through the steps
 *   - KiddiesCheck staff roles: as their permission for "prospective" allows (view or edit)
 *   - families: send the form without an account, then see their application and add or replace
 *     documents through the private link in their emails
 */

type AdmissionUser = {
  _id: unknown;
  role?: string;
  email?: string;
  firstName?: string;
  lastName?: string;
  schoolId?: unknown;
  managedSchools?: unknown[];
} | null | undefined;

export type AdmissionAccess = { ok: true; canEdit: boolean; status?: undefined; message?: undefined } | { ok: false; status: number; message: string; canEdit?: undefined };

export async function admissionsAccess(user: AdmissionUser, schoolId: unknown, mode: GateMode): Promise<AdmissionAccess> {
  if (!user) return { ok: false, status: 401, message: "Sign in first" };
  if (typeof schoolId !== "string" || !mongoose.isValidObjectId(schoolId)) return { ok: false, status: 400, message: "Choose a school first" };

  let allowed: "edit" | "view" | null = null;
  if (user.role === "admin") allowed = "edit";
  else if (user.role === "school-leader" && (await isMemberAs(user, schoolId, "school-leader"))) allowed = "edit";
  else if (user.role === "learning-specialist" && (await isMemberAs(user, schoolId, "learning-specialist"))) allowed = "edit";
  else if (can(user.role, "prospective", "edit")) allowed = "edit";
  else if (can(user.role, "prospective", "view")) allowed = "view";
  if (!allowed) return { ok: false, status: 403, message: "Admissions are for the school's leaders and learning specialists" };
  if (mode === "write" && allowed !== "edit") return { ok: false, status: 403, message: "You can view admissions but not change them" };

  const level = (await schoolFeatureLevels(schoolId)).prospective;
  if (!allowedAt(user, "prospective", level, mode)) return { ok: false, status: 403, message: featureMessage("prospective", level) };
  return { ok: true, canEdit: allowed === "edit" && allowedAt(user, "prospective", level, "write") };
}

// ---- The form ---------------------------------------------------------------------------------

type FormDoc = {
  _id: unknown;
  school: unknown;
  slug: string;
  isOpen: boolean;
  intro?: string;
  closedMessage?: string;
  classIds?: unknown[];
  questions?: unknown[];
  updatedAt?: Date;
};

/** Is this web address name free for this school? */
export async function slugTaken(slug: string, schoolId: string) {
  if (RESERVED_SLUGS.includes(slug)) return true;
  return !!(await AdmissionForm.exists({ slug, school: { $ne: schoolId } }));
}

async function freeSlug(name: string, schoolId: string) {
  const base = slugify(name);
  for (let i = 0; i < 50; i++) {
    const s = i === 0 ? base : `${base.slice(0, 55)}-${i + 1}`;
    if (isSlug(s) && !(await slugTaken(s, schoolId))) return s;
  }
  return `${base.slice(0, 40)}-${crypto.randomBytes(4).toString("hex")}`;
}

/** The school's form, made with the default questions if it has none yet. */
export async function ensureForm(schoolId: string): Promise<FormDoc> {
  const found = await AdmissionForm.findOne({ school: schoolId }).lean<FormDoc>();
  if (found) return found;
  const school = await School.findById(schoolId).select("name").lean<{ name?: string }>();
  const slug = await freeSlug(school?.name || "school", schoolId);
  try {
    await AdmissionForm.create({ school: schoolId, slug, isOpen: true, questions: formQuestions(null) });
  } catch (error) {
    // Two first visits at once: the other one made it
    if ((error as { code?: number })?.code !== 11000) throw error;
  }
  return (await AdmissionForm.findOne({ school: schoolId }).lean<FormDoc>()) as FormDoc;
}

/** The classes families can pick, in the school's order. */
export async function classOptions(schoolId: string, form: { classIds?: unknown[] }): Promise<ClassOption[]> {
  const chosen = (form.classIds || []).map(String);
  const classes = await Class.find({ school: schoolId, isActive: { $ne: false }, ...(chosen.length ? { _id: { $in: chosen } } : {}) })
    .select("name level section")
    .sort({ name: 1 })
    .lean<{ _id: unknown; name?: string; section?: string }[]>();
  return classes.map((c) => ({ id: String(c._id), name: [c.name, c.section].filter(Boolean).join(" ") || "Class" }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

/** Every active class of the school, for choosing which ones take applications. */
export const allClasses = (schoolId: string) => classOptions(schoolId, {});

export const formOf = (form: FormDoc): { questions: Question[] } & Omit<FormDoc, "questions"> => ({ ...form, questions: formQuestions(form.questions) });

// ---- Records ----------------------------------------------------------------------------------

/** Records from before online admissions (pending / approved / rejected) moved to the new steps. */
export async function moveLegacy(schoolId: string) {
  const old = await ProspectiveStudent.find({ school: schoolId, status: { $in: LEGACY_STATUSES } })
    .select("status approvedAt rejectedAt createdAt approvedBy")
    .lean<{ _id: unknown; status: string; approvedAt?: Date; rejectedAt?: Date; createdAt?: Date; approvedBy?: unknown }[]>();
  if (!old.length) return 0;
  await ProspectiveStudent.bulkWrite(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the old status values are outside the typed filter
    old.map<any>((r) => {
      const status = normalStatus(r.status);
      const at = r.approvedAt || r.rejectedAt || r.createdAt || new Date();
      return {
        updateOne: {
          filter: { _id: r._id, status: r.status },
          update: {
            $set: { status, statusAt: at },
            $push: { history: { $each: [{ status: "applied", at: r.createdAt || at }, ...(status === "applied" ? [] : [{ status, at, by: r.approvedBy }])] } },
          },
        },
      };
    })
  );
  return old.length;
}

export const newToken = () => crypto.randomBytes(24).toString("base64url");
export const hashToken = (token: string) => crypto.createHash("sha256").update(token).digest("hex");
export const isToken = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{32}$/.test(v);

export async function newReference() {
  for (let i = 0; i < 10; i++) {
    const ref = makeReference((n) => crypto.randomInt(n));
    if (!(await ProspectiveStudent.exists({ reference: ref }))) return ref;
  }
  return `KC-${crypto.randomBytes(5).toString("hex").toUpperCase()}`;
}

/** One-way, keyed hash of the sender's network address, to count applications per device. */
export function deviceHash(req: Request) {
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || req.headers.get("x-real-ip") || "unknown";
  return crypto.createHmac("sha256", process.env.JWT_SECRET || "kiddiescheck-admissions").update(`admissions:${ip}`).digest("hex");
}

const nameOf = (r: { firstName?: string; lastName?: string }) => [r.firstName, r.lastName].filter(Boolean).join(" ") || "your child";

type AppDoc = {
  _id: unknown;
  school: unknown;
  firstName?: string;
  lastName?: string;
  dateOfBirth?: Date;
  gender?: string;
  gradeLevel?: string;
  className?: string;
  classId?: { _id: unknown; name?: string; section?: string } | unknown;
  currentSchool?: string;
  source?: string;
  reference?: string;
  parentId?: unknown;
  parentName?: string;
  parentEmail?: string;
  parentPhone?: string;
  relationship?: string;
  homeAddress?: string;
  answers?: { questionId?: string; label?: string; type?: string; value?: unknown }[];
  documents?: Partial<Record<(typeof FILE_KEYS)[number], { publicId?: string; bytes?: number; contentType?: string; format?: string; uploadedAt?: Date } | null>>;
  status?: string;
  statusAt?: Date;
  history?: { status?: string; at?: Date; by?: { firstName?: string; lastName?: string } | unknown; note?: string }[];
  rejectionReason?: string;
  approvalNotes?: string;
  approvedStudentId?: unknown;
  createdAt?: Date;
};

const classLabel = (r: AppDoc) => {
  const c = r.classId as { name?: string; section?: string } | undefined;
  return (c && typeof c === "object" && "name" in c ? [c.name, c.section].filter(Boolean).join(" ") : "") || r.className || "";
};
const personName = (p: unknown) => {
  const u = p as { firstName?: string; lastName?: string } | null;
  return u && typeof u === "object" ? [u.firstName, u.lastName].filter(Boolean).join(" ") : "";
};

/** An application as the school's staff see it. */
export function staffView(r: AppDoc) {
  const status = normalStatus(r.status);
  return {
    id: String(r._id),
    reference: r.reference || "",
    source: r.source === "online" ? "online" : "signup",
    firstName: r.firstName || "",
    lastName: r.lastName || "",
    dateOfBirth: r.dateOfBirth || null,
    gender: r.gender || "",
    gradeLevel: r.gradeLevel || "",
    classId: r.classId && typeof r.classId === "object" && "_id" in (r.classId as object) ? String((r.classId as { _id: unknown })._id) : r.classId ? String(r.classId) : "",
    className: classLabel(r),
    currentSchool: r.currentSchool || "",
    parentName: r.parentName || "",
    parentEmail: r.parentEmail || "",
    parentPhone: r.parentPhone || "",
    relationship: r.relationship || "",
    homeAddress: r.homeAddress || "",
    hasAccount: !!r.parentId,
    answers: (r.answers || []).map((a) => ({ label: a.label || "", text: answerText(a) })),
    documents: FILE_KEYS.filter((k) => r.documents?.[k]?.publicId).map((k) => ({ kind: k, label: FILE_LABELS[k], bytes: r.documents?.[k]?.bytes || 0, type: r.documents?.[k]?.contentType || "", uploadedAt: r.documents?.[k]?.uploadedAt || null })),
    status,
    statusLabel: STATUS_LABELS[status],
    statusAt: r.statusAt || r.createdAt || null,
    history: (r.history || []).map((h) => ({ status: normalStatus(h.status), label: STATUS_LABELS[normalStatus(h.status)], at: h.at || null, by: personName(h.by), note: h.note || "" })),
    reason: r.rejectionReason || "",
    notes: r.approvalNotes || "",
    studentId: r.approvedStudentId ? String(r.approvedStudentId) : "",
    createdAt: r.createdAt || null,
  };
}

/** What the family sees on their private page: no staff names, no staff notes. */
export function familyView(r: AppDoc, school: { name?: string; logo?: string; email?: string; phone?: string }, slug: string | null) {
  const status = normalStatus(r.status);
  return {
    reference: r.reference || "",
    childName: nameOf(r),
    className: classLabel(r),
    parentName: r.parentName || "",
    submittedAt: r.createdAt || null,
    status,
    statusLabel: STATUS_LABELS[status],
    statusAt: r.statusAt || r.createdAt || null,
    steps: progressSteps(status),
    reason: status === "not-admitted" ? r.rejectionReason || "" : "",
    documents: FILE_KEYS.map((k) => ({ kind: k, label: FILE_LABELS[k], added: !!r.documents?.[k]?.publicId, uploadedAt: r.documents?.[k]?.uploadedAt || null })),
    // Documents can be changed until the application is decided
    canUpload: ["applied", "interview", "interviewed", "waiting"].includes(status),
    school: { name: school.name || "School", logo: school.logo || "", email: school.email || "", phone: school.phone || "" },
    applyPath: slug ? `/apply/${slug}` : "",
  };
}

// ---- Alerts -----------------------------------------------------------------------------------

async function sendAdmissionEmail(to: string, content: AdmissionEmail, replyTo: string | null, tag: string) {
  if (!to) return;
  const r = await sendEmailViaBrevo({ to, subject: content.subject, htmlContent: content.html, textContent: content.text, replyTo, tags: ["admissions", tag] });
  if (r && (r as { success?: boolean }).success === false) console.error("[Admission email]", tag, (r as { error?: string }).error);
}

/** After a family sends the form: their confirmation email, and the bell for the school's admissions staff. */
export function afterApplication(o: { appId: string; schoolId: string; token: string }) {
  runAfterResponse("Admission received", async () => {
    const [app, school] = await Promise.all([
      ProspectiveStudent.findById(o.appId).populate("classId", "name section").lean<AppDoc>(),
      School.findById(o.schoolId).select("name email").lean<{ name?: string; email?: string }>(),
    ]);
    if (!app || !school) return;
    const childName = nameOf(app);
    const missing = FILE_KEYS.filter((k) => !app.documents?.[k]?.publicId).map((k) => FILE_LABELS[k]);
    await Promise.allSettled([
      sendAdmissionEmail(
        app.parentEmail || "",
        receivedEmail({ schoolName: school.name || "The school", parentName: app.parentName || "", childName, className: classLabel(app), reference: app.reference || "", url: `${appUrl()}${trackPath(o.token)}`, missingFiles: missing }),
        school.email || null,
        "admission-received"
      ),
      (async () => {
        const staff = (await staffOf(o.schoolId)).filter((s) => s.role === "school-leader" || s.role === "learning-specialist");
        await notifyEach(
          staff.map((s) => s.id),
          () => ({
            kind: "admissions",
            key: `admissions:new:${o.appId}`,
            title: "New application",
            body: `${childName}${classLabel(app) ? ` for ${classLabel(app)}` : ""}, from ${app.parentName || "a family"}`,
            url: admissionsLink(o.appId),
            school: o.schoolId,
            group: `admissions:new:${o.schoolId}`,
          }),
          "Push new application"
        );
      })(),
    ]);
  });
}

/** Fresh private links for every application this email made to the school (older links stop working). */
export async function resendLinks(schoolId: string, email: string) {
  const school = await School.findById(schoolId).select("name email").lean<{ name?: string; email?: string }>();
  const since = new Date(Date.now() - 10 * 60 * 1000);
  const apps = await ProspectiveStudent.find({ school: schoolId, parentEmail: email, source: "online", $or: [{ linkSentAt: { $exists: false } }, { linkSentAt: { $lt: since } }] })
    .select("firstName lastName reference parentName")
    .sort({ createdAt: -1 })
    .limit(10)
    .lean<AppDoc[]>();
  if (!apps.length || !school) return 0;
  const links = [];
  for (const a of apps) {
    const token = newToken();
    await ProspectiveStudent.updateOne({ _id: a._id }, { $set: { trackTokenHash: hashToken(token), linkSentAt: new Date() } });
    links.push({ childName: nameOf(a), reference: a.reference || "", url: `${appUrl()}${trackPath(token)}` });
  }
  await sendAdmissionEmail(email, linksEmail({ schoolName: school.name || "The school", parentName: apps[0].parentName || "", applications: links }), school.email || null, "admission-links");
  return links.length;
}

// ---- Enrolling a child whose parent already has an account -------------------------------------

/** The next free KIDSTU number at the school (the highest in use plus one). */
export async function nextEnrollmentNo(schoolId: unknown) {
  const rows = await Student.find({ school: schoolId, enrollmentNo: /^KIDSTU-\d+$/i }).select("enrollmentNo").lean<{ enrollmentNo?: string }[]>();
  const top = Math.max(0, ...rows.map((r) => Number(String(r.enrollmentNo).split("-")[1]) || 0));
  return `KIDSTU-${String(top + 1).padStart(6, "0")}`;
}

/** Makes the pupil record, retrying with the next number if another enrolment took this one. */
export async function createEnrolledStudent(fields: Record<string, unknown>, schoolId: unknown) {
  for (let i = 0; i < 5; i++) {
    const enrollmentNo = await nextEnrollmentNo(schoolId);
    try {
      return await Student.create({ ...fields, school: schoolId, enrollmentNo });
    } catch (error) {
      const e = error as { code?: number; keyPattern?: Record<string, unknown> };
      if (e?.code === 11000 && e.keyPattern?.enrollmentNo) continue;
      throw error;
    }
  }
  throw new Error("Couldn't give the pupil an enrolment number. Please try again.");
}
