/**
 * The school setup checklist: every item, why it matters, which feature it belongs to, who may
 * fix it, how its status is worked out and where to fix it. Kept free of imports (types only)
 * so the tests run it directly; the server gathers the counts (lib/setupChecklist.ts) and this
 * file turns them into statuses. Nothing here can be ticked by hand: statuses come from live
 * counts, except "Mark as reviewed" for the two settings items, which is stored with who and when.
 */
import type { SchoolFeatureKey, FeatureLevel } from "@/utils/schoolFeatures";

export type SetupGroup = "essential" | "recommended" | "this-term";
export type SetupStatus = "done" | "in-progress" | "not-started" | "not-applicable" | "unknown";

export const SETUP_GROUPS: { key: SetupGroup; title: string }[] = [
  { key: "essential", title: "Essential" },
  { key: "recommended", title: "Recommended" },
  { key: "this-term", title: "Getting started this term" },
];

export const STATUS_LABEL: Record<SetupStatus, string> = {
  done: "Done",
  "in-progress": "In progress",
  "not-started": "Not started",
  "not-applicable": "Not applicable",
  unknown: "Couldn't check",
};

/** Who saved or reviewed a settings page, and when. */
export type SettingsMark = { at: string; by: string; how: "saved" | "reviewed" };

/**
 * Live counts for one school. A missing (undefined) value means that count couldn't be read:
 * every item that needs it shows "Couldn't check", never Done.
 */
export type SetupFacts = {
  classes?: number;
  classesWithTeacher?: number;
  classesWithSubjects?: number;
  classesWithFees?: number;
  students?: number;
  studentsInClass?: number;
  studentsWithParent?: number;
  subjectsTaught?: number;
  subjectsWithTeacher?: number;
  teachers?: number;
  teachersAccepted?: number;
  parents?: number;
  parentsAccepted?: number;
  reportCardSettings?: SettingsMark | null;
  staffSignInSettings?: SettingsMark | null;
  attendanceThisTerm?: boolean;
  assessmentThisTerm?: boolean;
  /** null: no current term set in the academic calendar */
  term?: { session: string; term: string; label: string } | null;
};
export type FactKey = keyof SetupFacts;

type Evaluated = { done: number; total: number; progress: string; todo: string } | { notApplicable: string };

export type SetupItemDef = {
  key: string;
  title: string;
  why: string;
  group: SetupGroup;
  /** School feature it belongs to: Off makes it Not applicable, View only hides the fix button */
  feature?: SchoolFeatureKey;
  /** Roles that may use the fix button (admins always may) */
  fixRoles: string[];
  /** Counts it reads; any missing one means "Couldn't check" */
  needs: FactKey[];
  evaluate: (f: SetupFacts) => Evaluated;
  fix: { href: string; label: string };
  /** The list of what's missing can be opened under the item */
  hasList?: boolean;
  /** Settings items: can be marked as reviewed when nothing has been saved */
  reviewable?: boolean;
};

const LEADERS = ["admin", "school-leader", "learning-specialist"];
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const hasHave = (n: number) => (n === 1 ? "has" : "have");

/**
 * "9 of 22 classes have a class teacher. 13 left." Nothing to count reads as not started,
 * never as all done.
 */
function ofTotal(done: number, total: number, t: { noun: string; nouns?: string; have: string; haveOne?: string; todo: (left: number) => string; none: string; noneTodo: string }) {
  if (total === 0) return { done: 0, total: 0, progress: t.none, todo: t.noneTodo };
  const nouns = t.nouns || `${t.noun}s`;
  const verb = (n: number) => (n === 1 ? t.haveOne || t.have : t.have);
  const left = total - done;
  if (left === 0) return { done, total, progress: total === 1 ? `The 1 ${t.noun} ${verb(1)}.` : `All ${total} ${nouns} ${verb(total)}.`, todo: "" };
  return { done, total, progress: `${done} of ${total} ${total === 1 ? t.noun : nouns} ${verb(done)}. ${left} left.`, todo: t.todo(left) };
}

