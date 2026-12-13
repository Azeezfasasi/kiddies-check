/**
 * Central role & permission map, shared by API routes and the dashboard UI.
 *
 * The original roles (admin, learning-specialist, school-leader, teacher,
 * parent) are still checked by name throughout the codebase. The platform
 * support roles below are granted access feature-by-feature through `can()`,
 * so existing checks read: `["admin", ...].includes(role) || can(role, feature, level)`.
 */

export type OriginalRole = "admin" | "learning-specialist" | "school-leader" | "teacher" | "parent" | "bursar";
export type PlatformRole =
  | "support-staff"
  | "it-support"
  | "school-director"
  | "school-coordinator"
  | "service-desk"
  | "media-manager"
  | "content-manager"
  | "viewer";
export type Role = OriginalRole | PlatformRole;

export type Feature =
  | "blog"
  | "gallery"
  | "newsletter"
  | "site-content"
  | "contact-responses"
  | "registrations"
  | "schools"
  | "prospective"
  | "calendar"
  | "promotion"
  | "billing"
  | "school-manager"
  | "academics"
  | "report-cards"
  | "cbt"
  | "logs"
  | "users"
  | "deleted-data";

export type AccessLevel = "view" | "edit" | "manage";

// Roles arrive from the database, JWTs and localStorage, so helpers accept
// any string (or nothing) and simply return false for unknown roles.
type RoleInput = string | null | undefined;

export const ROLE_LABELS: Record<Role, string> = {
  admin: "Admin",
  "learning-specialist": "Learning Specialist",
  "school-leader": "School Leader",
  teacher: "Teacher",
  parent: "Parent",
  bursar: "Bursar / Accountant",
  "support-staff": "Support Staff",
  "it-support": "IT Support",
  "school-director": "School Director",
  "school-coordinator": "School Coordinator",
  "service-desk": "Service Desk",
  "media-manager": "Media Manager",
  "content-manager": "Content Manager",
  viewer: "Viewer",
};

export const ORIGINAL_ROLES: OriginalRole[] = ["admin", "learning-specialist", "school-leader", "teacher", "parent", "bursar"];
export const PLATFORM_ROLES: PlatformRole[] = [
  "support-staff",
  "it-support",
  "school-director",
  "school-coordinator",
  "service-desk",
  "media-manager",
  "content-manager",
  "viewer"
];
export const ALL_ROLES: Role[] = [...ORIGINAL_ROLES, ...PLATFORM_ROLES];

export const roleLabel = (role: RoleInput): string => ROLE_LABELS[role as Role] || (role ? role.replace(/-/g, " ") : "User");

const VIEW = 1;
const EDIT = 2;
const MANAGE = 3;
const LEVELS: Record<AccessLevel, number> = { view: VIEW, edit: EDIT, manage: MANAGE };

/**
 * Features:
 *   blog, gallery, newsletter, site-content (homepage + about page),
 *   contact-responses, registrations, schools, prospective, calendar,
 *   promotion, billing, school-manager, academics (learning specialist
 *   pages), report-cards, cbt, logs, users, deleted-data
 *
 * Levels: view < edit < manage. Only billing uses "manage" (set class fees,
 * discounts, waivers, voiding); "edit" there means recording payments.
 */
const PERMISSIONS: Record<PlatformRole, Partial<Record<Feature, number>>> = {
  "support-staff": {
    schools: EDIT,
    promotion: EDIT,
    billing: VIEW,
    "school-manager": EDIT,
    academics: EDIT,
    "report-cards": EDIT,
    cbt: EDIT,
    logs: VIEW,
  },
  "it-support": {
    blog: EDIT,
    gallery: EDIT,
    newsletter: EDIT,
    "site-content": EDIT,
    "contact-responses": EDIT,
    registrations: EDIT,
    schools: EDIT,
    prospective: EDIT,
    calendar: VIEW,
    promotion: VIEW,
    billing: VIEW,
    "school-manager": EDIT,
    academics: EDIT,
    "report-cards": EDIT,
    cbt: EDIT,
    logs: VIEW,
    users: EDIT,
    "deleted-data": EDIT,
  },
  "school-director": {
    registrations: EDIT,
    schools: EDIT,
    prospective: EDIT,
    calendar: EDIT,
    promotion: EDIT,
    billing: MANAGE,
    "school-manager": EDIT,
    academics: EDIT,
    "report-cards": EDIT,
    cbt: EDIT,
    logs: VIEW,
  },
  "school-coordinator": {
    promotion: VIEW,
    billing: VIEW,
    "school-manager": EDIT,
    academics: EDIT,
    "report-cards": EDIT,
    cbt: EDIT,
    logs: VIEW,
  },
  "service-desk": {
    registrations: EDIT,
    schools: EDIT,
    prospective: EDIT,
    promotion: VIEW,
    billing: VIEW,
    "school-manager": EDIT,
    academics: EDIT,
    "report-cards": EDIT,
    cbt: EDIT,
    "contact-responses": EDIT,
  },
  "media-manager": {
    blog: EDIT,
    gallery: EDIT,
  },
  "content-manager": {
    "site-content": EDIT,
    blog: EDIT,
    newsletter: EDIT,
    "contact-responses": EDIT,
  },
  viewer: {
    blog: VIEW,
    gallery: VIEW,
    newsletter: VIEW,
    "site-content": VIEW,
    "contact-responses": VIEW,
    registrations: VIEW,
    schools: VIEW,
    prospective: VIEW,
    calendar: VIEW,
    promotion: VIEW,
    billing: VIEW,
    "school-manager": VIEW,
    academics: VIEW,
    "report-cards": VIEW,
    cbt: VIEW,
    logs: VIEW,
  },
};

// Platform roles that support every school and can use the school switcher.
const ALL_SCHOOL_PLATFORM_ROLES: PlatformRole[] = ["support-staff", "it-support", "school-director", "school-coordinator", "service-desk", "viewer"];

/** Does a platform role have `feature` at `level` or above? Always false for original roles. */
export const can = (role: RoleInput, feature: Feature, level: AccessLevel = "view"): boolean =>
  (PERMISSIONS[role as PlatformRole]?.[feature] || 0) >= LEVELS[level];

/**
 * Can this role see and act on every school (and use the school switcher)?
 * Learning specialists are not included: like school leaders, they belong to one school.
 */
export const hasAllSchoolAccess = (role: RoleInput): boolean =>
  role === "admin" || ALL_SCHOOL_PLATFORM_ROLES.includes(role as PlatformRole);

/** Existing role list plus every platform role that has `feature` at `level`. */
export const withFeature = (roles: string[], feature: Feature, level: AccessLevel = "view"): string[] => [
  ...roles,
  ...PLATFORM_ROLES.filter((role) => !roles.includes(role) && can(role, feature, level)),
];

/**
 * Cross-school academic privileges in the class/student/subject/attendance routes:
 * admins and the platform roles that have the academic pages. Learning specialists
 * are school-scoped and go through the same own-school checks as school leaders.
 */
export const isAcademicAdmin = (role: RoleInput, level: AccessLevel = "edit"): boolean =>
  role === "admin" || can(role, "academics", level);

/** One of the platform support roles (not tied to a single school's membership). */
export const isPlatformRole = (role: RoleInput): role is PlatformRole => PLATFORM_ROLES.includes(role as PlatformRole);
