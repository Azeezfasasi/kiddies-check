"use client";
import React, { useState } from "react";
import Link from "next/link";
import { CheckCircle2, Eye, EyeOff, Loader2, UserPlus } from "lucide-react";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { PLATFORM_ROLES, ROLE_LABELS, withFeature } from "@/utils/roles";
import { btn, inputClass, PageHeader } from "@/components/dashboard-ui";

const ROLE_GROUPS = [
  {
    label: "School roles",
    roles: [
      { value: "teacher", label: "Teacher" },
      { value: "school-leader", label: "School leader" },
      { value: "learning-specialist", label: "Learning specialist" },
      { value: "bursar", label: "Bursar / Accountant" },
      { value: "parent", label: "Parent" },
    ],
  },
  {
    label: "Platform roles",
    roles: [{ value: "admin", label: "Admin" }, ...PLATFORM_ROLES.map((value) => ({ value, label: ROLE_LABELS[value] }))],
  },
];

const EMPTY = { firstName: "", lastName: "", email: "", password: "", confirmPassword: "", role: "teacher" };

export default function AddUserPage() {
  const [form, setForm] = useState(EMPTY);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<{ name: string; email: string } | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  const set = (name: string, value: string) => {
    setForm((f) => ({ ...f, [name]: value }));
    setError("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    if (form.password.length < 6) return setError("Use a password of at least 6 characters");
    if (form.password !== form.confirmPassword) return setError("The passwords don't match");
    setLoading(true);
    try {
      const res = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, email: form.email.trim().toLowerCase(), firstName: form.firstName.trim(), lastName: form.lastName.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.message || "Failed to create user");
      setCreated({ name: `${form.firstName} ${form.lastName}`.trim(), email: form.email.trim() });
      // Keep the chosen role, so adding several people with the same role is quick
      setForm({ ...EMPTY, role: form.role });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const field = (label: string, name: keyof typeof EMPTY, type = "text", autoComplete?: string) => (
    <div>
      <label htmlFor={`add-${name}`} className="mb-1.5 block text-sm font-medium text-slate-700">
        {label}
      </label>
      <input id={`add-${name}`} type={type} value={form[name]} onChange={(e) => set(name, e.target.value)} autoComplete={autoComplete} required className={inputClass} />
    </div>
  );

  return (
    <ProtectedRoute allowedRoles={withFeature(["admin"], "users")}>
      <div className="mx-auto max-w-2xl">
        <PageHeader eyebrow="Platform" title="Add a user" subtitle="Create an account directly. It's verified and approved straight away." />

        {created && (
          <div className="mb-5 flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800" role="status">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold">{created.name || created.email} can sign in now.</p>
              <p>
                Share their email ({created.email}) and the password you set. For school roles, add them to their school from{" "}
                <Link href="/dashboard/invite-member" className="font-semibold underline">Invite members</Link>.
              </p>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5 rounded-2xl border border-slate-200/70 bg-white p-5 shadow-sm sm:p-6">
          <div className="grid gap-4 sm:grid-cols-2">
            {field("First name", "firstName", "text", "off")}
            {field("Last name", "lastName", "text", "off")}
          </div>
          {field("Email address", "email", "email", "off")}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="add-password" className="mb-1.5 block text-sm font-medium text-slate-700">
                Password
              </label>
              <div className="relative">
                <input
                  id="add-password"
                  type={showPassword ? "text" : "password"}
                  value={form.password}
                  onChange={(e) => set("password", e.target.value)}
                  autoComplete="new-password"
                  required
                  className={`${inputClass} pr-11`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Hide passwords" : "Show passwords"}
                  className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            <div>
              <label htmlFor="add-confirmPassword" className="mb-1.5 block text-sm font-medium text-slate-700">
                Confirm password
              </label>
              <input
                id="add-confirmPassword"
                type={showPassword ? "text" : "password"}
                value={form.confirmPassword}
                onChange={(e) => set("confirmPassword", e.target.value)}
                autoComplete="new-password"
                required
                className={inputClass}
              />
            </div>
          </div>
          <div>
            <label htmlFor="add-role" className="mb-1.5 block text-sm font-medium text-slate-700">
              Role
            </label>
            <select id="add-role" value={form.role} onChange={(e) => set("role", e.target.value)} className={inputClass}>
              {ROLE_GROUPS.map((g) => (
                <optgroup key={g.label} label={g.label}>
                  {g.roles.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
          {error && (
            <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
              {error}
            </p>
          )}
          <button type="submit" disabled={loading} className={`${btn.primary} w-full`}>
            {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <UserPlus className="h-4 w-4" aria-hidden="true" />}
            {loading ? "Creating…" : "Create account"}
          </button>
        </form>
      </div>
    </ProtectedRoute>
  );
}
