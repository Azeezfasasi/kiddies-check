/**
 * The "Book a demo" form for schools: option lists shared by the public form, the API's
 * validation and the admin view, so the three never drift apart.
 */

export const CONTACT_ROLES = [
  "School owner / proprietor",
  "Head teacher / principal",
  "School administrator",
  "Teacher",
  "Parent",
  "Other",
] as const;

export const SCHOOL_LEVELS = ["Nursery / pre-school", "Primary", "Junior secondary", "Senior secondary", "Home school"] as const;

export const STUDENT_COUNTS = ["Under 100", "100–300", "301–600", "601–1,000", "Over 1,000"] as const;

export const TEACHER_COUNTS = ["1–10", "11–30", "31–60", "Over 60"] as const;

export const INTERESTS = [
  "Attendance",
  "Assessments & learning data",
  "Report cards",
  "CBT exams",
  "Parent messaging & announcements",
  "Fees & billing",
  "AI learning coach",
  "The whole platform",
] as const;

export const CURRENT_SYSTEMS = ["Paper records", "Spreadsheets", "Another school software", "Nothing yet"] as const;

export const DEMO_FORMATS = ["Online video call", "Phone call", "Visit at our school"] as const;

export const TIME_SLOTS = ["Morning (9am – 12pm)", "Afternoon (12pm – 3pm)", "Late afternoon (3pm – 5pm)"] as const;

export const REFERRALS = ["Search engine", "Social media", "Another school", "Event or workshop", "Friend or colleague", "Other"] as const;

export interface DemoRequest {
  name: string;
  role: string;
  email: string;
  phone: string;
  whatsapp: boolean;
  schoolName: string;
  schoolLevels: string[];
  location: string;
  country: string;
  studentCount: string;
  teacherCount: string;
  interests: string[];
  currentSystem: string;
  demoFormat: string;
  preferredDate: string;
  preferredTime: string;
  referral: string;
  message: string;
}

const pick = (v: unknown, allowed: readonly string[]) => (typeof v === "string" && allowed.includes(v) ? v : "");
const pickMany = (v: unknown, allowed: readonly string[]) => (Array.isArray(v) ? Array.from(new Set(v.filter((x) => typeof x === "string" && allowed.includes(x)))) : []);
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Keep only known fields with allowed values, and list what's missing. */
export function cleanDemoRequest(body: Record<string, unknown>): { data: DemoRequest; errors: string[] } {
  const data: DemoRequest = {
    name: text(body.name, 120),
    role: pick(body.role, CONTACT_ROLES),
    email: text(body.email, 200).toLowerCase(),
    phone: text(body.phone, 40),
    whatsapp: body.whatsapp === true,
    schoolName: text(body.schoolName, 160),
    schoolLevels: pickMany(body.schoolLevels, SCHOOL_LEVELS),
    location: text(body.location, 160),
    country: text(body.country, 80) || "Nigeria",
    studentCount: pick(body.studentCount, STUDENT_COUNTS),
    teacherCount: pick(body.teacherCount, TEACHER_COUNTS),
    interests: pickMany(body.interests, INTERESTS),
    currentSystem: pick(body.currentSystem, CURRENT_SYSTEMS),
    demoFormat: pick(body.demoFormat, DEMO_FORMATS),
    preferredDate: /^\d{4}-\d{2}-\d{2}$/.test(String(body.preferredDate || "")) ? String(body.preferredDate) : "",
    preferredTime: pick(body.preferredTime, TIME_SLOTS),
    referral: pick(body.referral, REFERRALS),
    message: text(body.message, 2000),
  };

  const errors: string[] = [];
  if (data.name.length < 2) errors.push("your name");
  if (!data.role) errors.push("your role");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) errors.push("a valid email address");
  if (data.phone.replace(/\D/g, "").length < 7) errors.push("a phone number");
  if (data.schoolName.length < 2) errors.push("your school's name");
  if (data.schoolLevels.length === 0) errors.push("the levels your school teaches");
  if (!data.location) errors.push("your school's city or state");
  if (!data.studentCount) errors.push("roughly how many students you have");
  if (data.interests.length === 0) errors.push("what you'd like to see");
  if (!data.demoFormat) errors.push("how you'd like the demo");
  return { data, errors };
}
