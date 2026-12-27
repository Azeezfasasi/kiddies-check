import { healthLevel, SEVERITY_LABELS, type HealthLevel, type HealthRecordFields } from "./health";

/**
 * The class health sheet: one printable page (or more) per class, for the classroom wall or a
 * trip bag. Every pupil is on it, those with health needs first, each with their emergency
 * contacts. Drawn as text with jsPDF, like payslips, so it's sharp, small and searchable.
 */

export type SheetPupil = {
  name: string;
  record: HealthRecordFields | null;
  /** The phone on the pupil's profile, used when the record has no contacts */
  guardian: { name: string; relationship: string; phone: string } | null;
};

export type SheetInput = { school: string; className: string; printedAt: Date; pupils: SheetPupil[] };

export type SheetRow = { name: string; level: HealthLevel; lines: string[]; contacts: string };

const ORDER: Record<HealthLevel, number> = { severe: 0, alert: 1, none: 2 };
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 3).trimEnd()}...` : s);
const join = (parts: (string | false | undefined | null)[], sep = "; ") => parts.filter(Boolean).join(sep);

/** What the sheet says about one pupil, in reading order. */
export function sheetRow(p: SheetPupil): SheetRow {
  const r = p.record;
  const lines: string[] = [];
  if (r) {
    const severe = r.allergies.filter((a) => a.severity === "severe");
    const others = r.allergies.filter((a) => a.severity !== "severe");
    for (const a of [...severe, ...others]) {
      lines.push(`Allergy: ${a.name} (${SEVERITY_LABELS[a.severity].toLowerCase()})${a.reaction || a.action ? ". " : ""}${join([a.reaction && `Reaction: ${a.reaction}`, a.action && `What to do: ${a.action}`])}`);
    }
    for (const c of r.conditions) lines.push(`Condition: ${c.name}${c.notes || c.action ? ". " : ""}${join([c.notes, c.action && `What to do: ${c.action}`])}`);
    for (const m of r.medicines) {
      const how = join([m.dose, m.when], ", ");
      lines.push(`Medicine${m.atSchool ? " at school" : ""}: ${m.name}${how ? ` (${how})` : ""}${m.notes ? `. ${m.notes}` : ""}`);
    }
    if (r.dietary) lines.push(`Diet: ${r.dietary}`);
    const blood = join([r.bloodGroup && `Blood group ${r.bloodGroup}`, r.genotype && `genotype ${r.genotype}`], ", ");
    if (blood) lines.push(blood);
    if (r.doctor?.name || r.doctor?.phone) lines.push(`Doctor: ${join([r.doctor.name, r.doctor.clinic, r.doctor.phone], ", ")}`);
    if (r.notes) lines.push(`Notes: ${clip(r.notes.replace(/\s+/g, " "), 300)}`);
  }
  const people = r?.contacts.length ? r.contacts.slice(0, 2) : p.guardian ? [p.guardian] : [];
  const contacts = people.map((c) => `${c.relationship || c.name} ${c.phone}`).join("   ");
  return { name: p.name, level: healthLevel(r), lines, contacts: contacts || "No emergency contact" };
}

export function healthSheetSections(s: SheetInput) {
  const rows = s.pupils.map(sheetRow).sort((a, b) => ORDER[a.level] - ORDER[b.level] || a.name.localeCompare(b.name));
  const severe = rows.filter((r) => r.level === "severe").length;
  const needs = rows.filter((r) => r.level !== "none").length;
  const printed = s.printedAt.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const summary = [
    `${rows.length} pupil${rows.length === 1 ? "" : "s"}`,
    severe ? `${severe} with a severe allergy` : "",
    `${needs} with health needs`,
  ].filter(Boolean);
  return {
    title: `Class health sheet: ${s.className || "Class"}`,
    subtitle: `Printed ${printed} · ${summary.join(" · ")}`,
    rows,
    footer: "Confidential: pupils' health information. Keep it safe and replace it when records change.",
  };
}

export const healthSheetFileName = (className: string, printedAt: Date) =>
  `Health-sheet-${(className || "class").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-")}-${printedAt.toISOString().slice(0, 10)}.pdf`;

/** Builds the PDF and starts the download. Browser only. */
export async function downloadHealthSheetPdf(s: SheetInput) {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  const sheet = healthSheetSections(s);
  const W = pdf.internal.pageSize.getWidth();
  const L = 15;
  const R = W - 15;
  const BOTTOM = 280;
  const navy: [number, number, number] = [27, 42, 94];
  const grey: [number, number, number] = [100, 116, 139];
  const ink: [number, number, number] = [15, 23, 42];
  const bar: Record<HealthLevel, [number, number, number]> = { severe: [220, 38, 38], alert: [217, 119, 6], none: [203, 213, 225] };
  const LINE = 4.3;

  let y = 0;
  const header = (first: boolean) => {
    y = 16;
    pdf.setFont("helvetica", "bold").setFontSize(first ? 15 : 11).setTextColor(...navy).text(s.school || "School", L, y);
    if (first) {
      pdf.setFontSize(12).setTextColor(...ink).text(sheet.title, L, (y += 7));
      pdf.setFont("helvetica", "normal").setFontSize(9).setTextColor(...grey).text(sheet.subtitle, L, (y += 5));
    } else {
      pdf.setFont("helvetica", "normal").setFontSize(9).setTextColor(...grey).text(`${sheet.title} (continued)`, R, y, { align: "right" });
    }
    y += 3;
    pdf.setDrawColor(...navy).setLineWidth(0.5).line(L, y, R, y);
    y += 6;
  };
  header(true);

  for (const row of sheet.rows) {
    pdf.setFont("helvetica", "normal").setFontSize(9);
    const wrapped = row.lines.flatMap((l) => pdf.splitTextToSize(l, R - L - 6) as string[]);
    const contactWidth = 80;
    pdf.setFont("helvetica", "bold").setFontSize(10);
    const nameLines = pdf.splitTextToSize(row.name, R - L - 6 - contactWidth) as string[];
    pdf.setFont("helvetica", "normal").setFontSize(8.5);
    const contactLines = pdf.splitTextToSize(row.contacts, contactWidth) as string[];
    const headLines = Math.max(nameLines.length, contactLines.length, 1);
    const height = headLines * 4.6 + wrapped.length * LINE + 3;
    if (y + height > BOTTOM) {
      pdf.addPage();
      header(false);
    }
    const top = y;
    pdf.setFillColor(...bar[row.level]).rect(L, top - 3.6, 1.6, height - 0.6, "F");
    pdf.setFont("helvetica", "bold").setFontSize(10).setTextColor(...ink).text(nameLines, L + 4, y);
    pdf.setFont("helvetica", "normal").setFontSize(8.5).setTextColor(...(row.contacts === "No emergency contact" ? grey : ink));
    pdf.text(contactLines, R, y, { align: "right" });
    y += headLines * 4.6;
    pdf.setFontSize(9);
    for (const l of wrapped) {
      const severeLine = row.level === "severe" && /^Allergy: .*\(severe\)/.test(l);
      pdf.setFont("helvetica", severeLine ? "bold" : "normal").setTextColor(...(severeLine ? ([185, 28, 28] as [number, number, number]) : ink)).text(l, L + 4, y);
      y += LINE;
    }
    y += 3;
    pdf.setDrawColor(226, 232, 240).setLineWidth(0.2).line(L + 4, y - 2.4, R, y - 2.4);
  }

  const pages = pdf.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    pdf.setPage(i);
    pdf.setFont("helvetica", "normal").setFontSize(8).setTextColor(...grey);
    pdf.text(sheet.footer, L, 290);
    pdf.text(`Page ${i} of ${pages}`, R, 290, { align: "right" });
  }
  pdf.save(healthSheetFileName(s.className, s.printedAt));
}
