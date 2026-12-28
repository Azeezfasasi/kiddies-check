// Emails to families about applications for a place. Every value is escaped: names and the school's
// details come from user input. No imports, so tests can load this file directly.

export interface AdmissionEmail {
  subject: string;
  html: string;
  text: string;
}

type Row = [label: string, value: string];

const escapeHtml = (value: unknown): string =>
  String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

const ACCENT = "#1e40af";

function build(o: { schoolName: string; parentName?: string; heading: string; intro: string; rows: Row[]; links: { label: string; url: string }[]; extra?: string; subject: string }): AdmissionEmail {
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
          ${o.links
            .map(
              (l) =>
                `<p style="margin:20px 0 0"><a href="${escapeHtml(l.url)}" style="display:inline-block;background:${ACCENT};color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:bold;font-size:14px">${escapeHtml(l.label)}</a></p>`
            )
            .join("")}
          <p style="margin:28px 0 0;font-size:12px;color:#9ca3af">
            Keep this email: the button opens your application's private page, and anyone with the link can see it.
            This is an automated message from ${escapeHtml(o.schoolName)} via KiddiesCheck. For anything else, reply to this email or contact the school.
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
    ...o.links.map((l) => `${l.label}: ${l.url}`),
    "",
    "Keep this email: the link opens your application's private page, and anyone with the link can see it.",
    "",
    `${o.schoolName} via KiddiesCheck`,
  ].join("\n");
  return { subject: o.subject, html, text };
}

export function receivedEmail(o: { schoolName: string; parentName: string; childName: string; className?: string; reference: string; url: string; missingFiles: string[] }) {
  return build({
    schoolName: o.schoolName,
    parentName: o.parentName,
    heading: "Application received",
    subject: `Application received: ${o.childName} (${o.reference})`,
    intro: `Thank you for applying to ${o.schoolName} for ${o.childName}. The school will look at your application and let you know the next step.`,
    rows: [
      ["Child", o.childName],
      ["Class applying for", o.className || ""],
      ["Reference", o.reference],
    ],
    extra: o.missingFiles.length ? `You can still add the ${o.missingFiles.join(" and ").toLowerCase()} on your application's page.` : undefined,
    links: [{ label: "See your application", url: o.url }],
  });
}

/** The family asked for their links again (one email with every application they made to this school). */
export function linksEmail(o: { schoolName: string; parentName: string; applications: { childName: string; reference: string; url: string }[] }) {
  const many = o.applications.length > 1;
  return build({
    schoolName: o.schoolName,
    parentName: o.parentName,
    heading: many ? "Your applications" : "Your application",
    subject: `Your application${many ? "s" : ""} to ${o.schoolName}`,
    intro: `Here ${many ? "are the links to your applications" : "is the link to your application"} to ${o.schoolName}. Any older link${many ? "s" : ""} we sent no longer work${many ? "" : "s"}.`,
    rows: o.applications.map((a) => [a.childName, a.reference] as Row),
    links: o.applications.map((a) => ({ label: many ? `${a.childName}'s application` : "See your application", url: a.url })),
  });
}
