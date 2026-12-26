/**
 * The words and links of phone alerts (absence and new messages). Pure module, so the tests use it.
 *
 * Lock screen rule: no scores, amounts, message subjects or text, medical details or a child's full
 * name. First names only.
 */
import { firstNameOnly } from "./push";
import { joinNames } from "./whatsappTemplates";

const names = (list: string[]) => joinNames(list.map(firstNameOnly).filter(Boolean));

/** One name per child told. Two children with the same first name: "2 of your children". */
export function absenceAlertText(firstNames: string[]) {
  const count = firstNames.length;
  const unique = new Set(firstNames.map(firstNameOnly).filter(Boolean)).size;
  const who = count > 1 && unique < count ? `${count} of your children` : names(firstNames);
  return { title: "Attendance alert", body: `${who} ${count > 1 ? "were" : "was"} marked absent today. Tap for details.` };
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
export function childAttendanceLink(studentIds: unknown[]) {
  const ids = [...new Set(studentIds.map(String))];
  return ids.length === 1 ? `/dashboard/my-children?child=${ids[0]}&view=attendance` : "/dashboard/my-children?view=attendance";
}

/** A message notification held overnight or retried is no use after two days. */
export const MESSAGE_PUSH_TTL_MS = 2 * 86_400_000;
