"use client";
import { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { AlertCircle, ArrowRight, CheckCircle2, Eye, EyeOff, Loader2, Lock, Mail } from "lucide-react";
import AuthShell, { authInputClass } from "@/components/auth/AuthShell";
import { safeLink } from "@/utils/push";

/** Where to go after signing in: the page a notification tap asked for (on this site only), else the dashboard. */
const nextPage = () => (typeof window === "undefined" ? "/dashboard" : safeLink(new URLSearchParams(window.location.search).get("next")));


export default function Login() {
  const router = useRouter();
  const { login, user, loading } = useAuth();
  const [mounted, setMounted] = useState(false);

  // Redirect to dashboard if already logged in
  useEffect(() => {
    setMounted(true);
    if (!loading && user) {
      router.push(nextPage());
    }
  }, [user, loading, router]);

  const [formData, setFormData] = useState({ email: "", password: "" });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  // Lockout after too many wrong passwords: when it ends, and for which email
  const [lock, setLock] = useState<{ until: number; email: string } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [unlockedNotice, setUnlockedNotice] = useState(false);

  // Tick every second while locked; clear the lock once the time is up
  useEffect(() => {
    if (!lock) return;
    const timer = setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= lock.until) {
        setLock(null);
        setError("");
        setUnlockedNotice(true);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [lock]);

  const secondsLeft = lock ? Math.max(0, Math.ceil((lock.until - now) / 1000)) : 0;
  const countdown = (() => {
    const h = Math.floor(secondsLeft / 3600);
    const m = Math.floor((secondsLeft % 3600) / 60);
    const s = secondsLeft % 60;
    const mm = h > 0 ? String(m).padStart(2, "0") : String(m);
    return `${h > 0 ? `${h}:` : ""}${mm}:${String(s).padStart(2, "0")}`;
  })();

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    // The lock belongs to one account: keep it while that email is entered
    if (name === "email" && lock && value.trim().toLowerCase() !== lock.email) {
      setLock(null);
    }
    if (error && !lock) setError("");
    if (unlockedNotice) setUnlockedNotice(false);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError("");
    setUnlockedNotice(false);
    try {
      const result = await login(formData.email.trim(), formData.password);
      if (result?.success) {
        router.push(nextPage());
        return;
      }
      const until = result?.lockUntil ? new Date(result.lockUntil).getTime() : NaN;
      if (Number.isFinite(until) && until > Date.now()) {
        setNow(Date.now());
        setLock({ until, email: formData.email.trim().toLowerCase() });
      } else {
        setLock(null);
      }
      setError(result?.message || "Login failed");
    } catch (err) {
      console.error(err);
      setError(err.message || "Login error");
    } finally {
      setSubmitting(false);
    }
  };

  const inputClass = authInputClass();

  if (!mounted || (loading && !user)) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center bg-kc-cream" aria-busy="true">
        <Loader2 className="h-10 w-10 animate-spin text-kc-navy" aria-label="Loading" />
      </div>
    );
  }

  return (
    <AuthShell title="Welcome back" subtitle="Sign in to continue to your KiddiesCheck dashboard.">
      <form onSubmit={handleSubmit} className="space-y-5 rounded-3xl bg-white p-6 shadow-xl shadow-kc-navy/5 ring-1 ring-slate-100 sm:p-8" noValidate>
        {lock ? (
          <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-4 text-center text-red-800" role="alert">
            <Lock className="mx-auto h-6 w-6 text-red-500" aria-hidden="true" />
            <p className="mt-2 font-medium">Your account is locked after too many wrong passwords.</p>
            <p className="mt-2 text-sm">You can try again in</p>
            <p className="font-display text-4xl font-semibold tabular-nums" aria-live="off">{countdown}</p>
            <p className="mt-2 text-sm">or ask your school administrator to unlock it.</p>
          </div>
        ) : unlockedNotice ? (
          <div className="flex items-center gap-2 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm font-medium text-green-800" role="status">
            <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" /> You can sign in again now.
          </div>
        ) : error ? (
          <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800" role="alert">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" /> {error}
          </div>
        ) : null}

        <div>
          <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-slate-700">Email address</label>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <input
              id="email"
              type="email"
              name="email"
              autoComplete="email"
              inputMode="email"
              value={formData.email}
              onChange={handleChange}
              required
              className={`${inputClass} pl-11`}
              placeholder="you@school.com"
            />
          </div>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label htmlFor="password" className="block text-sm font-medium text-slate-700">Password</label>
            <Link href="/forgot-password" className="text-sm font-medium text-kc-navy hover:underline">
              Forgot password?
            </Link>
          </div>
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <input
              id="password"
              type={showPassword ? "text" : "password"}
              name="password"
              autoComplete="current-password"
              value={formData.password}
              onChange={handleChange}
              required
              className={`${inputClass} pl-11 pr-12`}
              placeholder="Enter your password"
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              aria-pressed={showPassword}
              className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-kc-navy"
            >
              {showPassword ? <EyeOff className="h-5 w-5" aria-hidden="true" /> : <Eye className="h-5 w-5" aria-hidden="true" />}
            </button>
          </div>
        </div>

        <button
          type="submit"
          className="group flex w-full items-center justify-center gap-2 rounded-full bg-kc-navy py-3.5 font-semibold text-white shadow-lg shadow-kc-navy/20 transition hover:-translate-y-0.5 hover:bg-kc-ink disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:translate-y-0"
          disabled={submitting || !!lock || !formData.email || !formData.password}
        >
          {submitting ? (
            <>
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> Signing in…
            </>
          ) : lock ? (
            `Locked (${countdown})`
          ) : (
            <>
              Sign in <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
            </>
          )}
        </button>
      </form>

      <p className="mt-6 text-center text-slate-600 lg:text-left">
        New to KiddiesCheck?{" "}
        <Link href="/register" className="font-semibold text-kc-navy hover:underline">
          Create an account
        </Link>
      </p>
    </AuthShell>
  );
}
