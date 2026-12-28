/**
 * Calendar files (.ics) for parent–teacher meetings, so a parent or teacher can add their
 * meetings to Google Calendar, Outlook or their phone. Pure functions: the pages download the
 * file, and confirmation emails attach it. Times are real instants (the server works them out
 * in the school's time zone), written in UTC.
 */

export type CalEvent = {
  /** Stable per meeting, so a moved meeting replaces the old one */
  uid: string;
  start: Date | string;
  end: Date | string;
  title: string;
  description?: string;
  location?: string;
  url?: string;
};

const stamp = (d: Date | string) => new Date(d).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const esc = (s: string) => String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** Lines longer than 75 characters are folded (continued on the next line after a space). */
function fold(line: string) {
  if (line.length <= 75) return line;
  const parts = [line.slice(0, 75)];
  for (let i = 75; i < line.length; i += 74) parts.push(" " + line.slice(i, i + 74));
  return parts.join("\r\n");
}

export function meetingIcs(events: CalEvent[], now = new Date()) {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//KiddiesCheck//Parent-teacher meetings//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH"];
  for (const e of events) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${e.uid}@kiddiescheck`,
      `DTSTAMP:${stamp(now)}`,
      `DTSTART:${stamp(e.start)}`,
      `DTEND:${stamp(e.end)}`,
      `SUMMARY:${esc(e.title)}`,
      ...(e.description ? [`DESCRIPTION:${esc(e.description)}`] : []),
      ...(e.location ? [`LOCATION:${esc(e.location)}`] : []),
      ...(e.url ? [`URL:${e.url.replace(/[\r\n]/g, "")}`] : []),
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      "TRIGGER:-PT1H",
      `DESCRIPTION:${esc(e.title)}`,
      "END:VALARM",
      "END:VEVENT"
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

export type BookingForCalendar = {
  id: string;
  startsAt: string | Date;
  endsAt: string | Date;
  dayTitle: string;
  teacher: string;
  child: string;
  /** "In person at the school hall" or "Online: https://..." */
  where: string;
  note?: string;
  url?: string;
};

/** A parent's meeting as a calendar event. */
export function parentEvent(b: BookingForCalendar): CalEvent {
  const link = b.where.startsWith("Online: ") ? b.where.slice(8) : "";
  return {
    uid: `meeting-${b.id}`,
    start: b.startsAt,
    end: b.endsAt,
    title: `Meeting with ${b.teacher} about ${b.child.split(" ")[0] || "your child"}`,
    description: [b.dayTitle, b.where, b.note ? `Your note: ${b.note}` : "", b.url ? `Change or cancel: ${b.url}` : ""].filter(Boolean).join("\n"),
    location: link || b.where.replace(/^In person at /, ""),
    url: b.url,
  };
}

/** A teacher's meeting as a calendar event. */
export function teacherEvent(b: Omit<BookingForCalendar, "teacher"> & { parent?: string; className?: string; online: boolean }): CalEvent {
  return {
    uid: `meeting-${b.id}`,
    start: b.startsAt,
    end: b.endsAt,
    title: `Parent meeting: ${b.child}${b.className ? ` (${b.className})` : ""}${b.online ? ", online" : ""}`,
    description: [b.dayTitle, b.parent ? `With ${b.parent}` : "", b.where, b.note ? `Parent's note: ${b.note}` : ""].filter(Boolean).join("\n"),
    location: b.where.startsWith("Online: ") ? b.where.slice(8) : b.where.replace(/^In person at /, ""),
    url: b.url,
  };
}

export const icsFileName = (title: string, date: string) => `${(title || "Meetings").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-") || "Meetings"}-${date}.ics`;

/** Starts a download of the file. Browser only. */
export function downloadIcs(events: CalEvent[], fileName: string) {
  const url = URL.createObjectURL(new Blob([meetingIcs(events)], { type: "text/calendar;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
