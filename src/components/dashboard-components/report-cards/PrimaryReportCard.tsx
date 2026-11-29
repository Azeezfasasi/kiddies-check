"use client";

import type { ReactNode } from "react";
import type { Loose } from "@/types/loose";
import { fieldOn, groupOn, type TypeConfig } from "@/utils/reportCardConfig";
import type { ReportCardSignoff } from "@/utils/reportCardSignoff";
import { possessive, ReturnNote, SignatureBlock } from "./HeadTeacherSignoff";

const defaultAttendanceData = [
  { label: "No. of Times School Opened/Activities Held", school: 120, sports: 18, activities: 6 },
  { label: "No. of Times Present", school: 116, sports: 18, activities: 6 },
  { label: "No. of Times Punctual", school: 110, sports: 17, activities: 5 },
];

const defaultConductData = {
  greenNumber: "",
  greenDeed: "",
  redNumber: "",
  redDeed: "",
  comments: "",
  remarks: "",
};

const defaultPhysicalData = {
  heightStart: "-",
  heightEnd: "-",
  weightStart: "-",
  weightEnd: "-",
  illnessDays: "",
  illnessNature: "",
  cleanliness: "",
  cleanlinessRemarks: "",
};

const defaultSubjectPerformance = [
  { subject: "English Language", continuousAssess: 31, testScore: 49, total: 80 },
  { subject: "Mathematics", continuousAssess: 30, testScore: 46, total: 76 },
  { subject: "Verbal Reasoning", continuousAssess: 29, testScore: 45, total: 74 },
  { subject: "Basic Science and Tech.", continuousAssess: 30, testScore: 48, total: 78 },
  { subject: "Vocational Studies", continuousAssess: 28, testScore: 44, total: 72 },
  { subject: "National Value", continuousAssess: 32, testScore: 49, total: 81 },
  { subject: "Nigerian Language", continuousAssess: 29, testScore: 46, total: 75 },
  { subject: "Creative Arts", continuousAssess: 33, testScore: 51, total: 84 },
  { subject: "Physical & Health Educ.", continuousAssess: 30, testScore: 48, total: 78 },
  { subject: "Phonics", continuousAssess: 32, testScore: 50, total: 82 },
  { subject: "Practical Agric.", continuousAssess: 28, testScore: 43, total: 71 },
  { subject: "Home Economics", continuousAssess: 30, testScore: 46, total: 76 },
  { subject: "French", continuousAssess: 27, testScore: 43, total: 70 },
  { subject: "Music", continuousAssess: 32, testScore: 50, total: 82 },
  { subject: "Computer Studies", continuousAssess: 30, testScore: 48, total: 78 },
  { subject: "Writing", continuousAssess: 34, testScore: 52, total: 86 },
];

const defaultSportsData = {
  level: "",
  comments: "",
};

const defaultClubData = [
  { organization: "School Debate Club", office: "Member", contribution: "Participated in weekly discussions and presented ideas confidently." },
  { organization: "Science Club", office: "Assistant Prefect", contribution: "Supported group experiments and helped tidy the lab after practicals." },
];

/**
 * A column heading turned on its side, reading bottom to top from the bottom of its cell.
 * The text is rotated with a transform (html2canvas keeps those in the PDF; it doesn't
 * support writing-mode), so it takes no layout space: the header row is sized to the
 * longest label instead. Labels too long even for the tallest row are shortened in code;
 * CSS clipping (overflow/ellipsis) is avoided because html2canvas clips rotated text wrongly.
 */
function VerticalLabel({ children, maxLength, className = "" }: { children: ReactNode; maxLength: number; className?: string }) {
  const maxChars = Math.floor(maxLength / 5.4);
  const label = typeof children === "string" && children.length > maxChars ? `${children.slice(0, maxChars - 1).trimEnd()}…` : children;
  return (
    <div className="absolute bottom-2 left-1/2 h-0 w-0">
      <span className={`absolute bottom-0 left-0 block origin-bottom-left translate-x-[0.6em] -rotate-90 whitespace-nowrap text-left leading-tight tracking-tight ${className}`}>
        {label}
      </span>
    </div>
  );
}

