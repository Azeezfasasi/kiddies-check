/**
 * Features KiddiesCheck can switch on, to view-only, or off for each school
 * (for example when a school hasn't paid). Shared by the server and the dashboard.
 *
 *   on         – normal
 *   read-only  – existing records can be viewed, nothing can be added or changed
 *   off        – the feature is locked
 *
 * Parents can always view past report cards and bills, even when those are off.
 * Platform admins and KiddiesCheck staff roles are never locked out.
 */

export const FEATURE_LEVELS = ["on", "read-only", "off"] as const;
export type FeatureLevel = (typeof FEATURE_LEVELS)[number];

export const SCHOOL_FEATURES = [
  { key: "cbt", plural: true, label: "CBT exams", short: "CBT", description: "Creating, taking and marking computer-based exams" },
  { key: "cbt-theory", plural: true, label: "Theory questions in CBT", short: "CBT theory", description: "Theory questions in CBT exams, typed by students and marked by teachers" },
  { key: "report-cards", plural: true, label: "Report cards", short: "Report cards", description: "Writing, publishing and printing report cards" },
  { key: "messages", plural: true, label: "Messages", short: "Messages", description: "Sending and reading school messages" },
  { key: "student-attendance", label: "Pupil attendance", short: "Pupil attend.", description: "Marking pupils present, late or absent" },
  { key: "learning-data", label: "Student learning data", short: "Learning data", description: "Assessments, scores and learning impact" },
  { key: "staff-attendance", label: "Staff attendance", short: "Staff attend.", description: "Staff signing in and out, and the staff register" },
  { key: "class-assignment", label: "Class assignment", short: "Class assign.", description: "Assigning teachers to classes and subjects" },
  { key: "invite-members", label: "Invite members", short: "Invites", description: "Inviting teachers, staff and parents to join" },
  { key: "parent-list", label: "Parent list", short: "Parents", description: "The list of the school's parents" },
  { key: "prospective", plural: true, label: "Admissions", short: "Admissions", description: "The online application form and applications from new families" },
  { key: "promotion", label: "Grade promotion", short: "Promo­tion", description: "Moving students up to their next class" },
  { key: "billing", label: "Billing", short: "Billing", description: "Fees, bills, payments and reminders" },
  { key: "stars", plural: true, label: "Stars of the week", short: "Stars", description: "Teacher and student of the week on the dashboard, and the Monday announcements" },
  { key: "whatsapp-alerts", plural: true, label: "WhatsApp alerts", short: "WhatsApp", description: "Absence, fee and results alerts to parents on WhatsApp, and their settings" },
  { key: "data-export", label: "Data export", short: "Export", description: "Downloading the school's students, results, attendance and payments as Excel" },
  { key: "push-notifications", plural: true, label: "Push notifications", short: "Push", description: "Alerts under the bell and on phones. View only: under the bell, no phone notifications" },
  { key: "payroll", label: "Payroll", short: "Payroll", description: "Staff pay details, pay grades, monthly payroll and payslips" },
  { key: "health-records", plural: true, label: "Health records", short: "Health", description: "Pupils' allergies, medical conditions, medicines and emergency contacts" },
  { key: "meetings", plural: true, label: "Parent–teacher meetings", short: "Meetings", description: "Meeting days that parents book a time slot for, and each teacher's list" },
] as const;

export type SchoolFeatureKey = (typeof SCHOOL_FEATURES)[number]["key"];
export const SCHOOL_FEATURE_KEYS = SCHOOL_FEATURES.map((f) => f.key) as SchoolFeatureKey[];
export const isSchoolFeature = (v: unknown): v is SchoolFeatureKey => typeof v === "string" && (SCHOOL_FEATURE_KEYS as string[]).includes(v);
export const isFeatureLevel = (v: unknown): v is FeatureLevel => typeof v === "string" && (FEATURE_LEVELS as readonly string[]).includes(v);
export const featureLabel = (key: string) => SCHOOL_FEATURES.find((f) => f.key === key)?.label || key;
/** "CBT exams are" / "Billing is" */
export const featureIs = (key: string) => {
  const f = SCHOOL_FEATURES.find((x) => x.key === key) as { label: string; plural?: boolean } | undefined;
  return `${f?.label || key} ${f?.plural ? "are" : "is"}`;
};

