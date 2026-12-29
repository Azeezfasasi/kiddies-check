/**
 * Online admissions: the rules shared by the server, the dashboard and the public form. No imports,
 * so tests can load this file directly.
 *
 * Each school has one application form. It starts with the default questions; the school can turn
 * default questions off, change their wording, add its own questions and reorder them. A few
 * default questions can't be turned off, because the school needs them to reply to the family.
 */

// ---- Steps ------------------------------------------------------------------------------------

export const STATUSES = ["applied", "interview", "interviewed", "waiting", "admitted", "enrolled", "not-admitted", "withdrawn"] as const;
export type AdmissionStatus = (typeof STATUSES)[number];

export const STATUS_LABELS: Record<AdmissionStatus, string> = {
  applied: "Applied",
  interview: "Interview booked",
  interviewed: "Interviewed",
  waiting: "Waiting list",
  admitted: "Admitted",
  enrolled: "Enrolled",
  "not-admitted": "Not admitted",
  withdrawn: "Withdrawn",
};

/** The steps an application moves through, in order. Not admitted and withdrawn can end any of them. */
export const STEPS: AdmissionStatus[] = ["applied", "interview", "interviewed", "waiting", "admitted", "enrolled"];
export const ENDED: AdmissionStatus[] = ["enrolled", "not-admitted", "withdrawn"];

/** Records made before online admissions used pending / approved / rejected. */
const LEGACY: Record<string, AdmissionStatus> = { pending: "applied", approved: "enrolled", rejected: "not-admitted" };
export const LEGACY_STATUSES = Object.keys(LEGACY);

export const isStatus = (v: unknown): v is AdmissionStatus => typeof v === "string" && (STATUSES as readonly string[]).includes(v);
export function normalStatus(v: unknown): AdmissionStatus {
  if (isStatus(v)) return v;
  return LEGACY[String(v)] || "applied";
}

/**
 * The steps the family sees on their progress page. The waiting list is only shown when the
 * application is on it (most families never are).
 */
export function progressSteps(status: AdmissionStatus) {
  if (status === "not-admitted" || status === "withdrawn") return [];
  const shown = STEPS.filter((s) => s !== "waiting" || status === "waiting");
  const at = shown.indexOf(status);
  return shown.map((s, i) => ({ key: s, label: STATUS_LABELS[s], state: i < at ? "done" : i === at ? (s === "enrolled" ? "done" : "current") : "todo" }));
}

// ---- Questions --------------------------------------------------------------------------------

export const QUESTION_TYPES = ["short", "long", "choice", "checkboxes", "date", "yesno", "email", "phone", "file", "class"] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

/** Types a school can pick for its own questions. The others belong to default questions. */
export const CUSTOM_TYPES = ["short", "long", "choice", "checkboxes", "date", "yesno"] as const;
export type CustomType = (typeof CUSTOM_TYPES)[number];
export const TYPE_LABELS: Record<CustomType, string> = {
  short: "Short answer",
  long: "Paragraph",
  choice: "Pick one",
  checkboxes: "Tick any",
  date: "Date",
  yesno: "Yes or no",
};

export type Question = {
  id: string;
  /** Set on default questions: where the answer is saved on the application */
  builtIn?: BuiltInKey;
  label: string;
  help?: string;
  type: QuestionType;
  required: boolean;
  enabled: boolean;
  options?: string[];
  /** Who the question is about, for grouping on the form */
  section: "child" | "parent" | "other";
};

