import { clock12 } from "./meetings";

/**
 * The printable meeting schedule: one section per teacher (each starting on a new page), every
 * time in order with who is coming. A teacher prints their own; a school leader prints everyone's
 * for the front desk. Drawn as text with jsPDF, like the health sheet.
 */

export type ScheduleRow = {
  time: string;
  end: string;
  status: "booked" | "free" | "blocked";
  pupil?: string;
  className?: string;
  parent?: string;
  online?: boolean;
  note?: string;
};

export type ScheduleTeacher = { name: string; roles: string[]; away?: boolean; rows: ScheduleRow[] };

export type ScheduleInput = {
  school: string;
  title: string;
  dateLabel: string;
  hours: string;
  where: string;
  printedAt: Date;
  teachers: ScheduleTeacher[];
  /** Show free and blocked times too (a teacher's own list), or only meetings (the front desk) */
  showFree: boolean;
};

/** One printed line per row: the time, then what happens. */
export function scheduleLines(t: ScheduleTeacher, showFree: boolean) {
  if (t.away) return [{ time: "", text: "Not taking part", muted: true, note: "" }];
  const rows = t.rows.filter((r) => showFree || r.status === "booked");
  if (!rows.length) return [{ time: "", text: "No meetings booked", muted: true, note: "" }];
  return rows.map((r) => ({
    time: `${clock12(r.time)} to ${clock12(r.end)}`,
    text:
      r.status === "booked"
        ? [r.pupil, r.className, r.parent ? `with ${r.parent}` : "", r.online ? "online" : ""].filter(Boolean).join(" · ")
        : r.status === "blocked"
          ? "Not free"
          : "Free",
    muted: r.status !== "booked",
    note: r.status === "booked" && r.note ? `Note: ${r.note}` : "",
  }));
}

export function scheduleSummary(s: ScheduleInput) {
  const booked = s.teachers.reduce((n, t) => n + t.rows.filter((r) => r.status === "booked").length, 0);
  return {
    subtitle: `${s.dateLabel} · ${s.hours} · ${s.where}`,
    count: `${booked} meeting${booked === 1 ? "" : "s"} booked${s.teachers.length > 1 ? ` with ${s.teachers.length} teachers` : ""}`,
    footer: `Printed ${s.printedAt.toLocaleString("en-GB", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" })} · Bookings can change: check KiddiesCheck on the day`,
  };
}

export const scheduleFileName = (title: string, date: string, who?: string) =>
  `${[title || "Meetings", who].filter(Boolean).join(" ").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-")}-${date}.pdf`;

/** Builds the PDF and starts the download. Browser only. */
export async function downloadSchedulePdf(s: ScheduleInput, fileName: string) {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  const sum = scheduleSummary(s);
  const W = pdf.internal.pageSize.getWidth();
  const L = 15;
  const R = W - 15;
  const BOTTOM = 280;
  const TIME_W = 38;
  const navy: [number, number, number] = [27, 42, 94];
  const grey: [number, number, number] = [100, 116, 139];
  const ink: [number, number, number] = [15, 23, 42];
  let y = 0;

  const header = (teacher: ScheduleTeacher | null, continued = false) => {
    y = 16;
    pdf.setFont("helvetica", "bold").setFontSize(11).setTextColor(...navy).text(s.school || "School", L, y);
    pdf.setFont("helvetica", "normal").setFontSize(9).setTextColor(...grey).text(s.title, R, y, { align: "right" });
    pdf.setFont("helvetica", "bold").setFontSize(15).setTextColor(...ink).text(teacher ? `${teacher.name}${continued ? " (continued)" : ""}` : s.title, L, (y += 8));
    pdf.setFont("helvetica", "normal").setFontSize(9).setTextColor(...grey);
    pdf.text(pdf.splitTextToSize([teacher?.roles.join(", "), sum.subtitle].filter(Boolean).join(" · "), R - L) as string[], L, (y += 5.5));
    y += 3;
    pdf.setDrawColor(...navy).setLineWidth(0.5).line(L, y, R, y);
    y += 7;
  };

  s.teachers.forEach((t, i) => {
    if (i > 0) pdf.addPage();
    header(t);
    for (const line of scheduleLines(t, s.showFree)) {
      pdf.setFontSize(10);
      const text = pdf.splitTextToSize(line.text, R - L - TIME_W) as string[];
      pdf.setFontSize(8.5);
      const note = line.note ? (pdf.splitTextToSize(line.note, R - L - TIME_W) as string[]) : [];
      const height = text.length * 4.8 + note.length * 4 + 3;
      if (y + height > BOTTOM) {
        pdf.addPage();
        header(t, true);
      }
      pdf.setFont("helvetica", "bold").setFontSize(10).setTextColor(...(line.muted ? grey : ink)).text(line.time, L, y);
      pdf.setFont("helvetica", line.muted ? "normal" : "bold").setTextColor(...(line.muted ? grey : ink)).text(text, L + TIME_W, y);
      y += text.length * 4.8;
      if (note.length) {
        pdf.setFont("helvetica", "normal").setFontSize(8.5).setTextColor(...grey).text(note, L + TIME_W, y);
        y += note.length * 4;
      }
      y += 3;
      pdf.setDrawColor(226, 232, 240).setLineWidth(0.2).line(L, y - 2.6, R, y - 2.6);
    }
  });

  const pages = pdf.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    pdf.setPage(i);
    pdf.setFont("helvetica", "normal").setFontSize(8).setTextColor(...grey);
    pdf.text(sum.footer, L, 290);
    pdf.text(`Page ${i} of ${pages}`, R, 290, { align: "right" });
  }
  pdf.save(fileName);
}
