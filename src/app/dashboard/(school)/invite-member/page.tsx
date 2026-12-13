'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Check, Edit2, Loader2, LockOpen, Mail, School, Send, Trash2, UserPlus, Users, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { withFeature } from '@/utils/roles';
import { btn, ConfirmDialog, EmptyState, inputClass, PageHeader, Pager, SearchInput } from '@/components/dashboard-ui';

const MEMBER_ROLES = [
  { value: 'teacher', label: 'Teacher', color: 'bg-violet-50 text-violet-700' },
  { value: 'parent', label: 'Parent', color: 'bg-rose-50 text-rose-700' },
  { value: 'learning-specialist', label: 'Learning specialist', color: 'bg-teal-50 text-teal-700' },
  { value: 'school-leader', label: 'School leader', color: 'bg-kc-sky text-kc-navy' },
  { value: 'bursar', label: 'Bursar / Accountant', color: 'bg-amber-50 text-amber-800' },
];
const roleMeta = (role: string) => MEMBER_ROLES.find((r) => r.value === role) || { value: role, label: role, color: 'bg-slate-100 text-slate-700' };

const TABS = [
  { value: 'active', label: 'Active' },
  { value: 'invited', label: 'Invited' },
  { value: 'inactive', label: 'Inactive' },
];
const PAGE_SIZE = 12;

const displayName = (m) => [m.user?.firstName, m.user?.lastName].filter(Boolean).join(' ') || m.user?.email || 'Unnamed member';
const initials = (m) => `${m.user?.firstName?.[0] || ''}${m.user?.lastName?.[0] || ''}`.toUpperCase() || (m.user?.email?.[0] || '?').toUpperCase();
// Locked out after too many wrong passwords (lockUntil still in the future)
const lockedUntil = (m) => (m.user?.lockUntil && new Date(m.user.lockUntil) > new Date() ? new Date(m.user.lockUntil) : null);