/** Parents keep read access to their own children's records for these, whatever the level. */
export const PARENT_ALWAYS_READS: SchoolFeatureKey[] = ["report-cards", "billing"];

export type FeatureLevels = Record<SchoolFeatureKey, FeatureLevel>;
export const ALL_ON = Object.fromEntries(SCHOOL_FEATURE_KEYS.map((k) => [k, "on"])) as FeatureLevels;

/** Dashboard pages and the feature each belongs to (longest prefix wins). */
export const FEATURE_PAGES: { prefix: string; feature: SchoolFeatureKey }[] = [
  { prefix: "/dashboard/exams", feature: "cbt" },
  { prefix: "/dashboard/cbt-exams", feature: "cbt" },
  { prefix: "/dashboard/report-cards", feature: "report-cards" },
  { prefix: "/dashboard/nursery-report-card", feature: "report-cards" },
  { prefix: "/dashboard/primary-report-card", feature: "report-cards" },
  { prefix: "/dashboard/junior-secondary-report-card", feature: "report-cards" },
  { prefix: "/dashboard/senior-secondary-report-card", feature: "report-cards" },
  // The inbox stays open so school leaders can always read notices from KiddiesCheck
  { prefix: "/dashboard/messages/compose", feature: "messages" },
  { prefix: "/dashboard/messages/sent", feature: "messages" },
  { prefix: "/dashboard/mark-attendance", feature: "student-attendance" },
  { prefix: "/dashboard/student-assessments", feature: "learning-data" },
  { prefix: "/dashboard/learning-impact", feature: "learning-data" },
  { prefix: "/dashboard/staff-attendance", feature: "staff-attendance" },
  { prefix: "/dashboard/assign-class", feature: "class-assignment" },
  { prefix: "/dashboard/invite-member", feature: "invite-members" },
  { prefix: "/dashboard/school-parents", feature: "parent-list" },
  { prefix: "/dashboard/admissions", feature: "prospective" },
  { prefix: "/dashboard/prospective-students", feature: "prospective" },
  { prefix: "/dashboard/grade-promotion", feature: "promotion" },
  { prefix: "/dashboard/billing", feature: "billing" },
  { prefix: "/dashboard/whatsapp-alerts", feature: "whatsapp-alerts" },
  { prefix: "/dashboard/data-export", feature: "data-export" },
  { prefix: "/dashboard/payroll", feature: "payroll" },
  { prefix: "/dashboard/health-records", feature: "health-records" },
  { prefix: "/dashboard/meetings", feature: "meetings" },
];

export function featureForPath(pathname: string | null | undefined): SchoolFeatureKey | null {
  if (!pathname) return null;
  let best: { prefix: string; feature: SchoolFeatureKey } | null = null;
  for (const p of FEATURE_PAGES) {
    if ((pathname === p.prefix || pathname.startsWith(`${p.prefix}/`)) && (!best || p.prefix.length > best.prefix.length)) best = p;
  }
  return best?.feature ?? null;
}

const pronoun = (key: string) => ((SCHOOL_FEATURES.find((x) => x.key === key) as { plural?: boolean } | undefined)?.plural ? "them" : "it");

export function featureMessage(key: string, level: FeatureLevel) {
  return level === "off"
    ? `${featureIs(key)} turned off for your school. Please contact KiddiesCheck to turn ${pronoun(key)} back on.`
    : `${featureIs(key)} view-only for your school right now: you can see existing records but can't add or change anything. Please contact KiddiesCheck.`;
}
