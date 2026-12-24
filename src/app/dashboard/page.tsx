"use client";
import React from "react";
import dynamic from "next/dynamic";
import { useAuth } from "@/context/AuthContext";
import { useRouter } from "next/navigation";
import SchoolBaseAttendanceChat from "@/components/dashboard-component/SchoolBaseAttendanceChat";
import Link from "next/link";
import { can, hasAllSchoolAccess, isPlatformRole, type Feature } from "@/utils/roles";
import { Activity, ArrowRight } from "lucide-react";
import { SectionHeader } from "@/components/dashboard-ui";
import { PausedFeaturesBanner } from "@/components/dashboard-component/FeatureGate";

// Home-page shortcuts for roles without a school dashboard (media/content managers).
const CONTENT_LINKS = [
  { feature: "blog", href: "/dashboard/manage-blog", label: "Manage Blogs", description: "Write, edit and publish blog posts" },
  { feature: "gallery", href: "/dashboard/all-gallery", label: "Gallery", description: "Upload and organise gallery albums" },
  { feature: "site-content", href: "/dashboard/hero-slider", label: "Homepage Contents", description: "Hero slider, services, testimonials and more" },
  { feature: "site-content", href: "/dashboard/company-overview", label: "About Page Contents", description: "Company overview, milestones and team" },
  { feature: "newsletter", href: "/dashboard/all-newsletters", label: "Newsletters", description: "Compose newsletters and manage subscribers" },
  { feature: "contact-responses", href: "/dashboard/contact-form-responses", label: "Contact Form Responses", description: "Messages sent through the contact form" },
];

const DashboardWelcome = dynamic(() => import("@/components/dashboard-component/DashboardWelcome"), {
  ssr: false,
  loading: () => <div className="h-24 rounded-xl bg-white shadow-sm animate-pulse" />,
});

const ParentDashboard = dynamic(() => import("@/components/dashboard-component/ParentDashboard"), {
  ssr: false,
  loading: () => <div className="mt-6 h-64 rounded-xl bg-white shadow-sm animate-pulse" />,
});

const DashboardStats = dynamic(() => import("@/components/dashboard-component/DashboardStats"), {
  ssr: false,
  loading: () => <div className="mt-6 h-24 rounded-xl bg-white shadow-sm animate-pulse" />,
});

const SchoolLeaderStats = dynamic(() => import("@/components/dashboard-component/SchoolLeaderStats"), {
  ssr: false,
  loading: () => <div className="mt-6 h-24 rounded-xl bg-white shadow-sm animate-pulse" />,
});

const TeacherStats = dynamic(() => import("@/components/dashboard-component/TeacherStats"), {
  ssr: false,
  loading: () => <div className="mt-6 h-24 rounded-xl bg-white shadow-sm animate-pulse" />,
});

const PerformanceChart = dynamic(() => import("@/components/dashboard-component/PerformaceChart"), {
  ssr: false,
  loading: () => <div className="h-80 rounded-xl bg-white shadow-sm animate-pulse" />,
});

const AttendanceChart = dynamic(() => import("@/components/dashboard-component/AttendanceChart"), {
  ssr: false,
  loading: () => <div className="h-80 rounded-xl bg-white shadow-sm animate-pulse" />,
});

const UserChart = dynamic(() => import("@/components/dashboard-component/UserChart"), {
  ssr: false,
  loading: () => <div className="h-80 rounded-xl bg-white shadow-sm animate-pulse" />,
});

const BursarDashboard = dynamic(() => import("@/components/dashboard-component/BursarDashboard"), { ssr: false });
const StarsOfTheWeek = dynamic(() => import("@/components/dashboard-component/StarsOfTheWeek"), { ssr: false });
const SchoolSetupCard = dynamic(() => import("@/components/school-setup/SchoolSetup").then((m) => m.SchoolSetupCard), { ssr: false });
const StaffSignInCard = dynamic(() => import("@/components/dashboard-component/StaffSignInCard"), { ssr: false });
const StaffAttendanceChart = dynamic(() => import("@/components/dashboard-component/StaffAttendanceChart"), {
  ssr: false,
  loading: () => <div className="h-72 animate-pulse rounded-2xl bg-white" />,
});
const TeacherAttendanceActivityChart = dynamic(() => import("@/components/dashboard-component/TeacherAttendanceActivityChart"), {
  ssr: false,
  loading: () => <div className="h-80 rounded-xl bg-white shadow-sm animate-pulse" />,
});