export default function InviteMemberPage() {
  const [schoolId, setSchoolId] = useState('');
  const [noSchool, setNoSchool] = useState(false);
  const [formData, setFormData] = useState({ email: '', firstName: '', lastName: '', role: 'teacher' });
  const [formError, setFormError] = useState('');
  const [sending, setSending] = useState(false);
  const [members, setMembers] = useState([]);
  const [loadingMembers, setLoadingMembers] = useState(true);
  const [filterStatus, setFilterStatus] = useState('active');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<{ id: string; role: string } | null>(null);
  const [busyId, setBusyId] = useState('');
  const [removeTarget, setRemoveTarget] = useState(null);

  useEffect(() => {
    // Admins who switched schools use activeSchoolId
    const stored = localStorage.getItem('activeSchoolId') || localStorage.getItem('schoolId');
    if (stored) setSchoolId(stored);
    else {
      setNoSchool(true);
      setLoadingMembers(false);
    }
  }, []);

  const fetchMembers = useCallback(async () => {
    if (!schoolId) return;
    setLoadingMembers(true);
    try {
      // The API pages 10 at a time by default, so ask for everyone and page on the client
      const response = await fetch(`/api/school/invite-member?schoolId=${schoolId}&status=${filterStatus}&limit=1000`);
      if (!response.ok) throw new Error();
      const data = await response.json();
      setMembers((data.data?.members || []).filter((m) => m.user));
    } catch {
      toast.error('Failed to load members');
    } finally {
      setLoadingMembers(false);
    }
  }, [schoolId, filterStatus]);

  useEffect(() => {
    fetchMembers();
  }, [fetchMembers]);
  useEffect(() => setPage(1), [filterStatus, query]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? members.filter((m) => `${displayName(m)} ${m.user?.email || ''} ${roleMeta(m.role).label}`.toLowerCase().includes(q)) : members;
  }, [members, query]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const visible = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError('');
    const email = formData.email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setFormError('Enter a valid email address');
      return;
    }
    setSending(true);
    try {
      const response = await fetch('/api/school/invite-member', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ schoolId, email, firstName: formData.firstName.trim(), lastName: formData.lastName.trim(), role: formData.role, permissions: [] }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Failed to invite member');
      toast.success(data.message || 'Invitation sent');
      setFormData({ email: '', firstName: '', lastName: '', role: formData.role });
      fetchMembers();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to invite member');
    } finally {
      setSending(false);
    }
  };

  const memberAction = async (member, url: string, init: RequestInit, ok: string, fallbackError: string) => {
    setBusyId(member._id);
    try {
      const response = await fetch(url, init);
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || fallbackError);
      // Role changes can carry an explanation (e.g. the account role was synced too)
      if (data.message && data.message !== 'Member updated successfully' && init.method === 'PUT') toast(data.message, { icon: 'ℹ️', duration: 6000 });
      else toast.success(data.message && init.method !== 'PUT' ? data.message : ok);
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : fallbackError);
      return false;
    } finally {
      setBusyId('');
    }
  };

  const saveRole = async (member) => {
    if (!editing || editing.role === member.role) return setEditing(null);
    const done = await memberAction(
      member,
      `/api/school/members/${member._id}`,
      { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role: editing.role }) },
      'Role updated',
      'Failed to update role'
    );
    if (done) {
      setEditing(null);
      fetchMembers();
    }
  };

  const removeMember = async () => {
    if (!removeTarget) return;
    const done = await memberAction(removeTarget, `/api/school/members/${removeTarget._id}`, { method: 'DELETE' }, 'Member removed', 'Failed to remove member');
    if (done) {
      setRemoveTarget(null);
      fetchMembers();
    }
  };

  const Field = ({ label, name, type = 'text', placeholder, optional = false }: { label: string; name: 'email' | 'firstName' | 'lastName'; type?: string; placeholder: string; optional?: boolean }) => (
    <div>
      <label htmlFor={`invite-${name}`} className="mb-1.5 block text-sm font-medium text-slate-700">
        {label} {optional && <span className="font-normal text-slate-400">(optional)</span>}
      </label>
      <input
        id={`invite-${name}`}
        type={type}
        value={formData[name]}
        onChange={(e) => setFormData((f) => ({ ...f, [name]: e.target.value }))}
        placeholder={placeholder}
        disabled={sending}
        className={inputClass}
      />
    </div>
  );

  return (
    <ProtectedRoute allowedRoles={withFeature(['admin', 'school-leader', 'learning-specialist'], 'school-manager')}>
      <div className="mx-auto max-w-7xl">
        <PageHeader eyebrow="School" title="Invite & manage members" subtitle="Invite teachers, parents and staff, and manage their roles and access" />

        {noSchool ? (
          <EmptyState
            icon={School}
            title="Choose a school first"
            text="Pick a school with the school switcher at the top of the page. If you can't, ask an administrator to link your account to your school."
            action={<Link href="/contact-us" className={btn.secondary}>Contact support</Link>}
          />
        ) : (
          <div className="grid gap-6 lg:grid-cols-[22rem_minmax(0,1fr)]">
            {/* Invite form */}
            <div className="lg:sticky lg:top-4 lg:self-start">
              <form onSubmit={handleSubmit} className="space-y-4 rounded-2xl border border-slate-200/70 bg-white p-5 shadow-sm" noValidate>
                <h2 className="flex items-center gap-2 font-display text-xl font-semibold text-kc-ink">
                  <UserPlus className="h-5 w-5 text-kc-navy" aria-hidden="true" /> Invite someone
                </h2>
                {formError && <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{formError}</p>}
                {Field({ label: 'Email address', name: 'email', type: 'email', placeholder: 'teacher@school.com' })}
                <div className="grid grid-cols-2 gap-3">
                  {Field({ label: 'First name', name: 'firstName', placeholder: 'Ada', optional: true })}
                  {Field({ label: 'Last name', name: 'lastName', placeholder: 'Okafor', optional: true })}
                </div>
                <fieldset>
                  <legend className="mb-1.5 text-sm font-medium text-slate-700">Role</legend>
                  <div className="grid grid-cols-2 gap-2">
                    {MEMBER_ROLES.map((r) => (
                      <label
                        key={r.value}
                        className={`cursor-pointer rounded-xl border-2 px-3 py-2 text-center text-sm font-medium transition focus-within:ring-2 focus-within:ring-kc-sun/40 ${
                          formData.role === r.value ? 'border-kc-navy bg-kc-sky/60 text-kc-navy' : 'border-slate-200 text-slate-600 hover:border-slate-300'
                        }`}
                      >
                        <input type="radio" name="role" value={r.value} checked={formData.role === r.value} onChange={() => setFormData((f) => ({ ...f, role: r.value }))} className="sr-only" />
                        {r.label}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <button type="submit" disabled={sending || !formData.email.trim()} className={`${btn.primary} w-full`}>
                  {sending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Mail className="h-4 w-4" aria-hidden="true" />}
                  {sending ? 'Sending…' : 'Send invitation'}
                </button>
                <p className="rounded-xl bg-kc-cream/70 p-3 text-xs text-slate-600">
                  New people get an email with a link to create their account. People who already have an account are added straight away.
                </p>
              </form>
            </div>

            {/* Members */}
            <div className="min-w-0">
              <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
                <div className="flex rounded-xl bg-white p-1 ring-1 ring-slate-200" role="tablist" aria-label="Member status">
                  {TABS.map((t) => (
                    <button
                      key={t.value}
                      type="button"
                      role="tab"
                      aria-selected={filterStatus === t.value}
                      onClick={() => setFilterStatus(t.value)}
                      className={`flex-1 rounded-lg px-4 py-1.5 text-sm font-medium transition sm:flex-none ${filterStatus === t.value ? 'bg-kc-navy text-white' : 'text-slate-600 hover:bg-slate-100'}`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
                <SearchInput value={query} onChange={setQuery} placeholder="Search name, email or role" label="Search members" />
              </div>

              {loadingMembers ? (
                <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200/70 bg-white py-16 text-sm text-slate-500">
                  <Loader2 className="h-5 w-5 animate-spin text-kc-navy" aria-hidden="true" /> Loading members…
                </div>
              ) : filtered.length === 0 ? (
                <EmptyState
                  icon={Users}
                  title={query ? 'No members match' : `No ${filterStatus} members`}
                  text={query ? 'Try a different name, email or role.' : filterStatus === 'invited' ? 'Invitations you send will wait here until they are accepted.' : 'Use the form to invite people to your school.'}
                />
              ) : (
                <>
                  <ul className="overflow-hidden rounded-2xl border border-slate-200/70 bg-white shadow-sm">
                    {visible.map((m) => {
                      const role = roleMeta(m.role);
                      const locked = lockedUntil(m);
                      const isEditing = editing?.id === m._id;
                      const busy = busyId === m._id;
                      return (
                        <li key={m._id} className="flex flex-col gap-3 border-b border-slate-100 px-4 py-3 last:border-b-0 sm:flex-row sm:items-center sm:px-5">
                          <div className="flex min-w-0 flex-1 items-center gap-3">
                            <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${role.color}`}>{initials(m)}</span>
                            <span className="min-w-0">
                              <span className="block truncate font-medium text-kc-ink">{displayName(m)}</span>
                              <span className="block truncate text-xs text-slate-500">
                                {m.user?.email} · since {new Date(m.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}
                              </span>
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            {isEditing ? (
                              <>
                                <select
                                  aria-label={`Role for ${displayName(m)}`}
                                  value={editing.role}
                                  onChange={(e) => setEditing({ id: m._id, role: e.target.value })}
                                  className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm"
                                  autoFocus
                                >
                                  {MEMBER_ROLES.map((r) => (
                                    <option key={r.value} value={r.value}>
                                      {r.label}
                                    </option>
                                  ))}
                                </select>
                                <button type="button" onClick={() => saveRole(m)} disabled={busy} className={`${btn.icon} !text-emerald-600 hover:!bg-emerald-50`} aria-label="Save role" title="Save">
                                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                                </button>
                                <button type="button" onClick={() => setEditing(null)} disabled={busy} className={btn.icon} aria-label="Cancel" title="Cancel">
                                  <X className="h-4 w-4" />
                                </button>
                              </>
                            ) : (
                              <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${role.color}`}>{role.label}</span>
                            )}
                            {locked && (
                              <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700" title="Too many wrong passwords">
                                Locked until {locked.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                              </span>
                            )}
                            {!isEditing && (
                              <div className="ml-auto flex items-center gap-0.5 sm:ml-2">
                                <button type="button" onClick={() => setEditing({ id: m._id, role: m.role })} className={btn.icon} aria-label={`Change role for ${displayName(m)}`} title="Change role">
                                  <Edit2 className="h-4 w-4" />
                                </button>
                                {locked && (
                                  <button
                                    type="button"
                                    onClick={async () => (await memberAction(m, `/api/school/members/${m._id}/unlock`, { method: 'POST' }, 'Account unlocked', 'Failed to unlock account')) && fetchMembers()}
                                    disabled={busy}
                                    className={`${btn.icon} !text-emerald-600 hover:!bg-emerald-50`}
                                    aria-label={`Unlock ${displayName(m)}'s account`}
                                    title="Unlock account"
                                  >
                                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <LockOpen className="h-4 w-4" />}
                                  </button>
                                )}
                                {m.status === 'invited' && (
                                  <button
                                    type="button"
                                    onClick={() => memberAction(m, `/api/school/members/${m._id}/resend-invite`, { method: 'POST' }, 'Invitation resent', 'Failed to resend invitation')}
                                    disabled={busy}
                                    className={`${btn.icon} !text-amber-600 hover:!bg-amber-50`}
                                    aria-label={`Resend invitation to ${displayName(m)}`}
                                    title="Resend invitation"
                                  >
                                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                                  </button>
                                )}
                                <button type="button" onClick={() => setRemoveTarget(m)} className={`${btn.icon} hover:!bg-red-50 hover:!text-red-600`} aria-label={`Remove ${displayName(m)}`} title="Remove">
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </div>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                  <Pager page={currentPage} pageSize={PAGE_SIZE} total={filtered.length} onPage={setPage} noun="members" />
                </>
              )}
            </div>
          </div>
        )}

        {removeTarget && (
          <ConfirmDialog
            title={`Remove ${displayName(removeTarget)}?`}
            message="They will lose access to your school's information. Their account itself isn't deleted, and you can invite them again later."
            confirmLabel="Remove"
            busy={busyId === removeTarget._id}
            onConfirm={removeMember}
            onCancel={() => setRemoveTarget(null)}
          />
        )}
      </div>
    </ProtectedRoute>
  );
}