function toNumber(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

interface PrimaryReportCardProps {
  data?: Loose;
  studentName?: string;
  className?: string;
  teacher?: string;
  term?: string;
  academicYear?: string;
  date?: string;
  schoolName?: string;
  logo?: string;
  schoolLogo?: string;
  /** Which sections/fields to show (the card's fieldConfig, or the school's settings). Everything when omitted. */
  config?: TypeConfig | null;
  /** The head teacher's printed sign-off. Without it the card keeps blank lines to sign by hand. */
  signoff?: ReportCardSignoff | null;
}

export default function PrimaryReportCard({ data = {}, studentName = "", className = "", teacher = "", term = "", academicYear = "", date = "", schoolName = "", logo = "", schoolLogo = "", config = null, signoff = null }: PrimaryReportCardProps) {
  const on = (group: string, field?: string) => (field ? fieldOn(config, group, field) : groupOn(config, group));

  const childInfo = {
    name: data.childName || studentName || "",
    className: data.className || className || "",
    teacher: data.teacher || teacher || "",
    year: data.academicYear || academicYear || "",
    date: data.date || date || new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }),
    term: data.term || term || "",
    schoolName: data.schoolName || schoolName || "",
    schoolLogo: data.schoolLogo || schoolLogo || "",
  };

  const attendanceRows = (Array.isArray(data.attendance) && data.attendance.length ? data.attendance : defaultAttendanceData).filter(
    (_, index) => on("attendance", `row${index}`)
  );
  const attendanceColumns = [
    { key: "school", label: "School" },
    { key: "sports", label: "Sports" },
    { key: "activities", label: "Other Organized Activities" },
  ].filter((c) => on("attendance", c.key));

  const conductData = {
    greenNumber: data.conduct?.greenNumber ?? defaultConductData.greenNumber,
    greenDeed: data.conduct?.greenDeed ?? defaultConductData.greenDeed,
    redNumber: data.conduct?.redNumber ?? defaultConductData.redNumber,
    redDeed: data.conduct?.redDeed ?? defaultConductData.redDeed,
    comments: data.conduct?.comments ?? defaultConductData.comments,
    remarks: data.conduct?.remarks ?? defaultConductData.remarks,
  };
  const conductNumber = on("conduct", "greenNumber") || on("conduct", "redNumber");
  const conductDeed = on("conduct", "greenDeed") || on("conduct", "redDeed");
  const conductLeft = conductNumber || conductDeed;
  const conductRight = on("conduct", "comments") || on("conduct", "remarks");

  const physicalData = {
    heightStart: data.physical?.heightStart ?? defaultPhysicalData.heightStart,
    heightEnd: data.physical?.heightEnd ?? defaultPhysicalData.heightEnd,
    weightStart: data.physical?.weightStart ?? defaultPhysicalData.weightStart,
    weightEnd: data.physical?.weightEnd ?? defaultPhysicalData.weightEnd,
    illnessDays: data.physical?.illnessDays ?? defaultPhysicalData.illnessDays,
    illnessNature: data.physical?.illnessNature ?? defaultPhysicalData.illnessNature,
    cleanliness: data.physical?.cleanliness ?? defaultPhysicalData.cleanliness,
    cleanlinessRemarks: data.physical?.cleanlinessRemarks ?? defaultPhysicalData.cleanlinessRemarks,
  };
  const showHeight = on("physical", "height");
  const showWeight = on("physical", "weight");
  const showIllnessDays = on("physical", "illnessDays");
  const showIllnessNature = on("physical", "illnessNature");
  const physicalColumns = (showHeight ? 2 : 0) + (showWeight ? 2 : 0) + (showIllnessDays ? 1 : 0) + (showIllnessNature ? 1 : 0);
  const showCleanliness = on("physical", "cleanliness");
  const showCleanlinessRemarks = on("physical", "cleanlinessRemarks");
  const cleanlinessSpan = Math.max(1, physicalColumns);

  const subjectPerformance = Array.isArray(data.subjects) && data.subjects.length ? data.subjects : defaultSubjectPerformance;
  const subjectsCount = subjectPerformance.length || 1;
  // Tall enough for the longest subject name on its side (about 5.4px per character at 10px)
  const longestSubject = Math.max(14, ...subjectPerformance.map((s) => String(s.subject || "").length));
  const headerHeight = Math.min(280, Math.max(140, Math.round(longestSubject * 5.4 + 28)));

  const averagePercent = (key, max) => {
    const sum = subjectPerformance.reduce((s, item) => s + toNumber(item[key]), 0);
    const avg = subjectsCount ? sum / subjectsCount : 0;
    if (!Number.isFinite(avg)) return "0%";
    const pct = max ? (avg / max) * 100 : avg;
    return `${Math.round(pct * 100) / 100}%`;
  };
  const sportsData = {
    level: data.sports?.level ?? defaultSportsData.level,
    comments: data.sports?.comments ?? defaultSportsData.comments,
  };

  const clubData = Array.isArray(data.clubs) && data.clubs.length ? data.clubs : defaultClubData;

  // Number the sections that are shown: 1, 2, 3... with no gaps
  const sectionOrder = ["attendance", "conduct", "physical", "subjects", "sports", "clubs"].filter((g) => on(g));
  const num = (group: string) => sectionOrder.indexOf(group) + 1;

  const subjectRows = [
    { key: "continuousAssess", label: "Cont. Assess. Scores", max: 40, show: on("subjects", "continuousAssess"), className: "font-bold" },
    { key: "testScore", label: "Sum. Test Scores (If any)", max: 60, show: on("subjects", "testScore"), className: "font-bold italic text-[11px]" },
  ].filter((r) => r.show);

  return (
    <div className="mx-auto my-4 max-w-[850px] border border-gray-300 bg-white p-6 font-serif text-xs text-black shadow-lg print:my-0 print:p-4 print:shadow-none">
      <div className="mb-4 flex items-center justify-between border-b border-gray-300 pb-3">
        <div className="flex items-center gap-3">
          {schoolLogo ? (
            <img src={schoolLogo} alt="School logo" className="h-12 w-12 rounded-full border border-gray-300 object-cover" />
          ) : (
            <div className="flex h-12 w-12 items-center justify-center rounded-full border border-gray-300 bg-gray-100 text-sm font-semibold uppercase text-gray-700">
              {schoolName ? schoolName.slice(0, 2) : "SC"}
            </div>
          )}
          <div>
            <div className="text-sm font-black uppercase tracking-wide text-gray-900">{schoolName || "School Name"}</div>
            <div className="text-[10px] uppercase tracking-wide text-gray-600">Report Card</div>
          </div>
        </div>
        <div className="text-right text-[10px] text-gray-600">
          <div className="font-semibold uppercase">{childInfo.term || "Term"}</div>
          <div>{childInfo.year || "Academic Year"}</div>
        </div>
      </div>

      <div className="space-y-0.5 text-center font-bold uppercase tracking-wide">
        <h1 className="text-base">{childInfo.term}</h1>
      </div>

      <div className="mt-3 flex items-center justify-between text-[11px] font-semibold">
        <span>Name of Child: {childInfo.name}</span>
        <span>Class: {childInfo.className}</span>
      </div>
      {on("details", "teacher") && <div className="mt-1 text-[11px] font-semibold">Teacher / Observer: {childInfo.teacher}</div>}

      <div className="mt-4 flex justify-between font-bold">
        <div>YEAR: {childInfo.year}</div>
        <div>DATE: {childInfo.date}</div>
      </div>

      {on("attendance") && attendanceRows.length > 0 && attendanceColumns.length > 0 && (
        <>
          <div className="mt-4 space-y-0.5 text-center font-bold uppercase tracking-wide">
            <h2>{num("attendance")}. Attendance</h2>
            <p className="text-[11px] font-normal lowercase italic">(Regularity & Punctuality)</p>
          </div>
          <table className="mt-2 w-full border-collapse border-2 border-black text-center font-semibold">
            <thead>
              <tr className="border-b-2 border-black">
                <th className="w-1/2 border-r-2 border-black"></th>
                {attendanceColumns.map((c, i) => (
                  <th
                    key={c.key}
                    className={`p-1 ${i < attendanceColumns.length - 1 ? "border-r border-black" : ""} ${c.key === "activities" ? "text-[10px] leading-tight" : ""}`}
                  >
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {attendanceRows.map((row, rowIndex) => (
                <tr key={`${row.label}-${rowIndex}`} className="h-7 border-b border-black last:border-b-0">
                  <td className="border-r-2 border-black px-2 text-left">{row.label}</td>
                  {attendanceColumns.map((c, i) => (
                    <td key={c.key} className={i < attendanceColumns.length - 1 ? "border-r border-black" : ""}>
                      {row[c.key]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {on("conduct") && (conductLeft || conductRight) && (
        <div className="mt-4 border-2 border-black">
          <div className={`grid ${conductLeft && conductRight ? "grid-cols-2" : "grid-cols-1"} border-b-2 border-black bg-gray-50 text-center font-bold`}>
            {conductLeft && (
              <div className={`p-1 uppercase ${conductRight ? "border-r-2 border-black" : ""}`}>Special Reports During the Half-Term</div>
            )}
            <div className="p-1 uppercase">{num("conduct")}. Conduct</div>
          </div>

          <div className={`grid ${conductLeft && conductRight ? "grid-cols-2" : "grid-cols-1"}`}>
            {conductLeft && (
              <div className={`flex flex-col ${conductRight ? "border-r-2 border-black" : ""}`}>
                <div className="grid grid-cols-4 border-b border-black text-center font-bold">
                  <div className="border-r p-0.5"></div>
                  {conductNumber && <div className="border-r p-0.5">Number</div>}
                  {conductDeed && <div className={`${conductNumber ? "col-span-2" : "col-span-3"} p-0.5`}>Deed</div>}
                </div>
                {[
                  { key: "green", label: "GREEN (Exemplary)", tone: "text-green-700 bg-green-50/50", number: conductData.greenNumber, deed: conductData.greenDeed },
                  { key: "red", label: "RED (Bad Conduct)", tone: "text-red-700 bg-red-50/50", number: conductData.redNumber, deed: conductData.redDeed },
                ]
                  .filter((r) => on("conduct", `${r.key}Number`) || on("conduct", `${r.key}Deed`))
                  .map((r, i, list) => (
                    <div key={r.key} className={`grid min-h-7 grid-cols-4 ${i < list.length - 1 ? "border-b border-black" : ""}`}>
                      <div className={`border-r p-1 text-[10px] font-bold ${r.tone}`}>{r.label}</div>
                      {conductNumber && <div className="border-r px-2 py-1 text-center">{on("conduct", `${r.key}Number`) ? r.number : ""}</div>}
                      {conductDeed && (
                        <div className={`${conductNumber ? "col-span-2" : "col-span-3"} px-2 py-1 text-left`}>
                          {on("conduct", `${r.key}Deed`) ? r.deed : ""}
                        </div>
                      )}
                    </div>
                  ))}
              </div>
            )}

            {conductRight && (
              <div className="flex flex-col justify-between gap-3 p-2">
                {on("conduct", "comments") && (
                  <div className="leading-relaxed">
                    <div>Comments: {conductData.comments}</div>
                    <div className="mt-3 w-full border-b border-dotted border-black"></div>
                    <div className="mt-3 w-full border-b border-dotted border-black"></div>
                  </div>
                )}
                {on("conduct", "remarks") && <div className="font-bold">Remarks: {conductData.remarks}</div>}
              </div>
            )}
          </div>
        </div>
      )}

      {on("physical") && (physicalColumns > 0 || showCleanliness || showCleanlinessRemarks) && (
        <div className="mt-4">
          <div className="border-x-2 border-t-2 border-black bg-gray-50 p-1 text-center font-bold uppercase">
            {num("physical")}. PHYSICAL DEVELOPMENT, HEALTH AND CLEANLINESS
          </div>
          <table className="w-full border-collapse border-2 border-black text-center font-semibold">
            {physicalColumns > 0 && (
              <thead>
                <tr className="border-b border-black">
                  {showHeight && <th colSpan={2} className="border-r-2 border-black p-1 uppercase">Height</th>}
                  {showWeight && <th colSpan={2} className="border-r-2 border-black p-1 uppercase">Weight</th>}
                  {showIllnessDays && (
                    <th rowSpan={showHeight || showWeight ? 2 : 1} className="border-r border-black p-1 text-[10px] leading-tight">
                      No of Days Absent Due to Illness
                    </th>
                  )}
                  {showIllnessNature && (
                    <th rowSpan={showHeight || showWeight ? 2 : 1} className="p-1 text-[10px] uppercase">Nature of illness</th>
                  )}
                </tr>
                {(showHeight || showWeight) && (
                  <tr className="border-b-2 border-black text-[10px]">
                    {showHeight && (
                      <>
                        <th className="border-r p-1">Beginning of Term</th>
                        <th className="border-r-2 border-black p-1">End of Term</th>
                      </>
                    )}
                    {showWeight && (
                      <>
                        <th className="border-r p-1">Beginning of Term</th>
                        <th className="border-r-2 border-black p-1">End of Term</th>
                      </>
                    )}
                  </tr>
                )}
              </thead>
            )}
            <tbody>
              {physicalColumns > 0 && (
                <tr className="h-6 border-b border-black font-normal text-gray-500">
                  {showHeight && (
                    <>
                      <td className="border-r">{physicalData.heightStart}</td>
                      <td className="border-r-2 border-black">{physicalData.heightEnd}</td>
                    </>
                  )}
                  {showWeight && (
                    <>
                      <td className="border-r">{physicalData.weightStart}</td>
                      <td className="border-r-2 border-black">{physicalData.weightEnd}</td>
                    </>
                  )}
                  {showIllnessDays && <td className="border-r border-black">{physicalData.illnessDays}</td>}
                  {showIllnessNature && <td>{physicalData.illnessNature}</td>}
                </tr>
              )}
              {(showCleanliness || showCleanlinessRemarks) && (
                <tr className="h-8">
                  {showCleanliness && (
                    <td
                      colSpan={showCleanlinessRemarks ? Math.ceil(cleanlinessSpan / 2) : cleanlinessSpan}
                      className={`px-2 text-left font-bold ${showCleanlinessRemarks ? "border-r border-black" : ""}`}
                    >
                      Cleanliness Rating: {physicalData.cleanliness}
                    </td>
                  )}
                  {showCleanlinessRemarks && (
                    <td colSpan={showCleanliness ? Math.max(1, Math.floor(cleanlinessSpan / 2)) : cleanlinessSpan} className="px-2 text-left font-bold">
                      Remarks: {physicalData.cleanlinessRemarks}
                    </td>
                  )}
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {on("subjects") && (
        <div className="mt-4">
          <div className="border-x-2 border-t-2 border-black bg-gray-50 p-1 text-center font-bold uppercase">
            {num("subjects")}. PERFORMANCE IN SUBJECTS
          </div>
          <table className="w-full border-collapse border-2 border-black text-center font-semibold">
            <thead>
              <tr className="border-b-2 border-black" style={{ height: headerHeight }}>
                <th className="w-32 border-r-2 border-black"></th>
                <th className="relative w-8 min-w-[2rem] border-r border-black">
                  <VerticalLabel maxLength={headerHeight - 16} className="text-[13px] font-bold">
                    Max Obtainable
                  </VerticalLabel>
                </th>
                {subjectPerformance.map((subject, idx) => (
                  <th key={`${subject.subject || "subject"}-${idx}`} className="relative min-w-[1.4rem] border-r border-black" title={subject.subject}>
                    <VerticalLabel maxLength={headerHeight - 16} className="text-[10px] font-medium">
                      {subject.subject}
                    </VerticalLabel>
                  </th>
                ))}
                <th className="relative w-10 min-w-[2.5rem]">
                  <VerticalLabel maxLength={headerHeight - 16} className="text-[13px] font-bold">
                    Total
                  </VerticalLabel>
                </th>
              </tr>
            </thead>
            <tbody>
              {subjectRows.map((row) => (
                <tr key={row.key} className="h-7 border-b border-black text-left">
                  <td className={`border-r-2 border-black px-2 ${row.className}`}>{row.label}</td>
                  <td className="border-r border-black text-center font-bold">{row.max}</td>
                  {subjectPerformance.map((subject, index) => (
                    <td key={`${row.key}-${index}`} className="border-r border-black text-center">
                      {subject[row.key]}
                    </td>
                  ))}
                  <td className="text-center font-bold">{averagePercent(row.key, row.max)}</td>
                </tr>
              ))}
              <tr className="h-7 bg-gray-50/50 text-left">
                <td className="border-r-2 border-black px-2 font-bold">Total (Weighted Average)</td>
                <td className="border-r border-black text-center font-bold">100</td>
                {subjectPerformance.map((subject, index) => (
                  <td key={`total-${index}`} className="border-r border-black text-center">
                    {subject.total}
                  </td>
                ))}
                <td className="text-center font-bold">{averagePercent("total", 100)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {on("sports") && (on("sports", "level") || on("sports", "comments")) && (
        <div className="mt-4">
          <div className="border-x-2 border-t-2 border-black bg-gray-50 p-0.5 text-center font-bold uppercase">
            {num("sports")}. SPORTS
          </div>
          <table className="w-full border-collapse border-2 border-black text-center font-semibold">
            {on("sports", "level") && (
              <thead>
                <tr className="border-b border-black">
                  <th className="w-1/5 border-r-2 border-black p-1 px-2 text-left">Events</th>
                  <th className="w-1/5 border-r border-black p-1">Ball Games</th>
                  <th className="w-1/5 border-r border-black p-1">Track</th>
                  <th className="w-1/5 border-r border-black p-1">Jumps</th>
                  <th className="w-1/5 border-r border-black p-1">Throws</th>
                  <th className="w-1/5 p-1">Swimming</th>
                </tr>
              </thead>
            )}
            <tbody>
              {on("sports", "level") && (
                <tr className={`h-7 text-left ${on("sports", "comments") ? "border-b border-black" : ""}`}>
                  <td className="border-r-2 border-black px-2 font-bold">Level Attained</td>
                  <td className="border-r border-black"></td>
                  <td className="border-r border-black"></td>
                  <td className="border-r border-black"></td>
                  <td className="border-r border-black"></td>
                  <td>{sportsData.level}</td>
                </tr>
              )}
              {on("sports", "comments") && (
                <tr className="h-10 text-left">
                  <td colSpan={6} className="px-2 pt-1 align-top font-bold">
                    Comments: {sportsData.comments}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {on("clubs") && (
        <div className="mt-4">
          <div className="border-x-2 border-t-2 border-black bg-gray-50 p-0.5 text-center font-bold uppercase">
            {num("clubs")}. CLUBS, YOUTH, ORGANIZATIONS ETC.
          </div>
          <table className="w-full border-collapse border-2 border-black text-center font-semibold">
            <thead>
              <tr className="border-b border-black">
                <th className="w-1/4 border-r-2 border-black p-1 uppercase">Organization</th>
                <th className="w-1/4 border-r-2 border-black p-1 uppercase">Office Held</th>
                <th className="w-1/2 p-1 uppercase">Significant Contributions</th>
              </tr>
            </thead>
            <tbody>
              {clubData.map((row, index) => (
                <tr key={`${row.organization}-${index}`} className={`h-7 ${index === clubData.length - 1 ? "" : "border-b border-black"}`}>
                  <td className="border-r-2 border-black">{row.organization}</td>
                  <td className="border-r-2 border-black">{row.office}</td>
                  <td>{row.contribution}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {on("signatures") && (
        <div className="mt-6 space-y-5 font-bold">
          {on("signatures", "classTeacher") && (
            <div>
              <p>Class Teacher&apos;s Comments............................................................................................................................................</p>
              <div className="mt-3.5 w-full border-b border-dotted border-black"></div>
              <div className="mt-2 flex justify-end">
                <span>Signature..........................................................................</span>
              </div>
            </div>
          )}

          {on("signatures", "headTeacher") &&
            (signoff ? (
              <div>
                {signoff.comment ? (
                  <p>
                    {possessive(signoff.title)} Comments: <span className="font-medium italic">{signoff.comment}</span>
                  </p>
                ) : (
                  <>
                    <p>{possessive(signoff.title)} Comments................................................................................................................................................</p>
                    <div className="mt-3.5 w-full border-b border-dotted border-black"></div>
                  </>
                )}
                <div className="mt-3 flex justify-end">
                  <SignatureBlock signoff={signoff} />
                </div>
              </div>
            ) : (
              <div>
                <p>Headmasters Comments................................................................................................................................................</p>
                <div className="mt-3.5 w-full border-b border-dotted border-black"></div>
                <div className="mt-2 flex justify-end">
                  <span>Signature & Date/School Stamp........................................................</span>
                </div>
              </div>
            ))}

          {on("signatures", "parent") && (
            <div className="flex items-end justify-between pt-2">
              <div className="w-1/2">Parent&apos;s Name..........................................................................
              </div>
              <div className="w-1/2 text-right">Signature..........................................................................
              </div>
            </div>
          )}

          {on("signatures", "returnNote") && signoff?.nextTermBegins ? (
            <div className="pt-1">
              <ReturnNote signoff={signoff} />
            </div>
          ) : on("signatures", "returnNote") && (
            <div className="space-y-1 pt-1 text-[11px] font-medium italic">
              <p>Please return this card to the school on..........................................................................................................................</p>
              <p className="text-right">.........................................................................................................when next term begins</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