export const BUILT_IN = [
  { key: "childFirstName", label: "Child's first name", type: "short", section: "child", required: true, locked: true },
  { key: "childLastName", label: "Child's last name", type: "short", section: "child", required: true, locked: true },
  { key: "dateOfBirth", label: "Date of birth", type: "date", section: "child", required: true },
  { key: "gender", label: "Gender", type: "choice", section: "child", required: false, options: ["Male", "Female"] },
  { key: "classWanted", label: "Class applying for", type: "class", section: "child", required: true },
  { key: "currentSchool", label: "Current or last school", type: "short", section: "child", required: false },
  { key: "birthCertificate", label: "Birth certificate", type: "file", section: "child", required: false, help: "A photo or scan (PDF, JPG or PNG). You can add it after sending the form." },
  { key: "photo", label: "Passport photo of the child", type: "file", section: "child", required: false, help: "JPG or PNG. You can add it after sending the form." },
  { key: "parentName", label: "Parent or guardian's full name", type: "short", section: "parent", required: true, locked: true },
  { key: "relationship", label: "Relationship to the child", type: "choice", section: "parent", required: false, options: ["Mother", "Father", "Guardian", "Other"] },
  { key: "parentEmail", label: "Email address", type: "email", section: "parent", required: true, locked: true, help: "We'll send updates about the application here." },
  { key: "parentPhone", label: "Phone number", type: "phone", section: "parent", required: true },
  { key: "homeAddress", label: "Home address", type: "long", section: "parent", required: false },
] as const;
export type BuiltInKey = (typeof BUILT_IN)[number]["key"];
export const BUILT_IN_KEYS = BUILT_IN.map((b) => b.key) as BuiltInKey[];
const builtInOf = (key: unknown) => BUILT_IN.find((b) => b.key === key);
/** Default questions that can't be turned off or made optional. */
export const isLocked = (key: unknown) => !!(builtInOf(key) as { locked?: boolean } | undefined)?.locked;
export const FILE_KEYS = ["birthCertificate", "photo"] as const;
export type FileKey = (typeof FILE_KEYS)[number];
export const isFileKey = (v: unknown): v is FileKey => typeof v === "string" && (FILE_KEYS as readonly string[]).includes(v);

export const defaultQuestions = (): Question[] =>
  BUILT_IN.map((b) => ({
    id: b.key,
    builtIn: b.key,
    label: b.label,
    ...("help" in b ? { help: b.help } : {}),
    type: b.type,
    required: b.required,
    enabled: true,
    ...("options" in b ? { options: [...b.options] } : {}),
    section: b.section,
  }));

export const LIMITS = {
  questions: 40,
  label: 200,
  help: 300,
  options: 30,
  option: 100,
  intro: 2000,
  closedMessage: 500,
  short: 200,
  long: 2000,
  slug: 60,
} as const;

export class AdmissionInputError extends Error {}
const bad = (message: string): never => {
  throw new AdmissionInputError(message);
};

const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const cleanBlock = (v: unknown, max: number) =>
  typeof v === "string"
    ? v
        .replace(/\r\n?/g, "\n")
        .replace(/[ \t]+/g, " ")
        .replace(/\n{3,}/g, "\n\n")
        .trim()
        .slice(0, max)
    : "";

function readOptions(raw: unknown, label: string) {
  const list = Array.isArray(raw) ? raw : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const o of list) {
    const v = clean(o, LIMITS.option);
    if (!v || seen.has(v.toLowerCase())) continue;
    seen.add(v.toLowerCase());
    out.push(v);
  }
  if (out.length < 2) bad(`"${label}" needs at least two choices`);
  if (out.length > LIMITS.options) bad(`"${label}" can have up to ${LIMITS.options} choices`);
  return out;
}

const ID = /^[a-z0-9_-]{1,40}$/i;

/**
 * The form as the school set it up. Default questions keep their type and can't be removed (only
 * turned off), and the ones the school needs to reply can't be turned off or made optional.
 * `newId` names a question the school just added.
 */
