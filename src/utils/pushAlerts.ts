/**
 * The words and links of phone alerts. Pure module, so the tests use it.
 *
 * Lock screen rule: no scores, amounts, message subjects or text, medical details or a child's full
 * name. First names only.
 */
import { clip, firstNameOnly } from "./push";
import { joinNames } from "./whatsappTemplates";

const names = (list: string[]) => joinNames(list.map(firstNameOnly).filter(Boolean));

/** One name per child told. Two children with the same first name: "2 of your children". */
export function absenceAlertText(firstNames: string[]) {
  const count = firstNames.length;
  return { title: "Attendance alert", body: `${childrenWho(firstNames)} ${count > 1 ? "were" : "was"} marked absent today. Tap for details.` };
}

export const absenceCorrectionText = (firstName: string) => ({
  title: "Attendance update",
  body: `${names([firstName])}'s record was corrected today.`,
});

/** One message, or several unread ones from the same school combined. Never the subject or text. */
export function messageAlertText(count: number, schoolName: string) {
  const school = String(schoolName || "").trim() || "your school";
  return count > 1
    ? { title: `${count} new messages from ${school}.`, body: "Tap to read them in your inbox." }
    : { title: `New message from ${school}.`, body: "Tap to read it in your inbox." };
}

/** Where an absence alert opens: the child's attendance (several children: the children page). */
export const childAttendanceLink = (studentIds: unknown[]) => childLink(studentIds, "attendance");

/** A message notification held overnight or retried is no use after two days. */
export const MESSAGE_PUSH_TTL_MS = 2 * 86_400_000;

// ---------------------------------------------------------------------------------------------
// Stage 4: results, fees, feedback, staff reminders, stars and admin alerts
// ---------------------------------------------------------------------------------------------

/** Who an alert is about: first names, or "2 of your children" when first names repeat. */
export function childrenWho(firstNames: string[]) {
  const count = firstNames.length;
  const unique = new Set(firstNames.map(firstNameOnly).filter(Boolean)).size;
  return count > 1 && unique < count ? `${count} of your children` : names(firstNames);
}

/** The part of a child's page a parent alert opens. Several children: the children page. */
export type ChildView = "attendance" | "report-cards" | "results" | "fees";
export function childLink(studentIds: unknown[], view: ChildView) {
  const ids = [...new Set(studentIds.map(String))];
  return ids.length === 1 ? `/dashboard/my-children?child=${ids[0]}&view=${view}` : `/dashboard/my-children?view=${view}`;
}

/** A report card was published (never the scores). */
export function reportCardAlertText(firstNames: string[]) {
  const several = firstNames.length > 1;
  return several
    ? { title: "Report cards ready", body: `Report cards for ${childrenWho(firstNames)} are ready. Tap to view them.` }
    : { title: "Report card ready", body: `${childrenWho(firstNames)}'s report card is ready. Tap to view it.` };
}

/** A CBT result is ready (the exam's title, never the score). */
export function cbtAlertText(firstNames: string[], examTitle: string) {
  const exam = clip(examTitle, 40) || "a CBT exam";
  const several = firstNames.length > 1;
  return several
    ? { title: "CBT results ready", body: `Results for ${childrenWho(firstNames)} are ready: ${exam}. Tap to view them.` }
    : { title: "CBT result ready", body: `${childrenWho(firstNames)}'s result for ${exam} is ready. Tap to view it.` };
}

/**
 * A school fee reminder: when it's due, never the amount. dueDates are the bills' due dates
 * (YYYY-MM-DD); today decides "due on", "due today" or "was due on".
 */
export function feeAlertText(firstNames: string[], dueDates: string[], today: string) {
  const who = childrenWho(firstNames);
  const several = firstNames.length > 1;
  const subject = several ? `School fees for ${who}` : `${who}'s school fees`;
  const days = [...new Set(dueDates.filter(Boolean))];
  let when = "are due";
  if (days.length === 1) {
    const d = days[0];
    when = d === today ? "are due today" : d > today ? `are due on ${shortDay(d)}` : `were due on ${shortDay(d)}`;
  }
  return { title: "School fees reminder", body: `${subject} ${when}. Tap to view the ${several || dueDates.length > 1 ? "bills" : "bill"}.` };
}

