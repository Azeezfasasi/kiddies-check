import crypto from "crypto";
import mongoose from "mongoose";
import AdmissionForm from "@/app/server/models/AdmissionForm";
import Class from "@/app/server/models/Class";
import ProspectiveStudent from "@/app/server/models/ProspectiveStudent";
import School from "@/app/server/models/School";
import Student from "@/app/server/models/Student";
import { isMemberAs } from "@/app/server/lib/health";
import { allowedAt, type GateMode, schoolFeatureLevels } from "@/app/server/lib/schoolFeatures";
import { getSettings, localParts, staffOf, zonedToDate } from "@/app/server/lib/staffAttendance";
import { notifyEach, runAfterResponse } from "@/app/server/lib/push/fanout";
import { appUrl } from "@/app/server/lib/meetings";
import { sendEmailViaBrevo } from "@/app/server/utils/brevoEmailService";
import {
  type AdmissionEmail,
  interviewedEmail,
  interviewEmail,
  linksEmail,
  notAdmittedEmail,
  offerEmail,
  receivedEmail,
  waitingEmail,
  withdrawnEmail,
} from "@/app/server/templates/admissionEmailTemplates";
import { meetingIcs } from "@/utils/meetingCalendar";
import { featureMessage } from "@/utils/schoolFeatures";
import { can } from "@/utils/roles";
import {
  ACTION_STATUS,
  AdmissionInputError,
  admissionsLink,
  answerText,
  canDo,
  dateLabel,
  NEXT_ACTIONS,
  reopenTo,
  type StepAction,
  type StepInput,
  timeLabel,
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

// The family's link is looked up by its hash, and also kept encrypted so every email can carry the
// same link (older emails keep working). Asking for a new link replaces both.
const linkKey = () => crypto.createHash("sha256").update(`admissions-link:${process.env.JWT_SECRET || "kiddiescheck"}`).digest();
export function sealToken(token: string) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", linkKey(), iv);
  const body = Buffer.concat([c.update(token, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), body].map((b) => b.toString("base64url")).join(".");
}
export function openToken(sealed: unknown): string | null {
  if (typeof sealed !== "string") return null;
  try {
    const [iv, tag, body] = sealed.split(".").map((p) => Buffer.from(p, "base64url"));
    const d = crypto.createDecipheriv("aes-256-gcm", linkKey(), iv);
    d.setAuthTag(tag);
    const token = Buffer.concat([d.update(body), d.final()]).toString("utf8");
    return isToken(token) ? token : null;
  } catch {
    return null;
  }
}
/** The fields to save for a new private link. */
export const linkFields = (token: string) => ({ trackTokenHash: hashToken(token), trackTokenEnc: sealToken(token) });

/** The application's private link: the one already sent, or a new one (records from before, sign-up records). */
export async function linkFor(appId: unknown) {
  const row = await ProspectiveStudent.findById(appId).select("+trackTokenEnc +trackTokenHash").lean<{ trackTokenEnc?: string; trackTokenHash?: string }>();
  const kept = openToken(row?.trackTokenEnc);
  if (kept && row?.trackTokenHash === hashToken(kept)) return `${appUrl()}${trackPath(kept)}`;
  const token = newToken();
  await ProspectiveStudent.updateOne({ _id: appId }, { $set: linkFields(token) });
  return `${appUrl()}${trackPath(token)}`;
}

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
  interview?: { at?: Date; date?: string; time?: string; minutes?: number; place?: string; note?: string } | null;
  offer?: { note?: string; replyBy?: string; at?: Date } | null;
  waitingNote?: string;
  withdrawnBy?: string;
  withdrawnNote?: string;
  staffNotes?: { text?: string; at?: Date; by?: unknown }[];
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

/** The booked interview, with its time as the family and staff read it (in the school's time zone). */
function interviewOf(r: AppDoc) {
  const i = r.interview;
  if (!i?.date || !i.time) return null;
  return { at: i.at || null, date: i.date, time: i.time, minutes: i.minutes || 30, place: i.place || "", note: i.note || "", label: `${dateLabel(i.date)} at ${timeLabel(i.time)}` };
}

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
    interview: interviewOf(r),
    offer: r.offer?.at ? { note: r.offer.note || "", replyBy: r.offer.replyBy || "", replyByLabel: r.offer.replyBy ? dateLabel(r.offer.replyBy) : "" } : null,
    waitingNote: r.waitingNote || "",
    withdrawnBy: r.withdrawnBy || "",
    withdrawnNote: r.withdrawnNote || "",
    staffNotes: (r.staffNotes || []).map((n) => ({ text: n.text || "", at: n.at || null, by: personName(n.by) })),
    next: NEXT_ACTIONS[status],
    studentId: r.approvedStudentId ? String(r.approvedStudentId) : "",
    createdAt: r.createdAt || null,
  };
}

