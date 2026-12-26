import { money, type PayslipDocument } from "./payroll";

/**
 * Payslips as a PDF, drawn as text with jsPDF (sharp, searchable and small, unlike a screenshot).
 * jsPDF's built-in fonts have no ₦ sign, so amounts read "NGN 190,000.00".
 */

export const pdfMoney = (v: number, minus = false) =>
  `${minus && v > 0 ? "-" : ""}NGN ${money(Math.abs(v)).toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const ROLE: Record<string, string> = { "school-leader": "School leader", "learning-specialist": "Learning specialist", teacher: "Teacher", staff: "Staff", bursar: "Bursar / Accountant" };
export const roleName = (r: string) => ROLE[r] || r;
const day = (ymd: string) => (ymd ? new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : "");

export type Row = [string, string];

/** What a payslip says, in order: used by the PDF and the tests. */
export function payslipSections(d: PayslipDocument) {
  const p = d.payslip;
  const earnings: Row[] = [["Basic pay", pdfMoney(p.basic)], ...p.allowances.map((a): Row => [a.name, pdfMoney(a.amount)]), ...(p.bonuses || []).map((b): Row => [b.name, pdfMoney(b.amount)])];
  if (p.unpaidDeduction > 0) earnings.push([`Unpaid days (${p.unpaidDays})`, pdfMoney(p.unpaidDeduction, true)]);
  const deductions: Row[] = [];
  if (p.pension > 0) deductions.push(["Pension (staff share)", pdfMoney(p.pension)]);
  if (p.nhf > 0) deductions.push(["National Housing Fund", pdfMoney(p.nhf)]);
  if (p.paye > 0) deductions.push(["PAYE income tax", pdfMoney(p.paye)]);
  for (const x of p.otherDeductions) deductions.push([x.name, pdfMoney(x.amount)]);
  for (const x of p.oneOffDeductions || []) deductions.push([x.name, pdfMoney(x.amount)]);
  const details: Row[] = [
    ["Name", d.person.name],
    ["Role", roleName(d.person.role) + (d.person.gradeName ? ` · ${d.person.gradeName}` : "")],
    ["Pay period", d.periodLabel],
    ["Pay date", day(d.payDate)],
  ];
  if (d.bank.accountLast4) details.push(["Paid to", `${d.bank.name || "Bank"} ending ${d.bank.accountLast4}`]);
  if (d.ids.taxIdLast4) details.push(["Tax ID", `ending ${d.ids.taxIdLast4}`]);
  if (d.ids.pensionPinLast4) details.push(["Pension PIN", `ending ${d.ids.pensionPinLast4}${d.ids.pfa ? ` (${d.ids.pfa})` : ""}`]);
  const ytd: Row[] = d.ytd.months
    ? [
        [`Gross pay (${d.ytd.months} month${d.ytd.months === 1 ? "" : "s"})`, pdfMoney(d.ytd.gross)],
        ["PAYE", pdfMoney(d.ytd.paye)],
        ["Pension", pdfMoney(d.ytd.pension)],
        ["Take-home pay", pdfMoney(d.ytd.net)],
      ]
    : [];
  return {
    title: `Payslip: ${d.periodLabel}`,
    details,
    earnings,
    gross: pdfMoney(p.gross),
    deductions,
    totalDeductions: pdfMoney(p.totalDeductions),
    net: pdfMoney(p.net),
    employer: p.employerPension > 0 ? `The school also paid ${pdfMoney(p.employerPension)} into your pension.` : "",
    ytd,
    draft: d.status !== "approved",
  };
}

export const payslipFileName = (docs: PayslipDocument[]) => {
  const clean = (s: string) => s.replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-");
  if (docs.length === 1) return `Payslip-${clean(docs[0].person.name)}-${docs[0].period}.pdf`;
  return `Payslips-${clean(docs[0]?.school.name || "school")}-${docs[0]?.period || ""}.pdf`;
};

/** Builds the PDF (one A4 page per payslip) and starts the download. Browser only. */
export async function downloadPayslipsPdf(docs: PayslipDocument[]) {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  const W = pdf.internal.pageSize.getWidth();
  const L = 18;
  const R = W - 18;
  const navy: [number, number, number] = [27, 42, 94];
  const grey: [number, number, number] = [100, 116, 139];
  const ink: [number, number, number] = [15, 23, 42];

  docs.forEach((d, n) => {
    if (n > 0) pdf.addPage();
    const s = payslipSections(d);
    let y = 20;
    pdf.setFont("helvetica", "bold").setFontSize(16).setTextColor(...navy).text(d.school.name || "School", L, y);
    pdf.setFont("helvetica", "normal").setFontSize(9).setTextColor(...grey);
    const contact = [d.school.location, d.school.phone, d.school.email].filter(Boolean).join(" · ");
    if (contact) pdf.text(pdf.splitTextToSize(contact, R - L - 50), L, (y += 5));
    pdf.setFont("helvetica", "bold").setFontSize(13).setTextColor(...ink).text(s.title, R, 20, { align: "right" });
    if (s.draft) pdf.setFontSize(9).setTextColor(185, 28, 28).text("DRAFT - NOT FINAL", R, 26, { align: "right" });
    y += 6;
    pdf.setDrawColor(...navy).setLineWidth(0.6).line(L, y, R, y);
    y += 8;

    pdf.setFontSize(10);
    for (const [k, v] of s.details) {
      pdf.setFont("helvetica", "normal").setTextColor(...grey).text(k, L, y);
      pdf.setTextColor(...ink).text(v, L + 38, y);
      y += 6;
    }

    const block = (title: string, rows: Row[], totalLabel: string, total: string) => {
      y += 4;
      pdf.setFillColor(238, 242, 255).rect(L, y - 5, R - L, 8, "F");
      pdf.setFont("helvetica", "bold").setFontSize(10).setTextColor(...navy).text(title, L + 2, y);
      y += 8;
      pdf.setFont("helvetica", "normal").setTextColor(...ink);
      for (const [k, v] of rows) {
        pdf.text(pdf.splitTextToSize(k, R - L - 60)[0], L + 2, y);
        pdf.text(v, R - 2, y, { align: "right" });
        y += 6;
      }
      pdf.setDrawColor(203, 213, 225).setLineWidth(0.2).line(L, y - 3, R, y - 3);
      pdf.setFont("helvetica", "bold").text(totalLabel, L + 2, y + 2);
      pdf.text(total, R - 2, y + 2, { align: "right" });
      y += 8;
    };
    block("Earnings", s.earnings, "Gross pay", s.gross);
    block("Deductions", s.deductions.length ? s.deductions : [["None", pdfMoney(0)]], "Total deductions", s.totalDeductions);

    y += 2;
    pdf.setFillColor(...navy).roundedRect(L, y - 6, R - L, 12, 2, 2, "F");
    pdf.setFont("helvetica", "bold").setFontSize(12).setTextColor(255, 255, 255).text("Take-home pay", L + 4, y + 1.5);
    pdf.text(s.net, R - 4, y + 1.5, { align: "right" });
    y += 14;
    pdf.setFont("helvetica", "normal").setFontSize(9).setTextColor(...grey);
    if (s.employer) {
      pdf.text(s.employer, L, y);
      y += 6;
    }
    if (s.ytd.length) {
      y += 2;
      pdf.setFont("helvetica", "bold").setFontSize(10).setTextColor(...navy).text(`Year to date (${d.period.slice(0, 4)})`, L, y);
      y += 6;
      pdf.setFont("helvetica", "normal").setFontSize(9).setTextColor(...ink);
      for (const [k, v] of s.ytd) {
        pdf.text(k, L + 2, y);
        pdf.text(v, R - 2, y, { align: "right" });
        y += 5;
      }
    }
    pdf.setFontSize(8).setTextColor(...grey).text("Prepared with KiddiesCheck. Please keep this payslip for your records.", L, 285);
  });
  pdf.save(payslipFileName(docs));
}
