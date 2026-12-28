// Emails to parents about parent–teacher meetings. Every value is escaped: titles, names,
// places and notes come from user input. No imports, so tests can load this file directly.

export interface MeetingEmail {
  subject: string;
  html: string;
  text: string;
}

type Row = [label: string, value: string];

const escapeHtml = (value: unknown): string =>
  String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

const ACCENT = "#1e40af";

function build(o: { schoolName: string; parentName?: string; heading: string; intro: string; rows: Row[]; extra?: string; url: string; button: string; subject: string }): MeetingEmail {
  const rows = o.rows.filter(([, v]) => v);
  const html = `<!doctype html>
<html><body style="margin:0;padding:0;background:#f3f4f6;font-family:Arial,Helvetica,sans-serif">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f4f6;padding:24px 12px">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden">
        <tr><td style="background:${ACCENT};padding:24px 28px;color:#ffffff">
          <div style="font-size:13px;opacity:.85">${escapeHtml(o.schoolName)}</div>
          <div style="font-size:22px;font-weight:bold;margin-top:4px">${escapeHtml(o.heading)}</div>
        </td></tr>
        <tr><td style="padding:28px">
          <p style="margin:0 0 16px;font-size:15px;color:#111827">Dear ${escapeHtml(o.parentName || "Parent/Guardian")},</p>
          <p style="margin:0 0 20px;font-size:15px;color:#374151;line-height:1.5">${escapeHtml(o.intro)}</p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows
            .map(
              ([label, value]) => `
            <tr>
              <td style="padding:8px 0;color:#6b7280;font-size:14px;border-bottom:1px solid #f3f4f6;width:35%;vertical-align:top">${escapeHtml(label)}</td>
              <td style="padding:8px 0;color:#111827;font-size:14px;border-bottom:1px solid #f3f4f6;white-space:pre-line">${escapeHtml(value)}</td>
            </tr>`
            )
            .join("")}
          </table>
          ${o.extra ? `<p style="margin:20px 0 0;font-size:14px;color:#374151;line-height:1.5;white-space:pre-line">${escapeHtml(o.extra)}</p>` : ""}
          <p style="margin:28px 0 0"><a href="${escapeHtml(o.url)}" style="display:inline-block;background:${ACCENT};color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:bold;font-size:14px">${escapeHtml(o.button)}</a></p>
          <p style="margin:28px 0 0;font-size:12px;color:#9ca3af">
            This is an automated message from ${escapeHtml(o.schoolName)} via KiddiesCheck. You can change or cancel a booking
            on KiddiesCheck until booking closes. For anything else, reply to this email or contact the school.
          </p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
  const text = [
    `Dear ${o.parentName || "Parent/Guardian"},`,
    "",
    o.intro,
    "",
    ...rows.map(([l, v]) => `${l}: ${v}`),
    ...(o.extra ? ["", o.extra] : []),
    "",
    `${o.button}: ${o.url}`,
    "",
    `${o.schoolName} via KiddiesCheck`,
  ].join("\n");
  return { subject: o.subject, html, text };
}

export type DayFacts = {
  schoolName: string;
  title: string;
  /** "Friday 9 January" */
  dateLabel: string;
  /** "9:00am to 1:00pm" */
  hours: string;
  /** "In person at the school hall", "Online", ... */
  where: string;
  description?: string;
};

/** A meeting day is published: sent to each parent of a child in the classes taking part. */
export function meetingDayEmail(o: DayFacts & { parentName?: string; children: string[]; opensLabel: string | null; closesLabel: string; url: string }): MeetingEmail {
  const intro = o.opensLabel
    ? `${o.schoolName} is holding ${o.title} on ${o.dateLabel}. You'll be able to book a time with your child's teachers from ${o.opensLabel}.`
    : `${o.schoolName} is holding ${o.title} on ${o.dateLabel}. You can now book a time with your child's teachers.`;
  return build({
    schoolName: o.schoolName,
    parentName: o.parentName,
    heading: o.title,
    intro,
    rows: [
      ["Date", o.dateLabel],
      ["Time", o.hours],
      ["Where", o.where],
      [o.children.length > 1 ? "Children" : "Child", o.children.join(", ")],
      ["Booking closes", o.closesLabel],
    ],
    extra: o.description,
    url: o.url,
    button: o.opensLabel ? "See the meeting day" : "Book a meeting",
    subject: o.opensLabel ? `${o.title}: ${o.dateLabel}` : `Book your meeting: ${o.title}, ${o.dateLabel}`,
  });
}

export type BookingFacts = {
  schoolName: string;
  parentName?: string;
  title: string;
  dateLabel: string;
  /** "10:15am to 10:30am" */
  slot: string;
  teacher: string;
  child: string;
  /** "In person at the school hall" or "Online: https://..." */
  where: string;
  note?: string;
  url: string;
};

