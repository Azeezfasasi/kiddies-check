"use client"
import React, { useEffect, useState } from 'react'
import axios from 'axios';
import { useAuth } from '../../context/AuthContext';
import { GraduationCap, HeartHandshake, Inbox, Mail, NotepadText, Presentation, School, ShieldCheck, Sparkles, Users } from 'lucide-react';
import { SectionHeader, StatTile } from '@/components/dashboard-ui';




export default function DashboardStats({ data = {}, schoolId = null }) {
  const { token } = useAuth();
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(new Date().toISOString());

  // Fetch stats from backend
  useEffect(() => {
    const fetchStats = async () => {
      try {
        setLoading(true);
        setError(null);

        const selectedSchoolId = schoolId || localStorage.getItem("activeSchoolId") || localStorage.getItem("schoolId");
        const response = await axios.get(`/api/dashboard/stats${selectedSchoolId ? `?schoolId=${selectedSchoolId}` : ""}`, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });

        if (response.data.success && response.data.stats) {
          setStats(response.data.stats);
          setLastUpdated(response.data.timestamp || new Date().toISOString());
        }
      } catch (err) {
        console.error('Failed to fetch dashboard stats:', err);
        setError('Failed to load statistics');

        // Fallback to provided data or defaults
        const defaults = {
          users: 0,
          blogs: 0,
          contacts: 0,
          quotes: 0,
          projects: 0,
          requests: 0,
        };
        setStats({ ...defaults, ...data });
      } finally {
        setLoading(false);
      }
    };

    if (token) {
      fetchStats();

      // Refresh stats every 5 minutes
      const interval = setInterval(() => document.visibilityState === "visible" && fetchStats(), 5 * 60 * 1000);
      return () => clearInterval(interval);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, schoolId]);

  // Use provided data if no token, otherwise use fetched stats
  const displayStats = stats || data || {
    totalUsers: 0,
    schoolLeaders: 0,
    learningSpecialists: 0,
    teachers: 0,
    parents: 0,
    admins: 0,
    students: 0,
    blogs: 0,
    contacts: 0,
    requests: 0,
  };

  const items = [
    { key: 'totalUsers', label: 'Total users', value: displayStats.totalUsers, icon: Users, tone: 'navy' },
    { key: 'schoolLeaders', label: 'School leaders', value: displayStats.schoolLeaders, icon: School, tone: 'violet' },
    { key: 'learningSpecialists', label: 'Learning specialists', value: displayStats.learningSpecialists, icon: Sparkles, tone: 'teal' },
    { key: 'teachers', label: 'Teachers', value: displayStats.teachers, icon: Presentation, tone: 'leaf' },
    { key: 'students', label: 'Students', value: displayStats.students, icon: GraduationCap, tone: 'sun' },
    { key: 'parents', label: 'Parents', value: displayStats.parents, icon: HeartHandshake, tone: 'coral' },
    { key: 'admins', label: 'Admins', value: displayStats.admins, icon: ShieldCheck, tone: 'slate' },
    { key: 'blogs', label: 'Published blogs', value: displayStats.blogs, icon: NotepadText, tone: 'navy' },
    { key: 'contacts', label: 'Contact forms', value: displayStats.contacts, icon: Mail, tone: 'teal' },
    { key: 'requests', label: 'Pending requests', value: displayStats.requests, icon: Inbox, tone: 'coral' },
  ] as const;

  return (
    <section aria-labelledby="dashboard-stats" className="mt-8">
      <SectionHeader
        title={<span id="dashboard-stats">Platform overview</span>}
        subtitle={error && !stats ? `${error}. Showing the last known figures.` : 'Accounts and activity across KiddiesCheck'}
        action={lastUpdated ? <p className="text-xs text-slate-500">Updated {new Date(lastUpdated).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</p> : null}
      />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-5">
        {items.map((item, index) => (
          <StatTile key={item.key} index={index} icon={item.icon} label={item.label} value={item.value ?? 0} tone={item.tone} loading={loading && !stats} />
        ))}
      </div>
    </section>
  );
}
