"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Award, GraduationCap, LineChart } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { BarList, ChartCard, ChartEmpty, DataTable, Delta, Figure, type BarRow } from "./charts/kit";
import { cachedFetch } from "@/utils/clientCache";

/**
 * Grade bands are ordered with a good end and a poor end, so they use a diverging scale:
 * blue for good, red for poor, a neutral grey for the middle. Checked with the data-viz palette
 * validator (adjacent bands stay distinct, including for colour-blind readers); the two light
 * steps are paired with visible labels and values on every row and a table view.
 */
const BANDS = [
  { key: "excellent", match: "Excellent", label: "Excellent (75–100%)", color: "#1b64be" },
  { key: "good", match: "Good", label: "Good (65–74%)", color: "#84b9f3" },
  { key: "average", match: "Average", label: "Average (50–64%)", color: "#7a808a" },
  { key: "below", match: "Below", label: "Below average (40–49%)", color: "#f29b9b" },
  { key: "poor", match: "Poor", label: "Poor (below 40%)", color: "#c62f30" },
];

type Dist = { name: string; value: number }[];
type YearSummary = { year: number; averageScore: number | null; students: number };

const bandCount = (dist: Dist, match: string) =>
  // "Average" must not match "Below Average"
  dist.find((d) => (match === "Average" ? d.name.startsWith("Average") : d.name.includes(match)))?.value || 0;

export default function PerformanceChart({
  schoolId = null,
  currentPerformance = [],
  previousPerformanceData = [],
  title = "Student performance",
}: {
  schoolId?: string | null;
  currentPerformance?: Dist;
  previousPerformanceData?: Dist;
  title?: string;
}) {
  const { token } = useAuth();
  const [current, setCurrent] = useState<Dist>(currentPerformance);
  const [previous, setPrevious] = useState<Dist>(previousPerformanceData);
  const [summary, setSummary] = useState<{ current: YearSummary | null; previous: YearSummary | null }>({ current: null, previous: null });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const sid = schoolId || localStorage.getItem("activeSchoolId") || localStorage.getItem("schoolId");
    if (!token || !sid) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await cachedFetch(`/api/dashboard/performance?schoolId=${sid}`, { headers: { Authorization: `Bearer ${token}` } });
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled) return;
        setCurrent(data.currentPerformance || []);
        setPrevious(data.previousPerformanceData || []);
        setSummary({ current: data.current || null, previous: data.previous || null });
      } catch (error) {
        console.error("Failed to fetch dashboard performance:", error);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [schoolId, token]);

  const rows: BarRow[] = BANDS.map((b) => ({ key: b.key, label: b.label, value: bandCount(current, b.match), color: b.color }));
  const total = rows.reduce((s, r) => s + r.value, 0);
  const prevTotal = previous.reduce((s, r) => s + (r.value || 0), 0);

  const share = (n: number, t: number) => (t > 0 ? Math.round((n / t) * 100) : 0);
  const excellentShare = share(rows[0].value, total);
  const prevExcellentShare = share(bandCount(previous, "Excellent"), prevTotal);
  const needSupport = rows[3].value + rows[4].value;

  const year = summary.current?.year ?? new Date().getFullYear();
  const lastYear = summary.previous?.year ?? year - 1;
  const hasPrevious = prevTotal > 0;
  const average = summary.current?.averageScore;
  const prevAverage = summary.previous?.averageScore;

  const table = (
    <DataTable
      columns={["Grade band", `Students (${year})`, "Share", `Students (${lastYear})`]}
      rows={rows.map((r, i) => [r.label, r.value, `${share(r.value, total)}%`, hasPrevious ? bandCount(previous, BANDS[i].match) : "—"])}
    />
  );

  return (
    <ChartCard
      title={title}
      subtitle={`Assessments recorded in ${year}, grouped by each student's average score`}
      table={total > 0 ? table : undefined}
    >
      {loading ? (
        <div className="h-64 animate-pulse rounded-xl bg-slate-50" aria-label="Loading performance" />
      ) : total === 0 ? (
        <ChartEmpty>
          No assessments recorded in {year} yet. Scores appear here as teachers record them in{" "}
          <Link href="/dashboard/student-assessments" className="font-semibold text-kc-navy underline">
            Student learning data
          </Link>
          .
        </ChartEmpty>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Figure
              emphasis
              icon={LineChart}
              label="Average score"
              value={average ?? "—"}
              suffix={average != null ? "%" : undefined}
              delta={
                hasPrevious && prevAverage != null ? (
                  <Delta value={(average ?? 0) - prevAverage} suffix=" pts" label={`vs ${lastYear}`} />
                ) : undefined
              }
              note={hasPrevious ? undefined : `No ${lastYear} assessments to compare with`}
            />
            <Figure
              icon={Award}
              label="Scoring 75% or more"
              value={excellentShare}
              suffix="%"
              delta={hasPrevious ? <Delta value={excellentShare - prevExcellentShare} suffix=" pts" label={`vs ${lastYear}`} /> : undefined}
              note={`${rows[0].value} of ${total} students`}
            />
            <Figure
              icon={GraduationCap}
              label="Students assessed"
              value={total.toLocaleString()}
              note={hasPrevious ? `${prevTotal.toLocaleString()} in ${lastYear}` : `In ${year}`}
            />
          </div>

          <div className="mt-6">
            <h4 className="mb-3 text-sm font-semibold text-slate-700">Grade distribution</h4>
            <BarList rows={rows} total={total} />
          </div>

          <div className="mt-6 flex flex-col gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-slate-600">
              {needSupport > 0 ? (
                <>
                  <span className="font-semibold text-kc-ink">{needSupport}</span> student{needSupport === 1 ? " is" : "s are"} averaging below 50% (
                  {share(needSupport, total)}%) and may need extra support.
                </>
              ) : (
                "Every assessed student is averaging 50% or more."
              )}
            </p>
            <Link href="/dashboard/student-assessments" className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-kc-navy hover:underline">
              Open learning data <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </>
      )}
    </ChartCard>
  );
}
