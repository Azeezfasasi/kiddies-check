
"use client";
import React, { useEffect, useState, useCallback } from "react";
import { useAuth } from "@/context/AuthContext";
import { useRouter } from "next/navigation";
import { Edit2, KeyRound, Lock, LockOpen, Search as SearchIcon, ShieldCheck, Trash2, UserCog, Users } from "lucide-react";
import { ActionMenu, btn, inputClass, PageHeader, Pager } from "@/components/dashboard-ui";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { PLATFORM_ROLES, ROLE_LABELS, withFeature } from '@/utils/roles';

const PAGE_SIZE = 10;

export default function AllUsersPage() {
  const [isMounted, setIsMounted] = useState(false);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [role, setRole] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [selectedUsers, setSelectedUsers] = useState(new Set()); // Track selected users
  const { token, isAuthenticated, user: currentUser } = useAuth();
  // Your own account can't be deleted, disabled or demoted from here (you'd lock yourself out)
  const selfId = currentUser?._id ? String(currentUser._id) : "";
  const isSelf = (u) => !!selfId && String(u._id) === selfId;
  const [searchInput, setSearchInput] = useState("");
  const [bulkActive, setBulkActive] = useState(true);
  const router = useRouter();

  // Modal states
  const [editModal, setEditModal] = useState({ open: false, user: null, loading: false });
  const [deleteModal, setDeleteModal] = useState({ open: false, user: null, loading: false });
  const [statusModal, setStatusModal] = useState({ open: false, user: null, loading: false });
  const [unlockingId, setUnlockingId] = useState(null);
  const [roleModal, setRoleModal] = useState({ open: false, user: null, loading: false, newRole: "" });
  const [bulkStatusModal, setBulkStatusModal] = useState({ open: false, loading: false });
  const [bulkRoleModal, setBulkRoleModal] = useState({ open: false, loading: false, newRole: "" });
  const [bulkDeleteModal, setBulkDeleteModal] = useState({ open: false, loading: false });
  const [message, setMessage] = useState(null);
  
  // Edit form state
  const [editForm, setEditForm] = useState({
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    company: "",
    department: "",
    position: "",
  });

  // Set mounted flag
  useEffect(() => {
    setIsMounted(true);
  }, []);

  // Search after typing pauses, not on every keystroke
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(t);
  }, [searchInput]);

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams({
      page,
      limit: PAGE_SIZE,
      ...(search && { search }),
      ...(role && { role }),
      ...(status && { isActive: status }),
    } as unknown as Record<string, string>);
    const res = await fetch(`/api/users?${params}`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
    const data = await res.json();
    setUsers(data.users || []);
    setTotal(data.total || 0);
    setLoading(false);
  }, [page, search, role, status, token]);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  function handleEdit(user) {
    setEditForm({
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      phone: user.phone || "",
      company: user.company || "",
      department: user.department || "",
      position: user.position || "",
    });
    setEditModal({ open: true, user, loading: false });
  }

  function handleDelete(user) {
    setDeleteModal({ open: true, user, loading: false });
  }

  function handleChangeRole(user) {
    setRoleModal({ open: true, user, loading: false, newRole: user.role });
  }

  function handleChangeStatus(user) {
    setStatusModal({ open: true, user, loading: false });
  }

  // Bulk Action Handlers
  function toggleSelectUser(userId) {
    setSelectedUsers(prev => {
      const newSet = new Set(prev);
      if (newSet.has(userId)) {
        newSet.delete(userId);
      } else {
        newSet.add(userId);
      }
      return newSet;
    });
  }

  const selectableUsers = users.filter((u) => !isSelf(u));
  function toggleSelectAll() {
    if (selectableUsers.length > 0 && selectableUsers.every((u) => selectedUsers.has(u._id))) {
      setSelectedUsers(new Set());
    } else {
      setSelectedUsers(new Set(selectableUsers.map((u) => u._id)));
    }
  }

  function handleBulkStatusChange() {
    if (selectedUsers.size === 0) {
      setMessage({ type: "error", text: "Please select at least one user" });
      return;
    }
    setBulkStatusModal({ open: true, loading: false });
  }

  function handleBulkRoleChange() {
    if (selectedUsers.size === 0) {
      setMessage({ type: "error", text: "Please select at least one user" });
      return;
    }
    setBulkRoleModal({ open: true, loading: false, newRole: "" });
  }

  function handleBulkDelete() {
    if (selectedUsers.size === 0) {
      setMessage({ type: "error", text: "Please select at least one user" });
      return;
    }
    setBulkDeleteModal({ open: true, loading: false });
  }

  async function submitBulkStatusChange() {
    setBulkStatusModal(prev => ({ ...prev, loading: true }));
    try {
      const userIds = Array.from(selectedUsers);
      const promises = userIds.map(userId =>
        fetch(`/api/users/${userId}/status`, {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ isActive: bulkActive }),
        })
      );

      const results = await Promise.all(promises);
      const allSuccess = results.every(res => res.ok);

      if (allSuccess) {
        setMessage({ type: "success", text: `${bulkActive ? "Enabled" : "Disabled"} ${userIds.length} account(s)` });
        setBulkStatusModal({ open: false, loading: false });
        setSelectedUsers(new Set());
        setTimeout(() => setMessage(null), 3000);
        await fetchUsers();
      } else {
        setMessage({ type: "error", text: "Some status updates failed" });
      }
    } catch (err) {
      setMessage({ type: "error", text: `Error: ${err.message}` });
    } finally {
      setBulkStatusModal(prev => ({ ...prev, loading: false }));
    }
  }

  async function submitBulkRoleChange() {
    if (!bulkRoleModal.newRole) {
      setMessage({ type: "error", text: "Please select a role" });
      return;
    }

    setBulkRoleModal(prev => ({ ...prev, loading: true }));
    try {
      const userIds = Array.from(selectedUsers);
      const promises = userIds.map(userId =>
        fetch(`/api/users/${userId}/role`, {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ role: bulkRoleModal.newRole }),
        })
      );

      const results = await Promise.all(promises);
      const allSuccess = results.every(res => res.ok);

      if (allSuccess) {
        setMessage({ type: "success", text: `Role updated to "${bulkRoleModal.newRole}" for ${userIds.length} user(s)` });
        setBulkRoleModal({ open: false, loading: false, newRole: "" });
        setSelectedUsers(new Set());
        setTimeout(() => setMessage(null), 3000);
        await fetchUsers();
      } else {
        setMessage({ type: "error", text: "Some role updates failed" });
      }
    } catch (err) {
      setMessage({ type: "error", text: `Error: ${err.message}` });
    } finally {
      setBulkRoleModal(prev => ({ ...prev, loading: false }));
    }
  }

  async function submitBulkDelete() {
    setBulkDeleteModal(prev => ({ ...prev, loading: true }));
    try {
      const userIds = Array.from(selectedUsers);
      const promises = userIds.map(userId =>
        fetch(`/api/users/${userId}`, {
          method: "DELETE",
          headers: {
            Authorization: `Bearer ${token}`,
          },
        })
      );

      const results = await Promise.all(promises);
      const allSuccess = results.every(res => res.ok);

      if (allSuccess) {
        setMessage({ type: "success", text: `${userIds.length} user(s) deleted successfully` });
        setBulkDeleteModal({ open: false, loading: false });
        setSelectedUsers(new Set());
        setTimeout(() => setMessage(null), 3000);
        // Remove deleted users from list
        setUsers(prevUsers => prevUsers.filter(u => !userIds.includes(u._id)));
        setTotal(prevTotal => Math.max(0, prevTotal - userIds.length));
      } else {
        setMessage({ type: "error", text: "Some deletions failed" });
      }
    } catch (err) {
      setMessage({ type: "error", text: `Error: ${err.message}` });
    } finally {
      setBulkDeleteModal(prev => ({ ...prev, loading: false }));
    }
  }

  async function submitEditUser() {
    if (!editForm.firstName || !editForm.lastName || !editForm.email) {
      setMessage({ type: "error", text: "First name, last name, and email are required" });
      return;
    }

    setEditModal(prev => ({ ...prev, loading: true }));
    try {
      const userId = editModal.user._id;
      const res = await fetch(`/api/users/${userId}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(editForm),
      });
      const data = await res.json();

      if (res.ok) {
        setMessage({ type: "success", text: "User updated successfully" });
        setEditModal({ open: false, user: null, loading: false });
        setTimeout(() => setMessage(null), 3000);
        // Refresh users list
        await fetchUsers();
      } else {
        const errorMsg = data.message || `Failed to update user (${res.status})`;
        setMessage({ type: "error", text: errorMsg });
        console.error("API Error:", errorMsg);
      }
    } catch (err) {
      console.error("Error:", err);
      setMessage({ type: "error", text: `Error: ${err.message}` });
    } finally {
      setEditModal(prev => ({ ...prev, loading: false }));
    }
  }

  async function submitDeleteUser() {
    setDeleteModal(prev => ({ ...prev, loading: true }));
    try {
      const userId = deleteModal.user._id;
      const res = await fetch(`/api/users/${userId}`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (res.ok) {
        setMessage({ type: "success", text: "User deleted successfully" });
        // Remove user from local state immediately
        setUsers(prevUsers => prevUsers.filter(user => user._id !== userId));
        // Update total count
        setTotal(prevTotal => Math.max(0, prevTotal - 1));
        setDeleteModal({ open: false, user: null, loading: false });
        setTimeout(() => setMessage(null), 3000);
      } else {
        const data = await res.json();
        const errorMsg = data.message || `Failed to delete user (${res.status})`;
        setMessage({ type: "error", text: errorMsg });
        console.error("API Error:", errorMsg);
        setDeleteModal(prev => ({ ...prev, loading: false }));
      }
    } catch (err) {
      console.error("Error:", err);
      setMessage({ type: "error", text: `Error: ${err.message}` });
      setDeleteModal(prev => ({ ...prev, loading: false }));
    }
  }

  // Locked out after too many wrong passwords (lockUntil still in the future)
  const lockedUntil = (user) => (user.lockUntil && new Date(user.lockUntil) > new Date() ? new Date(user.lockUntil) : null);

  async function handleUnlock(user) {
    setUnlockingId(user._id);
    try {
      const res = await fetch(`/api/users/${user._id}/unlock`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setMessage({ type: "success", text: data.message || "User unlocked" });
        setTimeout(() => setMessage(null), 3000);
        await fetchUsers();
      } else {
        setMessage({ type: "error", text: data.message || `Failed to unlock user (${res.status})` });
      }
    } catch (err) {
      setMessage({ type: "error", text: `Error: ${err.message}` });
    } finally {
      setUnlockingId(null);
    }
  }

  async function submitChangeStatus() {
    setStatusModal(prev => ({ ...prev, loading: true }));
    try {
      const userId = statusModal.user._id;
      const res = await fetch(`/api/users/${userId}/status`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ isActive: !statusModal.user.isActive }),
      });

      if (res.ok) {
        setMessage({ type: "success", text: "User status updated successfully" });
        setStatusModal({ open: false, user: null, loading: false });
        setTimeout(() => setMessage(null), 3000);
        // Refresh users list
        await fetchUsers();
      } else {
        const data = await res.json();
        const errorMsg = data.message || `Failed to update status (${res.status})`;
        setMessage({ type: "error", text: errorMsg });
        console.error("API Error:", errorMsg);
      }
    } catch (err) {
      console.error("Error:", err);
      setMessage({ type: "error", text: `Error: ${err.message}` });
    } finally {
      setStatusModal(prev => ({ ...prev, loading: false }));
    }
  }

  async function submitChangeRole() {
    if (!roleModal.newRole) {
      setMessage({ type: "error", text: "Please select a role" });
      return;
    }

    setRoleModal(prev => ({ ...prev, loading: true }));
    try {
      const userId = roleModal.user._id;
      const res = await fetch(`/api/users/${userId}/role`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ role: roleModal.newRole }),
      });

      if (res.ok) {
        setMessage({ type: "success", text: "User role updated successfully" });
        setRoleModal({ open: false, user: null, loading: false, newRole: "" });
        setTimeout(() => setMessage(null), 3000);
        // Refresh users list
        await fetchUsers();
      } else {
        const data = await res.json();
        const errorMsg = data.message || `Failed to update role (${res.status})`;
        setMessage({ type: "error", text: errorMsg });
        console.error("API Error:", errorMsg);
      }
    } catch (err) {
      console.error("Error:", err);
      setMessage({ type: "error", text: `Error: ${err.message}` });
    } finally {
      setRoleModal(prev => ({ ...prev, loading: false }));
    }
  }

  const totalPages = Math.ceil(total / PAGE_SIZE);

  // Redirect to login if not authenticated
  useEffect(() => {
    if (isMounted && !isAuthenticated) {
      router.replace("/login");
    }
  }, [isMounted, isAuthenticated, router]);

  if (!isMounted) {
    return null;
  }

  if (!isAuthenticated) {
    return null;
  }

  return (
    <ProtectedRoute allowedRoles={withFeature(['admin'], 'users')}>
    <div className="mx-auto max-w-7xl">
      <PageHeader eyebrow="Platform" title="Users" subtitle={`${total.toLocaleString()} account${total === 1 ? "" : "s"} across KiddiesCheck`} />

      <div className="mb-4 grid gap-3 rounded-2xl border border-slate-200/70 bg-white p-3 shadow-sm sm:p-4 md:grid-cols-[minmax(0,1.6fr)_repeat(2,minmax(0,1fr))]">
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input
            type="search"
            aria-label="Search users"
            placeholder="Search by name or email"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className={`${inputClass} pl-10`}
          />
        </div>
        <select value={role} onChange={e => { setRole(e.target.value); setPage(1); }} className={inputClass}>
          <option value="">All Roles</option>
          <option value="admin">Admin</option>
          <option value="parent">Parent</option>
          <option value="learning-specialist">Learning Specialist</option>
          <option value="school-leader">School Leader</option>
          <option value="teacher">Teacher</option>
          {PLATFORM_ROLES.map((r) => (
            <option key={r} value={r}>{ROLE_LABELS[r]}</option>
          ))}
        </select>
        <select value={status} onChange={e => { setStatus(e.target.value); setPage(1); }} className={inputClass}>
          <option value="">All Status</option>
          <option value="true">Active</option>
          <option value="false">Inactive</option>
        </select>
      </div>

      {/* Bulk Actions Bar */}
      {selectedUsers.size > 0 && (
        <div className="mb-6 p-4 bg-kc-sky/60 border border-kc-navy/20 rounded-lg flex flex-wrap items-center justify-between gap-4">
          <span className="text-sm font-semibold text-kc-navy">
            {selectedUsers.size} user(s) selected
          </span>
          <div className="flex gap-2 flex-wrap">
            <button
              onClick={handleBulkRoleChange}
              disabled={selectedUsers.size === 0}
              className="px-3 py-2 bg-kc-navy text-white rounded-full text-sm hover:bg-kc-navy disabled:opacity-50 font-semibold"
            >
              Change Role
            </button>
            <button
              onClick={handleBulkStatusChange}
              disabled={selectedUsers.size === 0}
              className="px-3 py-2 bg-yellow-500 text-white rounded text-sm hover:bg-yellow-600 disabled:opacity-50"
            >
              Change Status
            </button>
            <button
              onClick={handleBulkDelete}
              disabled={selectedUsers.size === 0}
              className="px-3 py-2 bg-red-600 text-white rounded text-sm hover:bg-red-700 disabled:opacity-50"
            >
              Delete
            </button>
            <button
              onClick={() => setSelectedUsers(new Set())}
              className="px-3 py-2 bg-gray-400 text-white rounded text-sm hover:bg-gray-500"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      <div className="overflow-x-auto rounded-2xl border border-slate-200/70 bg-white shadow-sm">
        <table className="min-w-full text-sm">
          <thead className="border-b border-slate-100 bg-slate-50/70 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-2 text-left">
                <input
                  type="checkbox"
                  aria-label="Select all on this page"
                  checked={selectableUsers.length > 0 && selectableUsers.every((u) => selectedUsers.has(u._id))}
                  onChange={toggleSelectAll}
                  className="cursor-pointer"
                />
              </th>
              <th className="px-4 py-2 text-left">Name</th>
              <th className="px-4 py-2 text-left">Email</th>
              <th className="px-4 py-2 text-left">Role</th>
              <th className="px-4 py-2 text-left">Status</th>
              <th className="px-4 py-2 text-left">Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              Array.from({ length: 5 }).map((_, idx) => (
                <tr key={idx} className="animate-pulse border-b">
                  <td className="px-4 py-2">
                    <div className="h-4 bg-slate-200 rounded w-4"></div>
                  </td>
                  <td className="px-4 py-2">
                    <div className="h-4 bg-slate-200 rounded w-24"></div>
                  </td>
                  <td className="px-4 py-2">
                    <div className="h-4 bg-slate-200 rounded w-32"></div>
                  </td>
                  <td className="px-4 py-2">
                    <div className="h-4 bg-slate-200 rounded w-20"></div>
                  </td>
                  <td className="px-4 py-2">
                    <div className="h-4 bg-slate-200 rounded w-16"></div>
                  </td>
                  <td className="px-4 py-2 flex gap-2">
                    <div className="h-4 bg-slate-200 rounded w-16"></div>
                  </td>
                </tr>
              ))
            ) : users.length === 0 ? (
              <tr><td colSpan={6} className="py-12 text-center text-slate-500"><Users className="mx-auto mb-2 h-8 w-8 text-slate-300" aria-hidden="true" />No users match your search.</td></tr>
            ) : (
              users.map(user => (
                <tr key={user._id} className="border-b border-slate-100 hover:bg-kc-cream/50">
                  <td className="px-4 py-3">
                    <input
                      type="checkbox"
                      aria-label={`Select ${user.firstName || user.email}`}
                      checked={selectedUsers.has(user._id)}
                      onChange={() => toggleSelectUser(user._id)}
                      disabled={isSelf(user)}
                      className="cursor-pointer disabled:cursor-not-allowed disabled:opacity-30"
                    />
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 font-medium text-kc-ink">
                    {[user.firstName, user.lastName].filter(Boolean).join(" ") || "—"}
                    {isSelf(user) && <span className="ml-2 rounded-full bg-kc-sky px-2 py-0.5 text-xs font-semibold text-kc-navy">You</span>}
                  </td>
                  <td className="px-4 py-3 text-slate-600">{user.email}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-slate-700">{ROLE_LABELS[user.role] || user.role}</td>
                  <td className="px-4 py-2 text-[14px] md:text-base">
                    <span className={`px-2 py-1 rounded text-xs font-semibold ${user.isActive ? "bg-emerald-100 text-emerald-700" : "bg-red-100 text-red-700"}`}>
                      {user.isActive ? "Active" : "Inactive"}
                    </span>
                    {lockedUntil(user) && (
                      <span
                        className="ml-1 inline-block whitespace-nowrap rounded bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-800"
                        title="Too many wrong passwords. Unlock to let them sign in now."
                      >
                        Locked until {lockedUntil(user).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-1">
                      <button type="button" onClick={() => handleEdit(user)} className={btn.icon} aria-label={`Edit ${user.firstName || user.email}`} title="Edit details">
                        <Edit2 className="h-4 w-4" />
                      </button>
                      <ActionMenu
                        label={`More actions for ${user.firstName || user.email}`}
                        items={[
                          ...(lockedUntil(user) ? [{ label: unlockingId === user._id ? "Unlocking…" : "Unlock account", icon: LockOpen, onClick: () => handleUnlock(user) }] : []),
                          ...(isSelf(user)
                            ? []
                            : [
                                { label: "Change role", icon: UserCog, onClick: () => handleChangeRole(user) },
                                { label: user.isActive ? "Disable account" : "Enable account", icon: user.isActive ? Lock : ShieldCheck, onClick: () => handleChangeStatus(user) },
                                { label: "Delete account", icon: Trash2, onClick: () => handleDelete(user), danger: true },
                              ]),
                        ]}
                      />
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <Pager page={page} pageSize={PAGE_SIZE} total={total} onPage={setPage} noun="users" />

      {/* Global Message */}
      {message && (
        <div className={`mt-4 p-4 rounded ${message.type === "success" ? "bg-emerald-100 border border-green-400 text-emerald-700" : "bg-red-100 border border-red-400 text-red-700"}`}>
          {message.text}
        </div>
      )}

      {/* Edit Modal */}
      {editModal.open && editModal.user && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg shadow-lg max-w-md w-full p-6">
            <h2 className="text-2xl font-bold mb-4">Edit User</h2>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1">First Name</label>
                <input
                  type="text"
                  value={editForm.firstName}
                  onChange={(e) => setEditForm({ ...editForm, firstName: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-kc-navy/20"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Last Name</label>
                <input
                  type="text"
                  value={editForm.lastName}
                  onChange={(e) => setEditForm({ ...editForm, lastName: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-kc-navy/20"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Email</label>
                <input
                  type="email"
                  value={editForm.email}
                  onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-kc-navy/20"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Phone</label>
                <input
                  type="tel"
                  value={editForm.phone}
                  onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-kc-navy/20"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Company</label>
                <input
                  type="text"
                  value={editForm.company}
                  onChange={(e) => setEditForm({ ...editForm, company: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-kc-navy/20"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Department</label>
                <input
                  type="text"
                  value={editForm.department}
                  onChange={(e) => setEditForm({ ...editForm, department: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-kc-navy/20"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Position</label>
                <input
                  type="text"
                  value={editForm.position}
                  onChange={(e) => setEditForm({ ...editForm, position: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-kc-navy/20"
                />
              </div>
            </div>
            <div className="mt-6 flex gap-3">
              <button
                onClick={submitEditUser}
                disabled={editModal.loading}
                className="flex-1 bg-kc-navy text-white py-2 rounded-full hover:bg-kc-navy disabled:opacity-50 font-semibold"
              >
                {editModal.loading ? "Saving..." : "Save"}
              </button>
              <button
                onClick={() => setEditModal({ open: false, user: null, loading: false })}
                className="flex-1 bg-slate-300 text-slate-700 py-2 rounded-lg hover:bg-gray-400"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Modal */}
      {deleteModal.open && deleteModal.user && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg shadow-lg max-w-md w-full p-6">
            <h2 className="text-2xl font-bold mb-4 text-red-600">Delete User</h2>
            <p className="text-slate-700 mb-6">
              Are you sure you want to delete <strong>{deleteModal.user.firstName} {deleteModal.user.lastName}</strong>? This action cannot be undone.
            </p>
            <div className="flex gap-3">
              <button
                onClick={submitDeleteUser}
                disabled={deleteModal.loading}
                className="flex-1 bg-red-600 text-white py-2 rounded-lg hover:bg-red-700 disabled:opacity-50"
              >
                {deleteModal.loading ? "Deleting..." : "Delete"}
              </button>
              <button
                onClick={() => setDeleteModal({ open: false, user: null, loading: false })}
                className="flex-1 bg-slate-300 text-slate-700 py-2 rounded-lg hover:bg-gray-400"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Change Status Modal */}
      {statusModal.open && statusModal.user && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg shadow-lg max-w-md w-full p-6">
            <h2 className="text-2xl font-bold mb-4">Change Status</h2>
            <p className="text-slate-700 mb-6">
              Current status: <strong className={statusModal.user.isActive ? "text-emerald-600" : "text-red-600"}>
                {statusModal.user.isActive ? "Active" : "Inactive"}
              </strong>
            </p>
            <p className="text-slate-700 mb-6">
              Change <strong>{statusModal.user.firstName} {statusModal.user.lastName}</strong> to <strong className={statusModal.user.isActive ? "text-red-600" : "text-emerald-600"}>
                {statusModal.user.isActive ? "Inactive" : "Active"}
              </strong>?
            </p>
            <div className="flex gap-3">
              <button
                onClick={submitChangeStatus}
                disabled={statusModal.loading}
                className="flex-1 bg-yellow-500 text-white py-2 rounded-lg hover:bg-yellow-600 disabled:opacity-50"
              >
                {statusModal.loading ? "Updating..." : "Confirm"}
              </button>
              <button
                onClick={() => setStatusModal({ open: false, user: null, loading: false })}
                className="flex-1 bg-slate-300 text-slate-700 py-2 rounded-lg hover:bg-gray-400"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Change Role Modal */}
      {roleModal.open && roleModal.user && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg shadow-lg max-w-md w-full p-6">
            <h2 className="text-2xl font-bold mb-4">Change Role</h2>
            <p className="text-slate-700 mb-4">
              Current role: <strong className="capitalize">{roleModal.user.role}</strong>
            </p>
            <div className="mb-6">
              <label className="block text-sm font-medium mb-2">Select New Role</label>
              <select
                value={roleModal.newRole}
                onChange={(e) => setRoleModal({ ...roleModal, newRole: e.target.value })}
                className="w-full px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-kc-navy/20"
              >
                <option value="">-- Select Role --</option>
                <option value="admin">Admin</option>
                <option value="parent">Parent</option>
                <option value="learning-specialist">Learning Specialist</option>
                <option value="school-leader">School Leader</option>
                <option value="teacher">Teacher</option>
                {PLATFORM_ROLES.map((r) => (
                  <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                ))}
              </select>
            </div>
            <div className="flex gap-3">
              <button
                onClick={submitChangeRole}
                disabled={roleModal.loading || !roleModal.newRole}
                className="flex-1 bg-kc-navy text-white py-2 rounded-full hover:bg-kc-navy disabled:opacity-50 font-semibold"
              >
                {roleModal.loading ? "Updating..." : "Update Role"}
              </button>
              <button
                onClick={() => setRoleModal({ open: false, user: null, loading: false, newRole: "" })}
                className="flex-1 bg-slate-300 text-slate-700 py-2 rounded-lg hover:bg-gray-400"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Change Role Modal */}
      {bulkRoleModal.open && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg shadow-lg max-w-md w-full p-6">
            <h2 className="text-2xl font-bold mb-4">Change Role for {selectedUsers.size} User(s)</h2>
            <div className="mb-6">
              <label className="block text-sm font-medium mb-2">Select New Role</label>
              <select
                value={bulkRoleModal.newRole}
                onChange={(e) => setBulkRoleModal({ ...bulkRoleModal, newRole: e.target.value })}
                className="w-full px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-kc-navy/20"
              >
                <option value="">-- Select Role --</option>
                <option value="admin">Admin</option>
                <option value="parent">Parent</option>
                <option value="learning-specialist">Learning Specialist</option>
                <option value="school-leader">School Leader</option>
                <option value="teacher">Teacher</option>
                {PLATFORM_ROLES.map((r) => (
                  <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                ))}
              </select>
            </div>
            <div className="flex gap-3">
              <button
                onClick={submitBulkRoleChange}
                disabled={bulkRoleModal.loading || !bulkRoleModal.newRole}
                className="flex-1 bg-kc-navy text-white py-2 rounded-full hover:bg-kc-navy disabled:opacity-50 font-semibold"
              >
                {bulkRoleModal.loading ? "Updating..." : "Update Role"}
              </button>
              <button
                onClick={() => setBulkRoleModal({ open: false, loading: false, newRole: "" })}
                className="flex-1 bg-slate-300 text-slate-700 py-2 rounded-lg hover:bg-gray-400"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Change Status Modal */}
      {bulkStatusModal.open && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg shadow-lg max-w-md w-full p-6">
            <h2 className="text-2xl font-bold mb-4">Change status for {selectedUsers.size} account(s)</h2>
            <p className="text-slate-700 mb-3">Set every selected account to:</p>
            <div className="mb-6 grid grid-cols-2 gap-2">
              {[{ v: true, label: "Enabled", hint: "Can sign in" }, { v: false, label: "Disabled", hint: "Can't sign in" }].map((o) => (
                <button
                  key={o.label}
                  type="button"
                  onClick={() => setBulkActive(o.v)}
                  aria-pressed={bulkActive === o.v}
                  className={`rounded-xl border-2 px-3 py-2 text-left text-sm transition ${bulkActive === o.v ? "border-kc-navy bg-kc-sky/60" : "border-slate-200 hover:border-slate-300"}`}
                >
                  <span className="block font-semibold text-kc-ink">{o.label}</span>
                  <span className="text-xs text-slate-500">{o.hint}</span>
                </button>
              ))}
            </div>
            <div className="flex gap-3">
              <button
                onClick={submitBulkStatusChange}
                disabled={bulkStatusModal.loading}
                className="flex-1 bg-yellow-500 text-white py-2 rounded-lg hover:bg-yellow-600 disabled:opacity-50"
              >
                {bulkStatusModal.loading ? "Updating..." : "Confirm"}
              </button>
              <button
                onClick={() => setBulkStatusModal({ open: false, loading: false })}
                className="flex-1 bg-slate-300 text-slate-700 py-2 rounded-lg hover:bg-gray-400"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Delete Modal */}
      {bulkDeleteModal.open && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg shadow-lg max-w-md w-full p-6">
            <h2 className="text-2xl font-bold mb-4 text-red-600">Delete {selectedUsers.size} User(s)</h2>
            <p className="text-slate-700 mb-6">
              Are you sure you want to delete {selectedUsers.size} user(s)? This action cannot be undone.
            </p>
            <div className="flex gap-3">
              <button
                onClick={submitBulkDelete}
                disabled={bulkDeleteModal.loading}
                className="flex-1 bg-red-600 text-white py-2 rounded-lg hover:bg-red-700 disabled:opacity-50"
              >
                {bulkDeleteModal.loading ? "Deleting..." : "Delete"}
              </button>
              <button
                onClick={() => setBulkDeleteModal({ open: false, loading: false })}
                className="flex-1 bg-slate-300 text-slate-700 py-2 rounded-lg hover:bg-gray-400"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
    </ProtectedRoute>
  );
}
