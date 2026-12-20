"use client";
import React, { useEffect, useState } from "react";
import axios from "axios";
import { useAuth } from "@/context/AuthContext";
import {
  Users,
  BookOpen,
  BarChart3,
  Clock,
  AlertCircle,
  Loader2,
  Zap,
  GraduationCap,
} from "lucide-react";
import { Panel, SectionHeader, StatTile } from "@/components/dashboard-ui";



export default function TeacherStats() {
  const { user, token } = useAuth();
  const [stats, setStats] = useState(null);
  const [classes, setClasses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const schoolId = typeof window !== "undefined" ? localStorage.getItem("activeSchoolId") || localStorage.getItem("schoolId") : null;

  const fetchStats = async () => {
    try {
      setLoading(true);
      setError(null);

      console.log("Fetching teacher stats for schoolId:", schoolId);

      const response = await axios.get(
        `/api/teacher/stats?schoolId=${schoolId}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
          validateStatus: () => true, // Don't throw on any status code
        }
      );

      console.log("Teacher stats response:", response.status, response.data);

      // Handle 401 Unauthorized without triggering logout
      if (response.status === 401) {
        console.warn("TeacherStats: Unauthorized - token may be invalid");
        setError("Session expired. Please refresh the page.");
        setLoading(false);
        return;
      }

      if (response.status !== 200) {
        setError(response.data?.error || `Server error (${response.status})`);
        setLoading(false);
        return;
      }

      if (response.data?.success) {
        setStats(response.data.stats);
        setClasses(response.data.classes || []);
      } else {
        setError(response.data?.error || "Failed to load statistics");
      }
    } catch (err) {
      console.error("Failed to fetch teacher stats:", err);
      const errorMessage = err.message || "Failed to load statistics";
      setError(errorMessage);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // Debug logging
    console.log("TeacherStats debug:", {
      schoolId,
      hasToken: !!token,
      userRole: user?.role,
      userId: user?._id,
    });

    if (!schoolId) {
      console.warn("TeacherStats: No schoolId found in localStorage");
      setError("School information not found. Please refresh the page.");
      setLoading(false);
      return;
    }

    if (!token) {
      console.warn("TeacherStats: No authentication token available");
      setError("Authentication failed. Please log in again.");
      setLoading(false);
      return;
    }

    if (user?.role !== "teacher") {
      console.warn("TeacherStats: User is not a teacher", user?.role);
      setLoading(false);
      return;
    }

    fetchStats();
    const interval = setInterval(() => document.visibilityState === "visible" && fetchStats(), 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, [schoolId, token, user?.role, user?._id]);

  if (error && !stats) {
    return (
      <div className="mt-6 p-4 bg-red-50 border border-red-200 rounded-lg flex items-center justify-between gap-3 text-red-700">
        <div className="flex items-center gap-3">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <p>{error}</p>
        </div>
        <button
          onClick={fetchStats}
          className="px-3 py-1 bg-red-600 text-white rounded hover:bg-red-700 text-sm font-medium"
        >
          Retry
        </button>
      </div>
    );
  }

  const cardData = [
    { icon: Users, label: "My students", value: stats?.totalStudents || 0, tone: "navy", note: "across all classes" },
    { icon: BookOpen, label: "Classes", value: stats?.classesTeaching || 0, tone: "violet", note: "that you teach" },
    { icon: BarChart3, label: "Subjects", value: stats?.subjectsTeaching || 0, tone: "leaf", note: "that you handle" },
    { icon: Zap, label: "Assessments", value: stats?.assessmentsCreated || 0, tone: "coral", note: "recorded so far" },
    { icon: Clock, label: "Assessment rate", value: stats?.assessmentRate ? parseFloat(stats.assessmentRate) : 0, tone: "sun", suffix: "%", decimals: 1, note: "of expected entries" },
  ] as const;

  return (
    <section className="mt-8 space-y-6">
      <div>
        <SectionHeader title="Your teaching at a glance" subtitle="Your classes, students and learning data" />
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5">
          {cardData.map((card, index) => (
            <StatTile
              key={card.label}
              index={index}
              icon={card.icon}
              label={card.label}
              value={card.value}
              tone={card.tone}
              note={card.note}
              suffix={"suffix" in card ? card.suffix : undefined}
              decimals={"decimals" in card ? card.decimals : 0}
              loading={loading}
            />
          ))}
        </div>
      </div>

      <Panel>
        <SectionHeader icon={GraduationCap} title="My classes" subtitle="Classes you teach or are class teacher for" />
        {loading ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-24 animate-pulse rounded-xl bg-slate-100" />
            ))}
          </div>
        ) : classes.length === 0 ? (
          <p className="rounded-xl bg-kc-cream/60 p-4 text-sm text-slate-600">
            You haven&apos;t been assigned to any classes yet. Your school leader can assign you from Class Assignment.
          </p>
        ) : (
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {classes.map((cls, i) => (
              <li
                key={cls._id}
                className="rounded-xl border border-slate-200 p-4 transition hover:-translate-y-0.5 hover:border-kc-navy/30 hover:shadow-md motion-safe:animate-kc-fade-up"
                style={{ animationDelay: `${i * 50}ms` }}
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-semibold text-kc-ink">{cls.name}</h3>
                  {cls.section && <span className="shrink-0 rounded-full bg-kc-sky px-2 py-0.5 text-xs font-medium text-kc-navy">{cls.section}</span>}
                </div>
                <p className="text-sm capitalize text-slate-500">{cls.level}</p>
                <div className="mt-3 flex items-center gap-4 text-sm text-slate-600">
                  <span className="flex items-center gap-1">
                    <Users className="h-3.5 w-3.5" aria-hidden="true" /> {cls.studentCount} student{cls.studentCount === 1 ? "" : "s"}
                  </span>
                  <span className="flex items-center gap-1">
                    <BookOpen className="h-3.5 w-3.5" aria-hidden="true" /> {cls.subjects.length} subject{cls.subjects.length === 1 ? "" : "s"}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </section>
  );
}
