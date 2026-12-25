'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Baby, Edit2, Eye, Link2, Lock, LockOpen, Mail, MessageCircle, School, Trash2, UserMinus, Users } from 'lucide-react';
import toast from 'react-hot-toast';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import ParentDetailsModal from '@/app/components/ParentDetailsModal';
import EditParentModal from '@/app/components/EditParentModal';
import ParentChildrenModal from '@/app/components/ParentChildrenModal';
import MessageParentModal from '@/app/components/MessageParentModal';
import WhatsAppConsentModal from '@/components/whatsapp/WhatsAppConsentModal';
import ParentMatchesModal from '@/app/components/ParentMatchesModal';
import { useAuth } from '@/context/AuthContext';
import { can, withFeature } from '@/utils/roles';
import { ActionMenu, btn, ConfirmDialog, EmptyState, inputClass, LoadingBlock, PageHeader, Pager, SearchInput, StatTile } from '@/components/dashboard-ui';

const PAGE_SIZE = 12;
const fullName = (p) => [p?.firstName, p?.lastName].filter(Boolean).join(' ') || p?.email || 'Unnamed parent';
const initials = (p) => `${p?.firstName?.[0] || ''}${p?.lastName?.[0] || ''}`.toUpperCase() || '?';

type Modal = { kind: 'details' | 'edit' | 'children' | 'message' | 'whatsapp' | 'toggle' | 'delete' | 'remove'; parent: any } | null;