export function readQuestions(raw: unknown, newId: () => string): Question[] {
  if (!Array.isArray(raw)) bad("Send the list of questions");
  const list = raw as Record<string, unknown>[];
  if (list.length > LIMITS.questions + BUILT_IN.length) bad(`A form can have up to ${LIMITS.questions} questions of your own`);
  const out: Question[] = [];
  const seen = new Set<string>();
  let custom = 0;
  for (const q of list) {
    if (!q || typeof q !== "object") continue;
    const b = builtInOf(q.builtIn);
    const label = clean(q.label, LIMITS.label) || (b?.label ?? "");
    if (!label) bad("Every question needs a title");
    const help = clean(q.help, LIMITS.help);
    if (b) {
      if (seen.has(b.key)) continue;
      seen.add(b.key);
      const locked = isLocked(b.key);
      const options = "options" in b ? readOptions(q.options ?? b.options, label) : undefined;
      out.push({
        id: b.key,
        builtIn: b.key,
        label,
        ...(help ? { help } : {}),
        type: b.type,
        required: locked ? true : q.required === true,
        enabled: locked ? true : q.enabled !== false,
        ...(options ? { options } : {}),
        section: b.section,
      });
      continue;
    }
    const type = q.type as CustomType;
    if (!(CUSTOM_TYPES as readonly string[]).includes(type)) bad(`Pick what kind of answer "${label}" needs`);
    custom += 1;
    let id = typeof q.id === "string" && ID.test(q.id) && !builtInOf(q.id) ? q.id : newId();
    while (seen.has(id)) id = newId();
    seen.add(id);
    out.push({
      id,
      label,
      ...(help ? { help } : {}),
      type,
      required: q.required === true,
      enabled: q.enabled !== false,
      ...(type === "choice" || type === "checkboxes" ? { options: readOptions(q.options, label) } : {}),
      section: q.section === "child" || q.section === "parent" ? q.section : "other",
    });
  }
  if (custom > LIMITS.questions) bad(`A form can have up to ${LIMITS.questions} questions of your own`);
  // A default question the school's list left out (an older form, or a new default) goes back at the end
  for (const d of defaultQuestions()) if (!seen.has(d.id)) out.push({ ...d, enabled: isLocked(d.id) });
  return out;
}

/** A saved form brought up to date: default questions added since are included, turned off. */
export function formQuestions(saved: unknown): Question[] {
  if (!Array.isArray(saved) || saved.length === 0) return defaultQuestions();
  let n = 0;
  try {
    return readQuestions(saved, () => `q${Date.now().toString(36)}${n++}`);
  } catch {
    return defaultQuestions();
  }
}

/** A web address name for the school's form: "Holy Kids School" → "holy-kids-school". */
export function slugify(name: unknown) {
  const s = String(name ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, LIMITS.slug)
    .replace(/-+$/g, "");
  return s || "school";
}
export const isSlug = (v: unknown): v is string => typeof v === "string" && /^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/.test(v) && !v.includes("--");
/** Words that would read as part of the site rather than a school. */
export const RESERVED_SLUGS = ["track", "admin", "api", "new", "apply", "kiddiescheck", "status", "help"];

// ---- Answers ----------------------------------------------------------------------------------

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_RE = /^\+?[0-9 ()-]{7,20}$/;
const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

