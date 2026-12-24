'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Clock, Download, School, UserCheck, UserPlus, Users } from 'lucide-react';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { withFeature } from '@/utils/roles';
import type { Loose } from '@/types/loose';
import { btn, EmptyState, inputClass, LoadingBlock, PageHeader, SearchInput, StatTile } from '@/components/dashboard-ui';

const SCHOOL_ACCOUNT_ROLES = ['school-leader', 'learning-specialist', 'teacher', 'parent'];

const ROLE_LABELS: Record<string, string> = {
  'school-leader': 'School leaders',
  'learning-specialist': 'Learning specialists',
  teacher: 'Teachers',
  parent: 'Parents',
  staff: 'Other staff',
};
const ROLE_TINT: Record<string, string> = {
  'school-leader': 'bg-kc-sky text-kc-navy',
  'learning-specialist': 'bg-teal-50 text-teal-700',
  teacher: 'bg-violet-50 text-violet-700',
  parent: 'bg-rose-50 text-rose-700',
  staff: 'bg-slate-100 text-slate-700',
};
const STATUS_STYLE: Record<string, string> = {
  active: 'bg-emerald-50 text-emerald-700',
  invited: 'bg-amber-50 text-amber-700',
};

const ROLE_ORDER = Object.keys(ROLE_LABELS);
const roleOrder = (role: string) => (ROLE_ORDER.includes(role) ? ROLE_ORDER.indexOf(role) : ROLE_ORDER.length);
const fullName = (u?: { firstName?: string; lastName?: string } | null) => [u?.firstName, u?.lastName].filter(Boolean).join(' ') || 'Unnamed';
const initials = (u?: { firstName?: string; lastName?: string } | null) => `${u?.firstName?.[0] || ''}${u?.lastName?.[0] || ''}`.toUpperCase() || '?';
// The account role decides what someone can access; fall back to the membership role (e.g. staff)
const roleOf = (m: Loose) => (SCHOOL_ACCOUNT_ROLES.includes(m.user?.role) ? m.user.role : m.role);
const fmtDate = (d?: string) => (d ? new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

export default function SchoolMembersPage() {
  const [schoolId, setSchoolId] = useState('');
  const [noSchool, setNoSchool] = useState(false);
  const [members, setMembers] = useState<Loose[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  // 'invited': invitations not accepted yet (the setup checklist links here with ?status=invited&role=teacher)
  const [statusFilter, setStatusFilter] = useState('all');

  useEffect(() => {
    // Admins who switched schools use activeSchoolId
    const stored = localStorage.getItem('activeSchoolId') || localStorage.getItem('schoolId');
    if (stored) setSchoolId(stored);
    const params = new URLSearchParams(window.location.search);
    if (params.get('status') === 'invited') setStatusFilter('invited');
    if (params.get('role')) setRoleFilter(params.get('role'));
    else {
      setNoSchool(true);
      setLoading(false);
    }
  }, []);

  const load = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    try {
      // Active members and pending invitations come from separate queries
      const results = await Promise.all(
        ['active', 'invited'].map((status) =>
          fetch(`/api/school/invite-member?schoolId=${schoolId}&status=${status}&limit=1000`).then((r) => (r.ok ? r.json() : { data: { members: [] } }))
        )
      );
      // Memberships whose user account was deleted can't be shown, so don't count them either
      setMembers(results.flatMap((r) => r?.data?.members || []).filter((m) => m.user));
    } catch (err) {
      console.error('Error fetching members:', err);
    } finally {
      setLoading(false);
    }
  }, [schoolId]);

  useEffect(() => {
    load();
  }, [load]);

  const stats = useMemo(
    () => ({
      total: members.length,
      active: members.filter((m) => m.status === 'active').length,
      invited: members.filter((m) => m.status === 'invited').length,
    }),
    [members]
  );

  const roles = useMemo(() => Array.from(new Set(members.map(roleOf))).sort((a, b) => roleOrder(a) - roleOrder(b)), [members]);

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const byRole: Record<string, Loose[]> = {};
    members
      .filter((m) => roleFilter === 'all' || roleOf(m) === roleFilter)
      .filter((m) => statusFilter === 'all' || m.status === statusFilter)
      .filter((m) => !q || `${fullName(m.user)} ${m.user.email || ''}`.toLowerCase().includes(q))
      .forEach((m) => {
        (byRole[roleOf(m)] ||= []).push(m);
      });
    Object.values(byRole).forEach((list) => list.sort((a, b) => fullName(a.user).localeCompare(fullName(b.user))));
    return Object.entries(byRole).sort(([a], [b]) => roleOrder(a) - roleOrder(b));
  }, [members, query, roleFilter, statusFilter]);

  const exportMembers = () => {
    const rows = [['Name', 'Email', 'Role', 'Status', 'Joined', 'Last active']];
    members.forEach((m) =>
      rows.push([fullName(m.user), m.user.email || '', ROLE_LABELS[roleOf(m)] || roleOf(m), m.status, fmtDate(m.createdAt), m.user.lastLogin ? fmtDate(m.user.lastLogin) : 'Never'])
    );
    const csv = rows.map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `school-members-${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <ProtectedRoute allowedRoles={withFeature(['admin', 'school-leader', 'learning-specialist'], 'school-manager')}>
      <div className="mx-auto max-w-7xl">
        <PageHeader
          eyebrow="School"
          title="School members"
          subtitle="Everyone who belongs to your school, grouped by role"
          actions={
            noSchool ? null : (
              <>
                <button type="button" onClick={exportMembers} disabled={members.length === 0} className={btn.secondary}>
                  <Download className="h-4 w-4" aria-hidden="true" /> Export CSV
                </button>
                <Link href="/dashboard/invite-member" className={btn.primary}>
                  <UserPlus className="h-4 w-4" aria-hidden="true" /> Invite members
                </Link>
              </>
            )
          }
        />

        {noSchool ? (
          <EmptyState icon={School} title="Choose a school first" text="Pick a school with the school switcher at the top of the page to see its members." />
        ) : loading ? (
          <LoadingBlock label="Loading members…" />
        ) : (
          <>
            <div className="mb-6 grid grid-cols-3 gap-3 sm:gap-4">
              <StatTile icon={Users} label="Members" value={stats.total} tone="navy" index={0} />
              <StatTile icon={UserCheck} label="Active" value={stats.active} tone="leaf" index={1} />
              <StatTile icon={Clock} label="Invitations pending" value={stats.invited} tone={stats.invited ? 'sun' : 'slate'} index={2} />
            </div>

            {members.length === 0 ? (
              <EmptyState
                icon={Users}
                title="No members yet"
                text="Invite your teachers, learning specialists and parents to join your school."
                action={
                  <Link href="/dashboard/invite-member" className={btn.primary}>
                    <UserPlus className="h-4 w-4" aria-hidden="true" /> Invite members
                  </Link>
                }
              />
            ) : (
              <>
                <div className="mb-5 flex flex-col gap-3 lg:flex-row">
                  <SearchInput value={query} onChange={setQuery} placeholder="Search by name or email" label="Search members" />
                  <div className="flex gap-1 overflow-x-auto rounded-xl bg-white p-1 ring-1 ring-slate-200" role="group" aria-label="Filter by role">
                    {['all', ...roles].map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setRoleFilter(r)}
                        aria-pressed={roleFilter === r}
                        className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition ${roleFilter === r ? 'bg-kc-navy text-white' : 'text-slate-600 hover:bg-slate-100'}`}
                      >
                        {r === 'all' ? 'Everyone' : ROLE_LABELS[r] || r}
                      </button>
                    ))}
                  </div>
                  <select aria-label="Filter by status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={`${inputClass} lg:w-52`}>
                    <option value="all">Active and invited</option>
                    <option value="invited">Invitation pending</option>
                    <option value="active">Active</option>
                  </select>
                </div>

                {groups.length === 0 ? (
                  <EmptyState icon={Users} title="No members match" text="Try a different name, email, role or status." />
                ) : (
                  <div className="space-y-5">
                    {groups.map(([role, list]) => (
                      <section key={role} className="overflow-hidden rounded-2xl border border-slate-200/70 bg-white shadow-sm">
                        <h2 className="flex items-center justify-between border-b border-slate-100 bg-slate-50/70 px-5 py-3 font-display text-lg font-semibold text-kc-ink">
                          {ROLE_LABELS[role] || role}
                          <span className={`rounded-full px-2.5 py-0.5 font-sans text-xs font-semibold ${ROLE_TINT[role] || ROLE_TINT.staff}`}>{list.length}</span>
                        </h2>
                        <ul className="divide-y divide-slate-100">
                          {list.map((m) => (
                            <li key={m._id} className="flex flex-wrap items-center gap-3 px-5 py-3 sm:flex-nowrap">
                              <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${ROLE_TINT[role] || ROLE_TINT.staff}`}>{initials(m.user)}</span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate font-medium text-kc-ink">{fullName(m.user)}</span>
                                <span className="block truncate text-xs text-slate-500">{m.user.email}</span>
                              </span>
                              <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${STATUS_STYLE[m.status] || 'bg-slate-100 text-slate-600'}`}>
                                {m.status === 'invited' ? 'Invited' : m.status}
                              </span>
                              <span className="hidden w-28 text-right text-xs text-slate-500 md:block">
                                Joined
                                <span className="block text-slate-700">{fmtDate(m.createdAt)}</span>
                              </span>
                              <span className="hidden w-28 text-right text-xs text-slate-500 md:block">
                                Last active
                                <span className="block text-slate-700">{m.user.lastLogin ? fmtDate(m.user.lastLogin) : 'Never'}</span>
                              </span>
                            </li>
                          ))}
                        </ul>
                      </section>
                    ))}
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>
    </ProtectedRoute>
  );
}