export default function SchoolParentList() {
  const { user } = useAuth();
  // Editing, disabling and deleting accounts are platform-admin actions; school staff remove
  // a parent from their own school instead
  const canManageAccounts = user?.role === 'admin' || can(user?.role, 'users', 'edit');
  // School leaders record WhatsApp consent a parent gave them directly (checked again on the server)
  const canRecordWhatsApp = ['admin', 'school-leader', 'learning-specialist'].includes(user?.role) || can(user?.role, 'school-manager', 'edit');

  const [parents, setParents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [noSchool, setNoSchool] = useState(false);
  const [schoolId, setSchoolId] = useState('');
  const [userId, setUserId] = useState('');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sortBy, setSortBy] = useState('name');
  const [page, setPage] = useState(1);
  const [modal, setModal] = useState<Modal>(null);
  const [busy, setBusy] = useState(false);
  const [matching, setMatching] = useState(false);

  const fetchParents = useCallback(async (school: string) => {
    setLoading(true);
    try {
      const response = await fetch(`/api/teacher/parents?schoolId=${school}&search=`);
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Failed to load parents');
      setParents(data.parents || []);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to load parents');
      setParents([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const stored = localStorage.getItem('activeSchoolId') || localStorage.getItem('schoolId');
    setUserId(localStorage.getItem('userId') || '');
    if (!stored) {
      setNoSchool(true);
      setLoading(false);
      return;
    }
    setSchoolId(stored);
    // The setup checklist links here with ?status=invited
    const status = new URLSearchParams(window.location.search).get('status');
    if (status === 'invited' || status === 'no-children') setStatusFilter(status);
    fetchParents(stored);
  }, [fetchParents]);

  useEffect(() => setPage(1), [query, statusFilter, sortBy]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = parents.filter((p) => {
      if (statusFilter === 'active' && p.isActive === false) return false;
      if (statusFilter === 'disabled' && p.isActive !== false) return false;
      if (statusFilter === 'no-children' && p.childrenCount > 0) return false;
      if (statusFilter === 'invited' && p.memberStatus !== 'invited') return false;
      return !q || `${fullName(p)} ${p.email || ''} ${p.phone || ''}`.toLowerCase().includes(q);
    });
    return [...list].sort((a, b) =>
      sortBy === 'date' ? new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime() : fullName(a).localeCompare(fullName(b))
    );
  }, [parents, query, statusFilter, sortBy]);

  const stats = useMemo(
    () => ({
      total: parents.length,
      noChildren: parents.filter((p) => !p.childrenCount).length,
      invited: parents.filter((p) => p.memberStatus === 'invited').length,
    }),
    [parents]
  );
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const visible = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const updateParent = (id: string, changes: object) => setParents((list) => list.map((p) => (p._id === id ? { ...p, ...changes } : p)));

  const runConfirm = async () => {
    if (!modal) return;
    const { kind, parent } = modal;
    setBusy(true);
    try {
      if (kind === 'toggle') {
        const nextActive = parent.isActive === false;
        const res = await fetch(`/api/users/${parent._id}/status`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ isActive: nextActive }),
        });
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).message || 'Failed to update the account');
        updateParent(parent._id, { isActive: nextActive });
        toast.success(`${fullName(parent)} ${nextActive ? 'can sign in again' : 'has been disabled'}`);
      } else if (kind === 'delete') {
        const res = await fetch(`/api/users/${parent._id}`, { method: 'DELETE' });
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).message || 'Failed to delete the account');
        setParents((list) => list.filter((p) => p._id !== parent._id));
        toast.success(`${fullName(parent)}'s account was deleted`);
      } else if (kind === 'remove') {
        const res = await fetch(`/api/school/members/${parent.memberId}`, { method: 'DELETE' });
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Failed to remove the parent');
        toast.success(`${fullName(parent)} was removed from your school`);
        fetchParents(schoolId);
      }
      setModal(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  };

  const actionsFor = (parent) => [
    { label: 'Message', icon: Mail, onClick: () => setModal({ kind: 'message', parent }) },
    ...(canRecordWhatsApp ? [{ label: 'WhatsApp consent', icon: MessageCircle, onClick: () => setModal({ kind: 'whatsapp', parent }) }] : []),
    ...(canManageAccounts
      ? [
          { label: 'Edit details', icon: Edit2, onClick: () => setModal({ kind: 'edit', parent }) },
          { label: parent.isActive === false ? 'Enable account' : 'Disable account', icon: parent.isActive === false ? LockOpen : Lock, onClick: () => setModal({ kind: 'toggle', parent }) },
        ]
      : []),
    ...(parent.memberId ? [{ label: 'Remove from school', icon: UserMinus, onClick: () => setModal({ kind: 'remove', parent }), danger: true }] : []),
    ...(canManageAccounts ? [{ label: 'Delete account', icon: Trash2, onClick: () => setModal({ kind: 'delete', parent }), danger: true }] : []),
  ];

  const confirmCopy = modal && ['toggle', 'delete', 'remove'].includes(modal.kind)
    ? modal.kind === 'toggle'
      ? modal.parent.isActive === false
        ? { title: `Enable ${fullName(modal.parent)}?`, message: 'They will be able to sign in again.', label: 'Enable', tone: 'primary' as const }
        : { title: `Disable ${fullName(modal.parent)}?`, message: "They won't be able to sign in until the account is enabled again.", label: 'Disable', tone: 'danger' as const }
      : modal.kind === 'remove'
        ? { title: `Remove ${fullName(modal.parent)} from your school?`, message: "They'll lose access to your school's information. Their account isn't deleted, and you can invite them again later.", label: 'Remove', tone: 'danger' as const }
        : { title: `Delete ${fullName(modal.parent)}'s account?`, message: 'This deletes their KiddiesCheck account for every school. An administrator can restore it from Deleted Users.', label: 'Delete account', tone: 'danger' as const }
    : null;

  return (
    <ProtectedRoute allowedRoles={withFeature(['admin', 'school-leader', 'learning-specialist'], 'school-manager')}>
      <div className="mx-auto max-w-7xl">
        <PageHeader
          eyebrow="School"
          title="Parents"
          subtitle="Parents linked to your school, and the children they follow"
          actions={
            !noSchool && (
              <button type="button" onClick={() => setMatching(true)} className={btn.secondary}>
                <Link2 className="h-4 w-4" aria-hidden="true" /> Find parent matches
              </button>
            )
          }
        />

        {noSchool ? (
          <EmptyState icon={School} title="Choose a school first" text="Pick a school with the school switcher at the top of the page to see its parents." />
        ) : loading ? (
          <LoadingBlock label="Loading parents…" />
        ) : parents.length === 0 ? (
          <EmptyState icon={Users} title="No parents yet" text="Invite parents from Invite Members, or link them to a child from the Students page." />
        ) : (
          <>
            <div className="mb-6 grid grid-cols-3 gap-3 sm:gap-4">
              <StatTile icon={Users} label="Parents" value={stats.total} tone="navy" index={0} />
              <StatTile icon={Baby} label="Not linked to a child" value={stats.noChildren} tone={stats.noChildren ? 'sun' : 'slate'} index={1} />
              <StatTile icon={Mail} label="Invitations pending" value={stats.invited} tone={stats.invited ? 'coral' : 'slate'} index={2} />
            </div>

            <div className="mb-4 grid gap-3 rounded-2xl border border-slate-200/70 bg-white p-3 shadow-sm sm:p-4 md:grid-cols-[minmax(0,1.6fr)_repeat(2,minmax(0,1fr))]">
              <SearchInput value={query} onChange={setQuery} placeholder="Search name, email or phone" label="Search parents" />
              <select aria-label="Filter parents" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={inputClass}>
                <option value="all">All parents</option>
                <option value="no-children">Not linked to a child</option>
                <option value="invited">Invitation pending</option>
                <option value="active">Active accounts</option>
                <option value="disabled">Disabled accounts</option>
              </select>
              <select aria-label="Sort parents" value={sortBy} onChange={(e) => setSortBy(e.target.value)} className={inputClass}>
                <option value="name">Sort by name</option>
                <option value="date">Newest first</option>
              </select>
            </div>

            {filtered.length === 0 ? (
              <EmptyState icon={Users} title="No parents match" text="Try a different search or filter." />
            ) : (
              <>
                <ul className="overflow-hidden rounded-2xl border border-slate-200/70 bg-white shadow-sm">
                  {visible.map((p) => (
                    <li key={p._id} className="flex flex-col gap-3 border-b border-slate-100 px-4 py-3 last:border-b-0 sm:flex-row sm:items-center sm:px-5">
                      <button type="button" onClick={() => setModal({ kind: 'details', parent: p })} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-rose-50 text-sm font-semibold text-rose-700">{initials(p)}</span>
                        <span className="min-w-0">
                          <span className="block truncate font-semibold text-kc-ink hover:text-kc-navy hover:underline">{fullName(p)}</span>
                          <span className="block truncate text-xs text-slate-500">{[p.email, p.phone].filter(Boolean).join(' · ')}</span>
                        </span>
                      </button>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setModal({ kind: 'children', parent: p })}
                          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition ${
                            p.childrenCount ? 'bg-kc-sky text-kc-navy hover:bg-kc-sky/70' : 'bg-amber-50 text-amber-700 hover:bg-amber-100'
                          }`}
                        >
                          <Baby className="h-3.5 w-3.5" aria-hidden="true" />
                          {p.childrenCount ? `${p.childrenCount} child${p.childrenCount === 1 ? '' : 'ren'}` : 'Link a child'}
                        </button>
                        {p.memberStatus === 'invited' && <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700">Invite pending</span>}
                        {p.isActive === false && <span className="rounded-full bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700">Disabled</span>}
                        <div className="ml-auto flex items-center gap-0.5 sm:ml-2">
                          <button type="button" onClick={() => setModal({ kind: 'details', parent: p })} className={btn.icon} aria-label={`View ${fullName(p)}`} title="View details">
                            <Eye className="h-4 w-4" />
                          </button>
                          <ActionMenu label={`More actions for ${fullName(p)}`} items={actionsFor(p)} />
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
                <Pager page={currentPage} pageSize={PAGE_SIZE} total={filtered.length} onPage={setPage} noun="parents" />
              </>
            )}
          </>
        )}

        {modal?.kind === 'details' && <ParentDetailsModal parent={modal.parent} onClose={() => setModal(null)} />}
        {modal?.kind === 'edit' && (
          <EditParentModal
            parent={modal.parent}
            userId={userId}
            onClose={() => setModal(null)}
            onSave={(updated) => {
              updateParent(updated._id, updated);
              setModal(null);
            }}
          />
        )}
        {modal?.kind === 'children' && (
          <ParentChildrenModal
            parent={modal.parent}
            schoolId={schoolId}
            userId={userId}
            onChildrenChange={(count) => updateParent(modal.parent._id, { childrenCount: count })}
            onClose={() => setModal(null)}
          />
        )}
        {matching && (
          <ParentMatchesModal
            schoolId={schoolId}
            onClose={() => setMatching(false)}
            onLinked={() => {
              setMatching(false);
              fetchParents(schoolId);
            }}
          />
        )}
        {modal?.kind === 'message' && <MessageParentModal parent={modal.parent} onClose={() => setModal(null)} />}
        {modal?.kind === 'whatsapp' && <WhatsAppConsentModal schoolId={schoolId} parent={modal.parent} onClose={() => setModal(null)} />}
        {confirmCopy && modal && (
          <ConfirmDialog title={confirmCopy.title} message={confirmCopy.message} confirmLabel={confirmCopy.label} tone={confirmCopy.tone} busy={busy} onConfirm={runConfirm} onCancel={() => setModal(null)} />
        )}
      </div>
    </ProtectedRoute>
  );
}