/** What the family sees on their private page: no staff names, no staff notes. */
export function familyView(r: AppDoc, school: { name?: string; logo?: string; email?: string; phone?: string }, slug: string | null, live = true) {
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
    // Only what the school wrote for the family; Interviewed notes are for staff
    interview: status === "interview" ? (({ label, minutes, place, note }) => ({ label, minutes, place, note }))(interviewOf(r) || { label: "", minutes: 0, place: "", note: "" }) : null,
    offer: status === "admitted" && r.offer ? { note: r.offer.note || "", replyBy: r.offer.replyBy ? dateLabel(r.offer.replyBy) : "" } : null,
    waitingNote: status === "waiting" ? r.waitingNote || "" : "",
    withdrawnByFamily: status === "withdrawn" && r.withdrawnBy === "family",
    withdrawnNote: status === "withdrawn" && r.withdrawnBy === "school" ? r.withdrawnNote || "" : "",
    // Nothing changes while the school's Admissions is view only or off
    canWithdraw: live && ["applied", "interview", "interviewed", "waiting", "admitted"].includes(status),
    documents: FILE_KEYS.map((k) => ({ kind: k, label: FILE_LABELS[k], added: !!r.documents?.[k]?.publicId, uploadedAt: r.documents?.[k]?.uploadedAt || null })),
    // Documents can be changed until the application is decided
    canUpload: live && ["applied", "interview", "interviewed", "waiting"].includes(status),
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
    await ProspectiveStudent.updateOne({ _id: a._id }, { $set: { ...linkFields(token), linkSentAt: new Date() } });
    links.push({ childName: nameOf(a), reference: a.reference || "", url: `${appUrl()}${trackPath(token)}` });
  }
  await sendAdmissionEmail(email, linksEmail({ schoolName: school.name || "The school", parentName: apps[0].parentName || "", applications: links }), school.email || null, "admission-links");
  return links.length;
}

// ---- Moving through the steps ----------------------------------------------------------------

/** Someone else changed the application first. */
export class AdmissionConflict extends Error {}

type StepApp = { _id: unknown; school: unknown; status?: string; history?: { status?: string }[] };

/**
 * One step for an application, by a member of staff (by) or the family (by null: withdrawing).
 * Only from the step it's on now, so two people acting at once can't both win.
 */
export async function moveApplication(app: StepApp, input: StepInput, by: unknown) {
  const from = normalStatus(app.status);
  if (!canDo(from, input.action)) throw new AdmissionInputError(from === "enrolled" ? "This child is already enrolled" : "That step doesn't follow from where this application is");
  const now = new Date();
  const to = input.action === "reopen" ? reopenTo(app.history) : ACTION_STATUS[input.action];
  const set: Record<string, unknown> = { status: to, statusAt: now };
  const unset: Record<string, 1> = {};
  const push: Record<string, unknown> = { history: { status: to, at: now, ...(by ? { by } : {}), note: input.note } };
  switch (input.action) {
    case "interview": {
      const tz = (await getSettings(String(app.school))).timezone;
      const i = input.interview!;
      set.interview = { at: zonedToDate(i.date, i.time, tz), date: i.date, time: i.time, minutes: i.minutes, place: i.place, note: input.note };
      break;
    }
    case "interviewed":
      if (input.note) push.staffNotes = { text: input.note, at: now, by };
      break;
    case "waiting":
      set.waitingNote = input.note;
      break;
    case "admit":
      set.offer = { note: input.note, replyBy: input.replyBy || "", at: now };
      break;
    case "not-admitted":
      Object.assign(set, { rejectionReason: input.note, rejectedAt: now, ...(by ? { approvedBy: by } : {}) });
      break;
    case "withdrawn":
      Object.assign(set, { withdrawnBy: by ? "school" : "family", withdrawnNote: input.note });
      break;
    case "reopen":
      Object.assign(unset, { rejectionReason: 1, rejectedAt: 1, withdrawnBy: 1, withdrawnNote: 1 });
      break;
  }
  const r = await ProspectiveStudent.updateOne({ _id: app._id, status: app.status }, { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}), $push: push });
  if (!r.modifiedCount) throw new AdmissionConflict("Someone else changed this application. Refresh and try again.");
  return { from, to };
}