export default function Dashboard() {
  const { isAuthenticated, loading } = useAuth();
  const router = useRouter();
  const { user } = useAuth();
  const [selectedSchoolId, setSelectedSchoolId] = React.useState(null);

  React.useEffect(() => {
    const schoolId = localStorage.getItem("activeSchoolId") || localStorage.getItem("schoolId");
    setSelectedSchoolId(schoolId);
  }, []);

  // Redirect to login if not authenticated
  React.useEffect(() => {
    if (!loading && !isAuthenticated) {
      router.replace("/login");
    }
  }, [isAuthenticated, loading, router]);

  if (loading) {
    return (
      <div className="space-y-6" aria-busy="true">
        <div className="h-40 animate-pulse rounded-3xl bg-kc-navy/10" />
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-2xl bg-white" />
          ))}
        </div>
      </div>
    );
  }
  if (!isAuthenticated) {
    return null;
  }

  const insightsHeading = (
    <SectionHeader icon={Activity} title="Attendance & performance" subtitle="How attendance and learning are trending" />
  );

  return (
    <div className="mx-auto max-w-7xl">
      <DashboardWelcome />
      {["teacher", "school-leader", "learning-specialist", "staff", "bursar"].includes(user?.role ?? "") && (
        <>
          <PausedFeaturesBanner />
          <StaffSignInCard />
          <StarsOfTheWeek />
        </>
      )}
      {/* Admins and KiddiesCheck staff see the stars of the school they've switched to */}
      {(user?.role === "admin" || isPlatformRole(user?.role)) && <StarsOfTheWeek />}

      {user?.role === 'admin' ? (
        <>
          <DashboardStats schoolId={selectedSchoolId} />
          <section className="mt-10 space-y-6">
            {insightsHeading}
            <PerformanceChart schoolId={selectedSchoolId} />
            <AttendanceChart schoolId={selectedSchoolId} />
            <StaffAttendanceChart schoolId={selectedSchoolId} />
            <TeacherAttendanceActivityChart schoolId={selectedSchoolId} />
            <UserChart schoolId={selectedSchoolId} />
          </section>
        </>
      ) : user?.role === 'school-leader' || user?.role === 'learning-specialist' || (isPlatformRole(user?.role) && hasAllSchoolAccess(user?.role)) ? (
        <>
          {(user?.role === 'school-leader' || user?.role === 'learning-specialist') && <SchoolSetupCard />}
          <SchoolLeaderStats />
          <section className="mt-10">
            {insightsHeading}
            <TeacherAttendanceActivityChart />
            <SchoolBaseAttendanceChat />
            {/* Only school leaders can read the staff register; it hides itself for everyone else */}
            <div className="mt-6">
              <StaffAttendanceChart />
            </div>
            <div className="mt-6">
              <PerformanceChart />
            </div>
          </section>
        </>
      ) : user?.role === 'teacher' ? (
        <>
          <TeacherStats />
          <section className="mt-10">
            {insightsHeading}
            <TeacherAttendanceActivityChart />
            <SchoolBaseAttendanceChat />
            <div className="mt-6">
              <PerformanceChart />
            </div>
          </section>
        </>
      ) : user?.role === 'bursar' ? (
        <BursarDashboard />
      ) : user?.role === 'parent' ? (
        <div className="mt-8">
          <StarsOfTheWeek parent />
          <ParentDashboard />
        </div>
      ) : isPlatformRole(user?.role) ? (
        <section className="mt-8">
          <SectionHeader title="Your workspace" subtitle="Jump straight to the content you manage" />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {CONTENT_LINKS.filter((l) => can(user.role, l.feature as Feature)).map((l, i) => (
              <Link
                key={l.href}
                href={l.href}
                className="group rounded-2xl border border-slate-200/70 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-kc-navy/30 hover:shadow-md motion-safe:animate-kc-fade-up"
                style={{ animationDelay: `${i * 60}ms` }}
              >
                <p className="flex items-center justify-between font-semibold text-kc-ink">
                  {l.label}
                  <ArrowRight className="h-4 w-4 text-kc-navy transition-transform group-hover:translate-x-1" aria-hidden="true" />
                </p>
                <p className="mt-1 text-sm text-slate-500">{l.description}</p>
              </Link>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