/** "5 Jan" for a YYYY-MM-DD day. */
export function shortDay(ymd: string) {
  const d = new Date(`${ymd}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? ymd : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

/** Someone replied on feedback about a pupil (never the reply itself). Several unread: combined. */
export function feedbackReplyText(count: number, firstName: string) {
  const who = names([firstName]);
  return count > 1
    ? { title: "Feedback replies", body: `${count} new replies on feedback about ${who}. Tap to read them.` }
    : { title: "Feedback reply", body: `New reply on feedback about ${who}. Tap to read it.` };
}

/** Where a teacher reads a pupil's feedback. */
export const feedbackLink = (studentId: unknown) => `/dashboard/all-students?student=${String(studentId)}&view=feedback`;

/**
 * A pupil's health record changed. Never what changed (that would put medical details on the lock
 * screen), only that it did. Several unread changes to the same pupil combine.
 */
export function healthUpdateText(count: number, firstName: string, byParent = false) {
  const who = firstNameOnly(firstName) || "A pupil";
  if (count > 1) return { title: "Health record updated", body: `${who}'s health record has changed (${count} updates). Tap to see it.` };
  return byParent
    ? { title: "Health record updated", body: `${who}'s parent updated their health record. Tap to see it.` }
    : { title: "Health record updated", body: `${who}'s health record has changed. Tap to see it.` };
}

/** Opens the pupil's record on the Health Records page. */
export const healthLink = (studentId: unknown) => `/dashboard/health-records?pupil=${String(studentId)}`;

export const signInReminderText = (school: string) => ({
  title: "Sign-in reminder",
  body: `You haven't signed in at ${schoolOr(school)} yet today. Tap to sign in.`,
});

export function signInSummaryText(missing: number) {
  return {
    title: "Sign-in summary",
    body: `${missing} ${missing === 1 ? "teacher hasn't" : "teachers haven't"} signed in yet today. Tap to see who.`,
  };
}

/** A class teacher whose class (or classes) has no attendance marked yet today. */
export function attendanceReminderText(classNames: string[]) {
  const list = classNames.map((c) => clip(c, 30)).filter(Boolean);
  const what = list.length === 1 ? `Attendance for ${list[0]} isn't` : `Attendance for ${list.length || "your"} classes isn't`;
  return { title: "Attendance reminder", body: `${what} marked yet today. Tap to mark it.` };
}

export function attendanceSummaryText(classes: number) {
  return {
    title: "Attendance summary",
    body: `${classes} ${classes === 1 ? "class hasn't" : "classes haven't"} marked attendance yet today. Tap to see the register.`,
  };
}

export const teacherOfWeekText = (school: string) => ({
  title: "You're Teacher of the week!",
  body: `Congratulations from ${schoolOr(school)}. Tap to see your award.`,
});

/** To the rest of the school's teachers and leaders: no names. */
export const starsOutText = (school: string) => ({
  title: "Stars of the week",
  body: `This week's stars are out at ${schoolOr(school)}. Tap to see them.`,
});

export const schoolOfWeekText = () => ({ title: "School of the week", body: "School of the week is out. Tap to see it." });

/** Admins: new sign-ups waiting for approval (combined while unread). */
export function registrationAlertText(count: number) {
  return count > 1
    ? { title: "New registrations", body: `${count} new registrations are waiting for approval. Tap to review them.` }
    : { title: "New registration", body: "A new registration is waiting for approval. Tap to review it." };
}

/** Admins: new demo requests (combined while unread). */
export function demoRequestText(count: number) {
  return count > 1
    ? { title: "New demo requests", body: `${count} schools asked for a demo. Tap to view the requests.` }
    : { title: "New demo request", body: "A school asked for a demo. Tap to view the request." };
}

const schoolOr = (s: string) => String(s || "").trim() || "your school";

/** A results alert waits this long, so a publish by mistake can be undone first. */
export const RESULT_WAIT_MS = 10 * 60_000;
/** Results alerts are no use after three days. */
export const RESULT_TTL_MS = 3 * 86_400_000;

/** Staff: their payslip for a month is ready (never the amount: the lock screen is not private). */
export function payslipReadyText(month: string, updated = false) {
  return updated
    ? { title: "Payslip updated", body: `Your ${month} payslip has been updated. Tap to view it.` }
    : { title: "Your payslip is ready", body: `Your ${month} payslip is ready. Tap to view it.` };
}
