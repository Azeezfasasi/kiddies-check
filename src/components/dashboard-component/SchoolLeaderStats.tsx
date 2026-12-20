"use client";
import React, { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import {
  Users,
  BookOpen,
  GraduationCap,
  Users2,
  PieChart,
  Briefcase,
  AlertCircle,
  Loader2,
  School,
} from "lucide-react";
import { SectionHeader, StatTile } from "@/components/dashboard-ui";
import { cachedFetch } from "@/utils/clientCache";



export default function SchoolLeaderStats() {
  const { user, token } = useAuth();
  const [stats, setStats] = useState(null);
  const [schoolName, setSchoolName] = useState(
    typeof window !== "undefined" ? localStorage.getItem("schoolName") || "" : ""
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const schoolId = typeof window !== "undefined" ? localStorage.getItem("activeSchoolId") || localStorage.getItem("schoolId") : null;

  useEffect(() => {
    if (!schoolId || !token) return;

    const fetchStats = async () => {
      try {
        setLoading(true);
        setError(null);

        const response = await cachedFetch(`/api/school/stats?schoolId=${schoolId}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        if (data.success) {
          setStats(data.stats);
        }
      } catch (err) {
        console.error("Failed to fetch school stats:", err);
        setError("Failed to load statistics");
      } finally {
        setLoading(false);
      }
    };

    const fetchSchoolName = async () => {
      try {
        const response = await cachedFetch(`/api/schools/${schoolId}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await response.json();
        if (data.success && data.school?.name) {
          setSchoolName(data.school.name);
          localStorage.setItem("schoolName", data.school.name);
        }
      } catch (err) {
        console.error("Failed to fetch school name:", err);
      }
    };

    fetchStats();
    fetchSchoolName();
    const interval = setInterval(() => document.visibilityState === "visible" && fetchStats(), 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, [schoolId, token]);

  if (error && !stats) {
    return (
      <div className="mt-6 flex items-center gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-red-700">
        <AlertCircle className="w-5 h-5 shrink-0" />
        <p>{error}</p>
      </div>
    );
  }

  const cardData = [
    { icon: Users, label: "School leaders", value: stats?.schoolLeaders || 0, tone: "navy" },
    { icon: GraduationCap, label: "Teachers", value: stats?.teachers || 0, tone: "violet" },
    { icon: BookOpen, label: "Students", value: stats?.students || 0, tone: "leaf" },
    { icon: Users2, label: "Parents", value: stats?.parents || 0, tone: "coral" },
    { icon: PieChart, label: "Classes", value: stats?.classes || 0, tone: "sun" },
    { icon: Briefcase, label: "Total staff", value: stats?.totalStaff || 0, tone: "teal" },
  ] as const;

  return (
    <section className="mt-8">
      <SectionHeader
        icon={School}
        title="Your school at a glance"
        subtitle={schoolName ? `${schoolName} · people and classes` : "People and classes in your school"}
      />
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-6">
        {cardData.map((card, index) => (
          <StatTile key={card.label} index={index} icon={card.icon} label={card.label} value={card.value} tone={card.tone} loading={loading} />
        ))}
      </div>
    </section>
  );
}