/** "Tuesday 6 January 2027 at 10:30 am" for an interview, plus its start and end. */
function interviewTimes(i: { at?: Date; date?: string; time?: string; minutes?: number }) {
  const start = i.at ? new Date(i.at) : new Date();
  return { start, end: new Date(start.getTime() + (i.minutes || 30) * 60000), label: `${dateLabel(i.date || "")} at ${timeLabel(i.time || "")}` };
}

/** Email the family about the step just taken (after the response is sent). */
export function tellFamily(o: { appId: string; action: StepAction; moved?: boolean; byFamily?: boolean }) {
  if (o.action === "reopen") return;
  runAfterResponse("Admission step email", async () => {
    const [app, url] = await Promise.all([ProspectiveStudent.findById(o.appId).lean<AppDoc>(), linkFor(o.appId)]);
    if (!app?.parentEmail) return;
    const school = await School.findById(app.school).select("name email").lean<{ name?: string; email?: string }>();
    const facts = { schoolName: school?.name || "The school", parentName: app.parentName || "", childName: nameOf(app), reference: app.reference || "", url };
    const replyTo = school?.email || null;
    switch (o.action) {
      case "interview": {
        const i = app.interview || {};
        const t = interviewTimes(i);
        const ics = meetingIcs([{ uid: `admission-interview-${o.appId}`, start: t.start, end: t.end, title: `Interview at ${facts.schoolName}: ${facts.childName}`, description: i.note || undefined, location: i.place || undefined, url }]);
        const email = interviewEmail({ ...facts, when: t.label, minutes: i.minutes || 30, place: i.place, note: i.note, changed: !!o.moved });
        const r = await sendEmailViaBrevo({ to: app.parentEmail, subject: email.subject, htmlContent: email.html, textContent: email.text, replyTo, tags: ["admissions", "admission-interview"], attachment: [{ name: "interview.ics", content: Buffer.from(ics, "utf8").toString("base64") }] });
        if (r && (r as { success?: boolean }).success === false) console.error("[Admission email]", "admission-interview", (r as { error?: string }).error);
        return;
      }
      case "interviewed":
        return sendAdmissionEmail(app.parentEmail, interviewedEmail(facts), replyTo, "admission-interviewed");
      case "waiting":
        return sendAdmissionEmail(app.parentEmail, waitingEmail({ ...facts, note: app.waitingNote }), replyTo, "admission-waiting");
      case "admit":
        return sendAdmissionEmail(app.parentEmail, offerEmail({ ...facts, note: app.offer?.note, replyBy: app.offer?.replyBy ? dateLabel(app.offer.replyBy) : "" }), replyTo, "admission-offer");
      case "not-admitted":
        return sendAdmissionEmail(app.parentEmail, notAdmittedEmail({ ...facts, note: app.rejectionReason }), replyTo, "admission-not-admitted");
      case "withdrawn":
        return sendAdmissionEmail(app.parentEmail, withdrawnEmail({ ...facts, note: o.byFamily ? "" : app.withdrawnNote, byFamily: !!o.byFamily }), replyTo, "admission-withdrawn");
    }
  });
}

/** The family withdrew from their page: the school's admissions staff are told. */
export function tellStaffWithdrawn(o: { appId: string; schoolId: string; childName: string }) {
  runAfterResponse("Admission withdrawn alert", async () => {
    const staff = (await staffOf(o.schoolId)).filter((s) => s.role === "school-leader" || s.role === "learning-specialist");
    await notifyEach(
      staff.map((s) => s.id),
      () => ({ kind: "admissions", key: `admissions:withdrawn:${o.appId}`, title: "Application withdrawn", body: `The family withdrew ${o.childName}'s application`, url: admissionsLink(o.appId), school: o.schoolId }),
      "Push application withdrawn"
    );
  });
}

/** Is the school's Admissions switched fully on (families can change things)? */
export const admissionsLive = async (schoolId: unknown) => (await schoolFeatureLevels(String(schoolId))).prospective === "on";
export const NOT_LIVE = "The school isn't updating applications online at the moment. Please contact the school.";

/** Today's date at the school (yyyy-mm-dd), for checking interview and reply-by dates. */
export async function schoolToday(schoolId: string) {
  return localParts((await getSettings(schoolId)).timezone).day;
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