function validYmd(v: string) {
  if (!YMD_RE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

export type ClassOption = { id: string; name: string };

export type ApplicationFields = {
  firstName: string;
  lastName: string;
  dateOfBirth?: Date;
  gender?: "male" | "female";
  classId?: string;
  className?: string;
  currentSchool?: string;
  parentName: string;
  relationship?: string;
  parentEmail: string;
  parentPhone?: string;
  homeAddress?: string;
};
export type CustomAnswer = { questionId: string; label: string; type: CustomType; value: string | string[] | boolean };

/**
 * A family's answers checked against the school's form. Returns the default answers as fields on
 * the application and the school's own questions with the wording the family saw.
 */
export function readApplication(questions: Question[], raw: unknown, classes: ClassOption[], today = new Date()) {
  const answers = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const fields: Partial<ApplicationFields> = {};
  const custom: CustomAnswer[] = [];
  for (const q of questions) {
    if (!q.enabled || q.type === "file") continue;
    const v = answers[q.id];
    const missing = () => q.required && bad(`Please answer "${q.label}"`);
    let value: string | string[] | boolean | undefined;
    switch (q.type) {
      case "short":
      case "long": {
        const s = q.type === "short" ? clean(v, LIMITS.short) : cleanBlock(v, LIMITS.long);
        if (!s) missing();
        value = s || undefined;
        break;
      }
      case "email": {
        const s = clean(v, 200).toLowerCase();
        if (!s) missing();
        else if (!EMAIL_RE.test(s)) bad(`"${q.label}" doesn't look like an email address`);
        value = s || undefined;
        break;
      }
      case "phone": {
        const s = clean(v, 30);
        if (!s) missing();
        else if (!PHONE_RE.test(s)) bad(`"${q.label}" doesn't look like a phone number`);
        value = s || undefined;
        break;
      }
      case "date": {
        const s = clean(v, 10);
        if (!s) missing();
        else if (!validYmd(s)) bad(`"${q.label}" isn't a real date`);
        value = s || undefined;
        break;
      }
      case "choice": {
        const s = clean(v, LIMITS.option);
        if (!s) missing();
        else if (!q.options?.includes(s)) bad(`Pick one of the choices for "${q.label}"`);
        value = s || undefined;
        break;
      }
      case "checkboxes": {
        const list = (Array.isArray(v) ? v : []).map((x) => clean(x, LIMITS.option)).filter((x) => q.options?.includes(x));
        if (!list.length) missing();
        value = list.length ? [...new Set(list)] : undefined;
        break;
      }
      case "yesno": {
        if (v !== true && v !== false && v !== "yes" && v !== "no") missing();
        value = v === true || v === "yes" ? true : v === false || v === "no" ? false : undefined;
        break;
      }
      case "class": {
        const s = clean(v, 40);
        if (!s) missing();
        else if (!classes.some((c) => c.id === s)) bad(`Pick one of the classes for "${q.label}"`);
        value = s || undefined;
        break;
      }
    }
    if (value === undefined) continue;
    if (q.builtIn) {
      const s = value as string;
      switch (q.builtIn) {
        case "childFirstName":
          fields.firstName = s;
          break;
        case "childLastName":
          fields.lastName = s;
          break;
        case "dateOfBirth": {
          const d = new Date(`${s}T00:00:00Z`);
          const years = (today.getTime() - d.getTime()) / (365.25 * 864e5);
          if (years < 0) bad("The date of birth can't be in the future");
          if (years > 25) bad("Please check the date of birth");
          fields.dateOfBirth = d;
          break;
        }
        case "gender":
          // The record keeps male / female; a school that renamed the choices keeps the family's words in the answers
          if (/^(male|boy)$/i.test(s)) fields.gender = "male";
          else if (/^(female|girl)$/i.test(s)) fields.gender = "female";
          else custom.push({ questionId: q.id, label: q.label, type: "short", value: s });
          break;
        case "classWanted": {
          const c = classes.find((x) => x.id === s);
          fields.classId = c?.id;
          fields.className = c?.name;
          break;
        }
        case "currentSchool":
          fields.currentSchool = s;
          break;
        case "parentName":
          fields.parentName = s;
          break;
        case "relationship":
          fields.relationship = s;
          break;
        case "parentEmail":
          fields.parentEmail = s;
          break;
        case "parentPhone":
          fields.parentPhone = s;
          break;
        case "homeAddress":
          fields.homeAddress = s;
          break;
      }
    } else {
      custom.push({ questionId: q.id, label: q.label, type: q.type as CustomType, value });
    }
  }
  if (!fields.firstName || !fields.lastName || !fields.parentName || !fields.parentEmail) bad("Please fill in the child's name and your name and email");
  return { fields: fields as ApplicationFields, answers: custom };
}

/** An answer as text, for the dashboard and emails. */
export function answerText(a: { type?: string; value?: unknown }) {
  if (a.value === true) return "Yes";
  if (a.value === false) return "No";
  if (Array.isArray(a.value)) return a.value.join(", ");
  if (a.type === "date" && typeof a.value === "string" && validYmd(a.value)) {
    return new Date(`${a.value}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  }
  return String(a.value ?? "");
}

// ---- Files ------------------------------------------------------------------------------------

export const FILE_MAX_BYTES = 4 * 1024 * 1024;
export const FILE_TYPES: Record<FileKey, string[]> = {
  birthCertificate: ["application/pdf", "image/jpeg", "image/png", "image/webp"],
  photo: ["image/jpeg", "image/png", "image/webp"],
};
export const FILE_LABELS: Record<FileKey, string> = { birthCertificate: "Birth certificate", photo: "Photo" };
/** Uploads allowed on one application, replacements included. */
export const MAX_UPLOADS = 12;

/** What the first bytes of a file say it is (the browser's file type can be anything). */
export function sniffType(bytes: Uint8Array): string | null {
  const b = bytes;
  if (b.length >= 4 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return "application/pdf";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  return null;
}

/** Why a file can't be added, or null when it can. */
export function fileProblem(kind: FileKey, bytes: Uint8Array) {
  if (!bytes.length) return "That file is empty";
  if (bytes.length > FILE_MAX_BYTES) return "Files can be up to 4 MB. Try a smaller photo or scan.";
  const type = sniffType(bytes);
  if (!type || !FILE_TYPES[kind].includes(type)) return kind === "photo" ? "The photo must be a JPG, PNG or WebP picture" : "The birth certificate must be a PDF, JPG, PNG or WebP file";
  return null;
}

// ---- Spam -------------------------------------------------------------------------------------

/** Sent sooner than this after the form opened: a bot, not a family. */
export const MIN_FILL_MS = 4000;
/** Applications one device can send in a day, to all schools. */
export const PER_DEVICE_PER_DAY = 8;
/** Applications with one email address to one school in a day (families with several children). */
export const PER_EMAIL_PER_DAY = 6;
/** How often a family can ask for their links again. */
export const RESEND_EVERY_MS = 10 * 60 * 1000;

/** A reference the family can quote: "KC-7K3QX2". No 0/O or 1/I. */
export function makeReference(random: (n: number) => number) {
  const A = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  let s = "";
  for (let i = 0; i < 6; i++) s += A[random(A.length)];
  return `KC-${s}`;
}

export const TRACK_NOT_FOUND = "This link doesn't work any more. Use the newest email from the school, or ask for a new link on the school's application page.";
export const trackPath = (token: string) => `/apply/track/${token}`;
export const applyPath = (slug: string) => `/apply/${slug}`;
export const admissionsLink = (id?: unknown) => (id ? `/dashboard/admissions?application=${String(id)}` : "/dashboard/admissions");

// ---- Moving an application through the steps ---------------------------------------------------

export const ACTIONS = ["interview", "interviewed", "waiting", "admit", "not-admitted", "withdrawn", "reopen"] as const;
export type StepAction = (typeof ACTIONS)[number];
export const isAction = (v: unknown): v is StepAction => typeof v === "string" && (ACTIONS as readonly string[]).includes(v);

export const ACTION_LABELS: Record<StepAction, string> = {
  interview: "Book an interview",
  interviewed: "Interviewed",
  waiting: "Waiting list",
  admit: "Offer a place",
  "not-admitted": "Not admitted",
  withdrawn: "Withdrawn",
  reopen: "Undo",
};

/** The step each action moves to (Undo goes back to the step before the decision). */
export const ACTION_STATUS: Record<Exclude<StepAction, "reopen">, AdmissionStatus> = {
  interview: "interview",
  interviewed: "interviewed",
  waiting: "waiting",
  admit: "admitted",
  "not-admitted": "not-admitted",
  withdrawn: "withdrawn",
};

/**
 * What can come next from each step. A school that doesn't interview can offer a place straight
 * away; booking again while an interview is booked moves it. Enrolling is separate (it makes the pupil).
 */
export const NEXT_ACTIONS: Record<AdmissionStatus, StepAction[]> = {
  applied: ["interview", "waiting", "admit", "not-admitted", "withdrawn"],
  interview: ["interview", "interviewed", "waiting", "admit", "not-admitted", "withdrawn"],
  interviewed: ["waiting", "admit", "not-admitted", "withdrawn"],
  waiting: ["interview", "admit", "not-admitted", "withdrawn"],
  admitted: ["not-admitted", "withdrawn"],
  enrolled: [],
  "not-admitted": ["reopen"],
  withdrawn: ["reopen"],
};
export const canDo = (status: AdmissionStatus, action: StepAction) => NEXT_ACTIONS[status].includes(action);

/** Undo a decision: back to the last step before it, from the history (Applied if there's none). */
export function reopenTo(history: { status?: string }[] | undefined): AdmissionStatus {
  const list = (history || []).map((h) => normalStatus(h.status));
  for (let i = list.length - 1; i >= 0; i--) if (!ENDED.includes(list[i])) return list[i];
  return "applied";
}

export const STEP_LIMITS = { note: 1000, place: 200, staffNote: 2000 } as const;
export const INTERVIEW_MINUTES = [15, 20, 30, 45, 60, 90, 120] as const;
const HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export type StepInput = {
  action: StepAction;
  /** Email the family about it */
  tell: boolean;
  /** Shown to the family (Interviewed: a private note for staff) */
  note: string;
  interview?: { date: string; time: string; minutes: number; place: string };
  replyBy?: string;
};

/** A step from the dashboard, checked. `today` is the school's date (yyyy-mm-dd). */
export function readStep(raw: unknown, today: string): StepInput {
  const b = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  if (!isAction(b.action)) bad("Choose what to do with this application");
  const action = b.action as StepAction;
  // "reason" is what the first version of Not admitted called its message
  const out: StepInput = { action, tell: b.tell !== false, note: cleanBlock(b.note ?? b.reason, STEP_LIMITS.note) };
  if (action === "interview") {
    const date = clean(b.date, 10);
    const time = clean(b.time, 5);
    if (!validYmd(date)) bad("Choose the interview date");
    if (!HHMM_RE.test(time)) bad("Choose the interview time");
    if (date < today) bad("The interview date has passed");
    const limit = new Date(`${today}T00:00:00Z`);
    limit.setUTCFullYear(limit.getUTCFullYear() + 1);
    if (date > limit.toISOString().slice(0, 10)) bad("Choose a date within the next year");
    const minutes = Number(b.minutes) || 30;
    if (!(INTERVIEW_MINUTES as readonly number[]).includes(minutes)) bad("Choose how long the interview takes");
    out.interview = { date, time, minutes, place: clean(b.place, STEP_LIMITS.place) };
  }
  if (action === "admit" && b.replyBy) {
    const replyBy = clean(b.replyBy, 10);
    if (!validYmd(replyBy)) bad("The reply-by date isn't a real date");
    if (replyBy < today) bad("The reply-by date has passed");
    out.replyBy = replyBy;
  }
  return out;
}

/** "Tuesday 6 January 2027" from yyyy-mm-dd, without time zone surprises. */
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export function dateLabel(ymd: string) {
  if (!validYmd(ymd)) return "";
  const d = new Date(`${ymd}T12:00:00Z`);
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
/** "10:30 am" from 10:30 */
export function timeLabel(hhmm: string) {
  const m = HHMM_RE.exec(hhmm);
  if (!m) return "";
  const h = Number(m[1]);
  return `${h % 12 || 12}:${m[2]} ${h < 12 ? "am" : "pm"}`;
}
