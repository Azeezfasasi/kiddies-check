"use client"
import React, { useEffect, useState } from 'react'
import { useAuth } from "@/context/AuthContext";
import { BadgeCheck, CalendarCheck2, ClipboardList, FileText, History, LineChart, Megaphone, MessageSquare, NotepadText, Receipt, School, UserPlus, Users, Baby, Wallet } from 'lucide-react';
import Link from 'next/link';
import { ALL_ROLES, roleLabel, withFeature } from '@/utils/roles';
import { cachedFetch } from '@/utils/clientCache';

const STAFF = ['school-leader', 'learning-specialist', 'teacher'];

// Shortcuts on the welcome banner, in priority order; each role sees its first four
const QUICK_ACTIONS = [
  { href: '/dashboard/manage-registration', label: 'Review registrations', Icon: ClipboardList, roles: withFeature(['admin'], 'registrations') },
  { href: '/dashboard/my-children', label: 'My children', Icon: Baby, roles: ['parent'] },
  { href: '/dashboard/mark-attendance', label: 'Mark attendance', Icon: CalendarCheck2, roles: withFeature(['admin', ...STAFF], 'academics', 'edit') },
  { href: '/dashboard/student-assessments', label: 'Learning data', Icon: LineChart, roles: withFeature(['admin', ...STAFF], 'academics') },
  { href: '/dashboard/manage-schools', label: 'Manage schools', Icon: School, roles: withFeature(['admin'], 'schools') },
  { href: '/dashboard/report-cards/create', label: 'New report card', Icon: FileText, roles: withFeature(['admin', ...STAFF], 'report-cards', 'edit') },
  { href: '/dashboard/invite-member', label: 'Invite members', Icon: UserPlus, roles: withFeature(['school-leader', 'learning-specialist'], 'school-manager', 'edit') },
  { href: '/dashboard/all-users', label: 'All users', Icon: Users, roles: withFeature(['admin'], 'users') },
  { href: '/dashboard/billing', label: 'Student bills', Icon: Wallet, roles: ['bursar'] },
  { href: '/dashboard/billing/fee-setup', label: 'Fee setup', Icon: Receipt, roles: ['bursar'] },
  { href: '/dashboard/billing/payments', label: 'Payment history', Icon: History, roles: ['bursar'] },
  { href: '/dashboard/messages/compose', label: 'New message', Icon: Megaphone, roles: withFeature(['admin', ...STAFF, 'bursar'], 'school-manager', 'edit') },
  { href: '/dashboard/add-blog', label: 'Write a blog post', Icon: NotepadText, roles: withFeature(['admin'], 'blog') },
  { href: '/dashboard/messages', label: 'Messages', Icon: MessageSquare, roles: ALL_ROLES },
];

// Roles that work within a school and see its name in the welcome card
const SCHOOL_NAME_ROLES = ['teacher', 'school-leader', 'learning-specialist', 'parent', 'bursar'];

function getGreeting(date) {
  const hour = date.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

export default function DashboardWelcome() {
  const { user, loading } = useAuth();
  const [now, setNow] = useState(null);
  const [dateStr, setDateStr] = useState("");
  const [timeStr, setTimeStr] = useState("");
  const [greeting, setGreeting] = useState("");
  const [schoolName, setSchoolName] = useState("");


  useEffect(() => {
    function updateTime() {
      const current = new Date();
      setNow(current);
      setGreeting(getGreeting(current));
      setDateStr(new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' }).format(current));
      setTimeStr(new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(current));
    }
    updateTime();
    const t = setInterval(updateTime, 60_000);
    return () => clearInterval(t);
  }, []);

  // School-based roles see the name of the school they're working in
  useEffect(() => {
    if (!SCHOOL_NAME_ROLES.includes(user?.role)) return;

    const cachedName = localStorage.getItem("schoolName");
    if (cachedName) setSchoolName(cachedName);

    const schoolId = localStorage.getItem("activeSchoolId") || localStorage.getItem("schoolId");
    const token = localStorage.getItem("token");
    if (!schoolId || !token) return;

    const loadSchoolName = async () => {
      try {
        const res = await cachedFetch(`/api/schools/${schoolId}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json();
        if (data.success && data.school?.name) {
          setSchoolName(data.school.name);
          localStorage.setItem("schoolName", data.school.name);
        }
      } catch (error) {
        console.error("Failed to load school name", error);
      }
    };

    loadSchoolName();
  }, [user?.role]);

  if (loading || !user) {
    return <section className="h-40 animate-pulse rounded-3xl bg-kc-navy/10" aria-busy="true" />;
  }

  const firstName = user?.firstName || (user?.name ? user.name.split(" ")[0] : "there");
  const actions = QUICK_ACTIONS.filter((a) => a.roles.includes(user.role)).slice(0, 4);

  return (
    <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-kc-ink via-kc-navy to-[#2a4fa8] p-6 text-white shadow-lg shadow-kc-navy/20 sm:p-8 motion-safe:animate-kc-fade-up">
      {/* Decorations */}
      <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-white/10 blur-2xl" />
      <div aria-hidden="true" className="pointer-events-none absolute -bottom-24 right-1/4 h-56 w-56 rounded-full bg-kc-leaf/20 blur-2xl" />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute right-6 top-6 hidden h-20 w-32 opacity-30 sm:block"
        style={{ backgroundImage: "radial-gradient(#f5b83d 1.2px, transparent 1.2px)", backgroundSize: "12px 12px" }}
      />

      <div className="relative">
        <p className="text-sm text-blue-100">{dateStr}{timeStr ? ` · ${timeStr}` : ""}</p>
        <h1 className="mt-1 font-display text-3xl font-semibold tracking-tight sm:text-4xl">
          {greeting}, <span className="text-kc-sun">{firstName}</span>
        </h1>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 font-medium backdrop-blur">
            <BadgeCheck className="h-4 w-4 text-kc-sun" aria-hidden="true" /> {roleLabel(user.role)}
          </span>
          {schoolName && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 font-medium backdrop-blur">
              <School className="h-4 w-4 text-kc-sun" aria-hidden="true" /> {schoolName}
            </span>
          )}
        </div>

        {actions.length > 0 && (
          <div className="mt-6 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:gap-3">
            {actions.map(({ href, label, Icon }, i) => (
              <Link
                key={href}
                href={href}
                className={`group inline-flex items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold transition hover:-translate-y-0.5 sm:justify-start ${
                  i === 0 ? "bg-kc-sun text-kc-ink shadow-md hover:bg-amber-300" : "bg-white/10 text-white ring-1 ring-white/25 hover:bg-white/20"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{label}</span>
              </Link>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