/** A booking was made or moved, by the parent or by the school for them. */
export function bookingEmail(o: BookingFacts & { change: "booked" | "moved" | "booked-by-school" }): MeetingEmail {
  const intro =
    o.change === "moved"
      ? `Your meeting with ${o.teacher} about ${o.child} has been moved. Here are the new details.`
      : o.change === "booked-by-school"
        ? `The school has booked a meeting for you with ${o.teacher} about ${o.child}.`
        : `Your meeting with ${o.teacher} about ${o.child} is booked.`;
  return build({
    schoolName: o.schoolName,
    parentName: o.parentName,
    heading: o.change === "moved" ? "Meeting moved" : "Meeting booked",
    intro,
    rows: [
      ["Meeting day", o.title],
      ["Date", o.dateLabel],
      ["Time", o.slot],
      ["Teacher", o.teacher],
      ["Child", o.child],
      ["Where", o.where],
      ["Your note", o.note || ""],
    ],
    url: o.url,
    button: "See or change your booking",
    subject: `${o.change === "moved" ? "Meeting moved" : "Meeting booked"}: ${o.teacher}, ${o.dateLabel} ${o.slot.split(" ")[0]}`,
  });
}

/** A booking was cancelled by the school. */
export function cancelledEmail(o: Omit<BookingFacts, "where" | "note">): MeetingEmail {
  return build({
    schoolName: o.schoolName,
    parentName: o.parentName,
    heading: "Meeting cancelled",
    intro: `The school has cancelled your meeting with ${o.teacher} about ${o.child}. You can book another time while booking is open.`,
    rows: [
      ["Meeting day", o.title],
      ["Date", o.dateLabel],
      ["Time", o.slot],
      ["Teacher", o.teacher],
      ["Child", o.child],
    ],
    url: o.url,
    button: "Book another time",
    subject: `Meeting cancelled: ${o.teacher}, ${o.dateLabel}`,
  });
}

/** The whole meeting day was cancelled: one email per parent, listing their meetings. */
export function dayCancelledEmail(o: { schoolName: string; parentName?: string; title: string; dateLabel: string; meetings: string[]; reason?: string; url: string }): MeetingEmail {
  return build({
    schoolName: o.schoolName,
    parentName: o.parentName,
    heading: "Meeting day cancelled",
    intro: `${o.title} on ${o.dateLabel} has been cancelled, so your meetings that day won't go ahead.`,
    rows: [
      ["Meeting day", o.title],
      ["Date", o.dateLabel],
      [o.meetings.length > 1 ? "Your meetings" : "Your meeting", o.meetings.join("\n")],
    ],
    extra: o.reason,
    url: o.url,
    button: "See your meetings",
    subject: `Cancelled: ${o.title}, ${o.dateLabel}`,
  });
}

/** The evening before: one email per parent, listing their meetings (a calendar file is attached). */
export function reminderEmail(o: { schoolName: string; parentName?: string; title: string; dateLabel: string; meetings: string[]; where: string; url: string }): MeetingEmail {
  return build({
    schoolName: o.schoolName,
    parentName: o.parentName,
    heading: o.meetings.length === 1 ? "Your meeting is tomorrow" : "Your meetings are tomorrow",
    intro: `A reminder of your ${o.meetings.length === 1 ? "meeting" : "meetings"} at ${o.title} tomorrow, ${o.dateLabel}.`,
    rows: [
      ["Meeting day", o.title],
      ["Date", o.dateLabel],
      [o.meetings.length > 1 ? "Your meetings" : "Your meeting", o.meetings.join("\n")],
      ["Where", o.where],
    ],
    extra: "Please arrive a few minutes early. If you can't come, cancel on KiddiesCheck or contact the school so another family can have the time.",
    url: o.url,
    button: "See your meetings",
    subject: `Reminder: ${o.title} tomorrow, ${o.dateLabel}`,
  });
}

/** Sent when a leader reminds families who haven't booked yet. */
export function nudgeEmail(o: { schoolName: string; parentName?: string; title: string; dateLabel: string; hours: string; children: string[]; closesLabel: string; url: string }): MeetingEmail {
  return build({
    schoolName: o.schoolName,
    parentName: o.parentName,
    heading: "Book your meeting",
    intro: `You haven't booked a meeting for ${o.children.join(" and ")} at ${o.title} yet. Please choose a time with ${o.children.length > 1 ? "their" : "your child's"} teachers before booking closes.`,
    rows: [
      ["Meeting day", o.title],
      ["Date", o.dateLabel],
      ["Time", o.hours],
      ["Booking closes", o.closesLabel],
    ],
    url: o.url,
    button: "Book a meeting",
    subject: `Please book: ${o.title}, ${o.dateLabel}`,
  });
}

/** Sent the first time a teacher writes notes after a meeting. The notes stay on KiddiesCheck. */
export function notesEmail(o: { schoolName: string; parentName?: string; title: string; dateLabel: string; teacher: string; child: string; url: string }): MeetingEmail {
  return build({
    schoolName: o.schoolName,
    parentName: o.parentName,
    heading: "Notes from your meeting",
    intro: `${o.teacher} has written notes from your meeting about ${o.child}. Sign in to KiddiesCheck to read them.`,
    rows: [
      ["Meeting day", o.title],
      ["Date", o.dateLabel],
      ["Teacher", o.teacher],
      ["Child", o.child],
    ],
    url: o.url,
    button: "Read the notes",
    subject: `Notes from your meeting with ${o.teacher}`,
  });
}