function settingsItem(mark: SettingsMark | null | undefined, page: string) {
  if (!mark) return { done: 0, total: 1, progress: `${page} haven't been saved or reviewed yet.`, todo: `Review the ${page.toLowerCase()}` };
  const day = new Date(mark.at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  return { done: 1, total: 1, progress: `${mark.how === "saved" ? "Saved" : "Marked as reviewed"}${mark.by ? ` by ${mark.by}` : ""} on ${day}.`, todo: "" };
}

const NO_TERM = "Set the current term in the academic calendar first.";

export const SETUP_ITEMS: SetupItemDef[] = [
  {
    key: "classes",
    title: "Classes created",
    why: "Students, subjects, teachers and report cards are all organised by class.",
    group: "essential",
    fixRoles: LEADERS,
    needs: ["classes"],
    evaluate: ({ classes = 0 }) =>
      classes > 0 ? { done: 1, total: 1, progress: `${plural(classes, "class", "classes")} set up.`, todo: "" } : { done: 0, total: 1, progress: "No classes yet.", todo: "Add your classes" },
    fix: { href: "/dashboard/all-classes", label: "Go to classes" },
  },
  {
    key: "students",
    title: "Students added",
    why: "Attendance, scores, report cards and bills all need students on the list.",
    group: "essential",
    fixRoles: LEADERS,
    needs: ["students"],
    evaluate: ({ students = 0 }) =>
      students > 0 ? { done: 1, total: 1, progress: `${plural(students, "active student")} on the list.`, todo: "" } : { done: 0, total: 1, progress: "No students yet.", todo: "Add your students" },
    fix: { href: "/dashboard/all-students", label: "Go to students" },
  },
  {
    key: "students-in-class",
    title: "Every active student is in a class",
    why: "A student without a class doesn't appear in registers, score sheets or report cards.",
    group: "essential",
    fixRoles: LEADERS,
    needs: ["students", "studentsInClass"],
    evaluate: ({ students = 0, studentsInClass = 0 }) =>
      ofTotal(studentsInClass, students, { noun: "student", have: "are in a class", haveOne: "is in a class", todo: (n) => `${plural(n, "student")} still ${n === 1 ? "needs" : "need"} a class`, none: "No students yet.", noneTodo: "Add students first" }),
    fix: { href: "/dashboard/all-students?filter=no-class", label: "Put students in classes" },
    hasList: true,
  },
  {
    key: "class-teachers",
    title: "Every class has a class teacher",
    why: "The class teacher marks attendance and writes report card comments for the class.",
    group: "essential",
    feature: "class-assignment",
    fixRoles: LEADERS,
    needs: ["classes", "classesWithTeacher"],
    evaluate: ({ classes = 0, classesWithTeacher = 0 }) =>
      ofTotal(classesWithTeacher, classes, { noun: "class", nouns: "classes", have: "have a class teacher", haveOne: "has a class teacher", todo: (n) => `${plural(n, "class", "classes")} still ${n === 1 ? "needs" : "need"} a teacher`, none: "No classes yet.", noneTodo: "Add classes first" }),
    fix: { href: "/dashboard/assign-class?filter=no-teacher", label: "Assign class teachers" },
    hasList: true,
  },
  {
    key: "class-subjects",
    title: "Every class has subjects",
    why: "Scores, CBT exams and report cards are recorded per subject.",
    group: "essential",
    fixRoles: LEADERS,
    needs: ["classes", "classesWithSubjects"],
    evaluate: ({ classes = 0, classesWithSubjects = 0 }) =>
      ofTotal(classesWithSubjects, classes, { noun: "class", nouns: "classes", have: "have subjects", haveOne: "has subjects", todo: (n) => `${plural(n, "class", "classes")} still ${n === 1 ? "needs" : "need"} subjects`, none: "No classes yet.", noneTodo: "Add classes first" }),
    fix: { href: "/dashboard/all-classes?filter=no-subjects", label: "Add subjects to classes" },
    hasList: true,
  },
  {
    key: "subject-teachers",
    title: "Every subject taught has a teacher",
    why: "Teachers can only see the learning data of subjects they are set as teacher of.",
    group: "essential",
    feature: "class-assignment",
    fixRoles: LEADERS,
    needs: ["subjectsTaught", "subjectsWithTeacher"],
    evaluate: ({ subjectsTaught = 0, subjectsWithTeacher = 0 }) =>
      ofTotal(subjectsWithTeacher, subjectsTaught, { noun: "subject", have: "have a teacher", haveOne: "has a teacher", todo: (n) => `${plural(n, "subject")} still ${n === 1 ? "needs" : "need"} a teacher`, none: "No subjects are taught in a class yet.", noneTodo: "Add subjects to classes first" }),
    fix: { href: "/dashboard/all-subjects?filter=no-teacher", label: "Set subject teachers" },
    hasList: true,
  },
  {
    key: "teacher-invites",
    title: "Teachers have accepted their invitations",
    why: "Teachers can't sign in or record anything until they accept.",
    group: "essential",
    feature: "invite-members",
    fixRoles: LEADERS,
    needs: ["teachers", "teachersAccepted"],
    evaluate: ({ teachers = 0, teachersAccepted = 0 }) =>
      ofTotal(teachersAccepted, teachers, { noun: "teacher", have: "have accepted", haveOne: "has accepted", todo: (n) => `${plural(n, "teacher")} ${hasHave(n)}n't accepted yet`, none: "No teachers invited yet.", noneTodo: "Invite your teachers" }),
    fix: { href: "/dashboard/school-members?status=invited&role=teacher", label: "See pending invitations" },
    hasList: true,
  },
  {
    key: "student-parents",
    title: "Every student is linked to a parent",
    why: "Parents see attendance, scores, report cards and bills only for children linked to them.",
    group: "recommended",
    feature: "parent-list",
    fixRoles: LEADERS,
    needs: ["students", "studentsWithParent"],
    evaluate: ({ students = 0, studentsWithParent = 0 }) =>
      ofTotal(studentsWithParent, students, { noun: "student", have: "are linked to a parent", haveOne: "is linked to a parent", todo: (n) => `${plural(n, "student")} still ${n === 1 ? "needs" : "need"} a parent`, none: "No students yet.", noneTodo: "Add students first" }),
    fix: { href: "/dashboard/all-students?filter=no-parent", label: "Link parents" },
    hasList: true,
  },
  {
    key: "parent-invites",
    title: "Parents have accepted their invitations",
    why: "Parents only get updates once they've accepted and signed in.",
    group: "recommended",
    feature: "invite-members",
    fixRoles: LEADERS,
    needs: ["parents", "parentsAccepted"],
    evaluate: ({ parents = 0, parentsAccepted = 0 }) =>
      ofTotal(parentsAccepted, parents, { noun: "parent", have: "have accepted", haveOne: "has accepted", todo: (n) => `${plural(n, "parent")} ${hasHave(n)}n't accepted yet`, none: "No parents invited yet.", noneTodo: "Invite parents" }),
    fix: { href: "/dashboard/school-parents?status=invited", label: "See pending invitations" },
    hasList: true,
  },
  {
    key: "fees",
    title: "Fees set for every class this term",
    why: "Bills can only be made for classes with fees set for the term.",
    group: "recommended",
    feature: "billing",
    fixRoles: LEADERS,
    needs: ["term", "classes", "classesWithFees"],
    evaluate: ({ term, classes = 0, classesWithFees = 0 }) =>
      !term
        ? { notApplicable: NO_TERM }
        : ofTotal(classesWithFees, classes, { noun: "class", nouns: "classes", have: `have fees for ${term.label}`, haveOne: `has fees for ${term.label}`, todo: (n) => `${plural(n, "class", "classes")} still ${n === 1 ? "needs" : "need"} fees for ${term.label}`, none: "No classes yet.", noneTodo: "Add classes first" }),
    fix: { href: "/dashboard/billing/fee-setup", label: "Set fees" },
    hasList: true,
  },
  {
    key: "report-card-settings",
    title: "Report card settings reviewed",
    why: "Grades, comments and sign-off on every report card come from these settings.",
    group: "recommended",
    feature: "report-cards",
    fixRoles: LEADERS,
    needs: ["reportCardSettings"],
    evaluate: ({ reportCardSettings }) => settingsItem(reportCardSettings, "Report card settings"),
    fix: { href: "/dashboard/report-cards/settings", label: "Open report card settings" },
    reviewable: true,
  },
  {
    key: "staff-sign-in",
    title: "Staff sign-in rules reviewed",
    why: "Start time, grace period and school days decide who is marked late.",
    group: "recommended",
    feature: "staff-attendance",
    fixRoles: ["admin", "school-leader"],
    needs: ["staffSignInSettings"],
    evaluate: ({ staffSignInSettings }) => settingsItem(staffSignInSettings, "Staff sign-in rules"),
    fix: { href: "/dashboard/staff-attendance?settings=1", label: "Open sign-in rules" },
    reviewable: true,
  },
  {
    key: "first-attendance",
    title: "First attendance marked",
    why: "Parents and leaders see attendance from the first register of the term.",
    group: "this-term",
    feature: "student-attendance",
    fixRoles: LEADERS,
    needs: ["term", "attendanceThisTerm"],
    evaluate: ({ term, attendanceThisTerm }) =>
      !term ? { notApplicable: NO_TERM } : attendanceThisTerm ? { done: 1, total: 1, progress: `Attendance has been marked for ${term.label}.`, todo: "" } : { done: 0, total: 1, progress: `No attendance marked yet for ${term.label}.`, todo: "Mark the first register" },
    fix: { href: "/dashboard/mark-attendance", label: "Mark attendance" },
  },
  {
    key: "first-assessment",
    title: "First assessment recorded",
    why: "Class performance and teaching suggestions start from the first scores of the term.",
    group: "this-term",
    feature: "learning-data",
    fixRoles: LEADERS,
    needs: ["term", "assessmentThisTerm"],
    evaluate: ({ term, assessmentThisTerm }) =>
      !term ? { notApplicable: NO_TERM } : assessmentThisTerm ? { done: 1, total: 1, progress: `Scores have been recorded for ${term.label}.`, todo: "" } : { done: 0, total: 1, progress: `No scores recorded yet for ${term.label}.`, todo: "Record the first scores" },
    fix: { href: "/dashboard/student-assessments", label: "Record assessments" },
  },
];

export const setupItem = (key: string) => SETUP_ITEMS.find((i) => i.key === key);

export type SetupItemResult = {
  key: string;
  title: string;
  why: string;
  group: SetupGroup;
  status: SetupStatus;
  done: number;
  total: number;
  /** "9 of 22 classes have a class teacher. 13 left." */
  progress: string;
  /** "13 classes still need a teacher" (empty when done) */
  todo: string;
  feature: SchoolFeatureKey | null;
  featureLevel: FeatureLevel | null;
  /** The fix button is shown: the user's role may fix it and the feature isn't View only */
  canFix: boolean;
  fix: { href: string; label: string };
  hasList: boolean;
  /** "Mark as reviewed" is offered (settings items with nothing saved, and the user may fix) */
  canReview: boolean;
  settings: SettingsMark | null;
};

export type SetupProgress = { done: number; applicable: number };
export type SetupSummary = {
  essential: SetupProgress;
  overall: SetupProgress;
  /** Items that couldn't be checked (left out of both progress figures) */
  unchecked: number;
  /** Every applicable Essential item is Done (and none of them couldn't be checked) */
  setupComplete: boolean;
  /** Up to 3 unfinished items, Essential first */
  next: string[];
};

const statusOf = (done: number, total: number): SetupStatus => (total > 0 && done >= total ? "done" : done > 0 ? "in-progress" : "not-started");

/** Every item's status for one school, from its live counts and feature levels. */
export function evaluateChecklist(facts: SetupFacts, levels: Partial<Record<SchoolFeatureKey, FeatureLevel>>, role: string, opts: { canEdit?: boolean } = {}): SetupItemResult[] {
  const editor = opts.canEdit !== false;
  return SETUP_ITEMS.map((item) => {
    const level = item.feature ? levels[item.feature] ?? "on" : null;
    const mayFix = editor && (role === "admin" || item.fixRoles.includes(role)) && level !== "read-only";
    const base = {
      key: item.key,
      title: item.title,
      why: item.why,
      group: item.group,
      feature: item.feature ?? null,
      featureLevel: level,
      fix: item.fix,
      hasList: !!item.hasList,
    };
    const settings = item.reviewable ? ((facts[item.needs[0]] as SettingsMark | null | undefined) ?? null) : null;
    if (level === "off") {
      return { ...base, status: "not-applicable" as const, done: 0, total: 0, progress: "This feature is turned off for the school.", todo: "", canFix: false, canReview: false, settings };
    }
    if (item.needs.some((k) => facts[k] === undefined)) {
      return { ...base, status: "unknown" as const, done: 0, total: 0, progress: "We couldn't check this just now. Try Refresh in a moment.", todo: "", canFix: false, canReview: false, settings: null };
    }
    let r: Evaluated;
    try {
      r = item.evaluate(facts);
    } catch {
      return { ...base, status: "unknown" as const, done: 0, total: 0, progress: "We couldn't check this just now. Try Refresh in a moment.", todo: "", canFix: false, canReview: false, settings: null };
    }
    if ("notApplicable" in r) return { ...base, status: "not-applicable" as const, done: 0, total: 0, progress: r.notApplicable, todo: "", canFix: false, canReview: false, settings };
    const status = statusOf(r.done, r.total);
    return { ...base, status, done: r.done, total: r.total, progress: r.progress, todo: r.todo, canFix: mayFix && status !== "done", canReview: !!item.reviewable && mayFix && !settings, settings };
  });
}

export function summarizeChecklist(items: SetupItemResult[]): SetupSummary {
  const counted = items.filter((i) => i.status !== "not-applicable" && i.status !== "unknown");
  const essential = counted.filter((i) => i.group === "essential");
  const order: Record<SetupGroup, number> = { essential: 0, recommended: 1, "this-term": 2 };
  return {
    essential: { done: essential.filter((i) => i.status === "done").length, applicable: essential.length },
    overall: { done: counted.filter((i) => i.status === "done").length, applicable: counted.length },
    unchecked: items.filter((i) => i.status === "unknown").length,
    setupComplete: essential.every((i) => i.status === "done") && !items.some((i) => i.group === "essential" && i.status === "unknown"),
    next: counted
      .filter((i) => i.status !== "done")
      .sort((a, b) => order[a.group] - order[b.group] || SETUP_ITEMS.findIndex((x) => x.key === a.key) - SETUP_ITEMS.findIndex((x) => x.key === b.key))
      .slice(0, 3)
      .map((i) => i.key),
  };
}

/** The biggest gap: the first unfinished Essential item, else the first unfinished item. */
export const biggestGap = (items: SetupItemResult[]) => {
  const s = summarizeChecklist(items);
  return s.next[0] ? items.find((i) => i.key === s.next[0]) || null : null;
};

