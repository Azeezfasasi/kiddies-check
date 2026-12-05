"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, CalendarCheck, ChevronDown, FileText, History, Lock } from "lucide-react";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { withFeature } from "@/utils/roles";
import { LoadingBlock, PageHeader } from "@/components/dashboard-ui";
import { BarList, ChartEmpty, Legend, SegmentedBar, STATUS, type Segment } from "@/components/dashboard-component/charts/kit";
import NurseryReportCard from "@/components/dashboard-components/report-cards/NurseryReportCard";
import PrimaryReportCard from "@/components/dashboard-components/report-cards/PrimaryReportCard";
import ScaledPreview from "@/components/dashboard-components/report-cards/ScaledPreview";
import { resolveTypeConfig } from "@/utils/reportCardConfig";
import { signoffForCard } from "@/utils/reportCardSignoff";

type Previous = {
  school: { id: string; name: string; logo: string };
  enrolment: string | null;
  class: string | null;
  from: string | null;
  to: string | null;
  attendance: { present: number; late: number; absent: number };
  subjects: { subject: string; average: number; count: number }[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- report card documents as stored
  reportCards: any[];
};

const day = (d: string | null) => (d ? new Date(d).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—");

/** A transferred student's records from their previous school, read-only. */
export default function StudentHistoryPage() {
  const params = useParams();
  const id = String(params?.id || "");
  const [data, setData] = useState<{ student: { name: string }; previous: Previous[] } | null>(null);
  const [error, setError] = useState("");
  const [openCard, setOpenCard] = useState<string | null>(null);

  useEffect(() => {
    const schoolId = localStorage.getItem("activeSchoolId") || localStorage.getItem("schoolId");
    if (!id || !schoolId) {
      setError("Choose a school first.");
      return;
    }
    fetch(`/api/teacher/students/${id}/previous?schoolId=${schoolId}`)
      .then((r) => r.json())
      .then((d) => (d.success ? setData(d) : setError(d.message || "Couldn't load previous school records")))
      .catch(() => setError("Couldn't load previous school records"));
  }, [id]);

  return (
    <ProtectedRoute allowedRoles={withFeature(["admin", "school-leader", "learning-specialist", "teacher"], "academics", "view")}>
      <div className="mx-auto max-w-5xl">
        <Link href="/dashboard/all-students" className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-kc-navy">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> All students
        </Link>
        <PageHeader
          eyebrow="Students"
          title={data ? `${data.student.name}: previous school records` : "Previous school records"}
          subtitle="What the student's earlier school recorded before they transferred. Read-only: these records belong to that school."
        />

        {error ? (
          <ChartEmpty>{error}</ChartEmpty>
        ) : !data ? (
          <LoadingBlock label="Loading previous school records…" />
        ) : data.previous.length === 0 ? (
          <ChartEmpty>This student didn&apos;t transfer from another school on KiddiesCheck, so there are no previous school records.</ChartEmpty>
        ) : (
          <div className="space-y-6">
            {data.previous.map((p) => {
              const totalAtt = p.attendance.present + p.attendance.late + p.attendance.absent;
              const rate = totalAtt ? Math.round(((p.attendance.present + p.attendance.late) / totalAtt) * 100) : 0;
              const segments: Segment[] = [
                { key: "present", label: "Present", value: p.attendance.present, color: STATUS.good },
                { key: "late", label: "Late", value: p.attendance.late, color: STATUS.warning, textColor: "#0b0b0b" },
                { key: "absent", label: "Absent", value: p.attendance.absent, color: STATUS.critical },
              ];
              return (
                <section key={p.school.id + (p.enrolment || "")} className="relative rounded-2xl border border-slate-200/70 bg-white p-5 shadow-sm sm:p-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                        <History className="h-3.5 w-3.5" aria-hidden="true" /> Previous school
                      </p>
                      <h2 className="mt-1 font-display text-xl font-semibold text-kc-ink">{p.school.name}</h2>
                      <p className="mt-0.5 text-sm text-slate-600">
                        {[p.class, p.enrolment].filter(Boolean).join(" · ")} · {day(p.from)} – {day(p.to)}
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">
                      <Lock className="h-3.5 w-3.5" aria-hidden="true" /> Read-only
                    </span>
                  </div>

                  <div className="mt-6 grid gap-6 lg:grid-cols-2">
                    <div>
                      <h3 className="mb-3 flex items-center gap-1.5 text-sm font-semibold text-slate-700">
                        <CalendarCheck className="h-4 w-4 text-slate-400" aria-hidden="true" /> Attendance
                        {totalAtt > 0 && <span className="ml-auto font-semibold text-kc-ink">{rate}%</span>}
                      </h3>
                      {totalAtt ? (
                        <>
                          <SegmentedBar label="Attendance at previous school" segments={segments} />
                          <Legend items={segments} withCounts />
                        </>
                      ) : (
                        <p className="text-sm text-slate-500">No attendance recorded.</p>
                      )}
                    </div>
                    <div>
                      <h3 className="mb-3 text-sm font-semibold text-slate-700">Average score by subject</h3>
                      {p.subjects.length ? (
                        <BarList
                          showShare={false}
                          unit="%"
                          rows={p.subjects.map((s) => ({ key: s.subject, label: `${s.subject} (${s.count})`, value: s.average }))}
                        />
                      ) : (
                        <p className="text-sm text-slate-500">No scores recorded.</p>
                      )}
                    </div>
                  </div>

                  <div className="mt-6">
                    <h3 className="mb-3 flex items-center gap-1.5 text-sm font-semibold text-slate-700">
                      <FileText className="h-4 w-4 text-slate-400" aria-hidden="true" /> Report cards
                    </h3>
                    {p.reportCards.length === 0 ? (
                      <p className="text-sm text-slate-500">No published report cards.</p>
                    ) : (
                      <ul className="space-y-2">
                        {p.reportCards.map((c) => {
                          const open = openCard === c._id;
                          const cardData = c.cardType === "nursery" ? c.nurseryData : c.cardType === "secondary" ? c.secondaryData : c.primaryData;
                          const config = c.fieldConfig ? resolveTypeConfig(c.cardType, c.fieldConfig) : null;
                          const card = {
                            data: cardData || {},
                            studentName: cardData?.childName || data.student.name,
                            className: c.class?.name || "",
                            teacher: cardData?.teacher || "",
                            term: c.term,
                            academicYear: c.academicYear,
                            schoolName: p.school.name,
                            schoolLogo: p.school.logo,
                            config,
                            signoff: signoffForCard(c, null),
                          };
                          return (
                            <li key={c._id} className="overflow-hidden rounded-xl border border-slate-200">
                              <button
                                type="button"
                                onClick={() => setOpenCard(open ? null : c._id)}
                                aria-expanded={open}
                                className="flex w-full items-center justify-between gap-3 bg-slate-50/70 px-4 py-3 text-left text-sm transition hover:bg-slate-50"
                              >
                                <span>
                                  <span className="font-semibold capitalize text-kc-ink">
                                    {c.term} · {c.academicYear}
                                  </span>
                                  <span className="ml-2 capitalize text-slate-500">{c.cardType}</span>
                                </span>
                                <ChevronDown className={`h-4 w-4 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
                              </button>
                              {open && (
                                <div className="border-t border-slate-200 bg-white p-2">
                                  <ScaledPreview>{c.cardType === "nursery" ? <NurseryReportCard {...card} /> : <PrimaryReportCard {...card} />}</ScaledPreview>
                                </div>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </div>
    </ProtectedRoute>
  );
}
