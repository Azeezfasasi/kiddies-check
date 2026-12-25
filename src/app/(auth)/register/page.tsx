"use client";
import React, { useCallback, useEffect, useMemo, useRef, useState, memo, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  HeartHandshake,
  ImagePlus,
  Loader2,
  Presentation,
  School,
  Trash2,
  UserPlus,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import AuthShell, { authInputClass } from "@/components/auth/AuthShell";
import { consentWording } from "@/utils/whatsapp";

type Role = "parent" | "teacher" | "school-leader";
type StepId = "about" | "role" | "children" | "school" | "password";

const ROLES: { value: Role; label: string; text: string; Icon: typeof School }[] = [
  { value: "school-leader", label: "School leader", text: "Register your school and invite your team", Icon: School },
  { value: "teacher", label: "Teacher", text: "Join your school to record and follow progress", Icon: Presentation },
  { value: "parent", label: "Parent", text: "Follow your child's learning and school news", Icon: HeartHandshake },
];

const STEP_LABELS: Record<StepId, string> = {
  about: "About you",
  role: "Your role",
  children: "Your children",
  school: "Your school",
  password: "Password",
};

const FALLBACK_CLASSES = [
  "Nursery 1", "Nursery 2", "Primary 1", "Primary 2", "Primary 3", "Primary 4", "Primary 5", "Primary 6",
  "JSS 1", "JSS 2", "JSS 3", "SS 1", "SS 2", "SS 3",
];

const MIN_PASSWORD = 6;
const MAX_LOGO_BYTES = 10 * 1024 * 1024;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface Child {
  id: number;
  firstName: string;
  lastName: string;
  className: string;
  grade: string;
}

// ---------------------------------------------------------------------------------------------
// Small building blocks

const FieldError = ({ id, message }: { id: string; message?: string }) =>
  message ? (
    <p id={id} className="mt-1.5 flex items-center gap-1 text-sm text-red-600">
      <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" /> {message}
    </p>
  ) : null;

interface FieldProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange"> {
  label: string;
  name: string;
  value: string;
  error?: string;
  hint?: string;
  optional?: boolean;
  onValue: (name: string, value: string) => void;
}

const Field = memo(function Field({ label, name, value, error, hint, optional, onValue, className = "", ...rest }: FieldProps) {
  const describedBy = [error ? `${name}-error` : "", hint ? `${name}-hint` : ""].filter(Boolean).join(" ") || undefined;
  return (
    <div className={className}>
      <label htmlFor={name} className="mb-1.5 block text-sm font-medium text-slate-700">
        {label} {optional && <span className="font-normal text-slate-400">(optional)</span>}
      </label>
      <input
        id={name}
        name={name}
        value={value}
        onChange={(e) => onValue(name, e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={authInputClass(Boolean(error))}
        {...rest}
      />
      {hint && !error && (
        <p id={`${name}-hint`} className="mt-1.5 text-xs text-slate-500">
          {hint}
        </p>
      )}
      <FieldError id={`${name}-error`} message={error} />
    </div>
  );
});

function PasswordField({
  label,
  name,
  value,
  error,
  onValue,
  autoComplete,
}: {
  label: string;
  name: string;
  value: string;
  error?: string;
  onValue: (name: string, value: string) => void;
  autoComplete: string;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div>
      <label htmlFor={name} className="mb-1.5 block text-sm font-medium text-slate-700">
        {label}
      </label>
      <div className="relative">
        <input
          id={name}
          name={name}
          type={visible ? "text" : "password"}
          value={value}
          autoComplete={autoComplete}
          onChange={(e) => onValue(name, e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${name}-error` : undefined}
          className={`${authInputClass(Boolean(error))} pr-12`}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
          aria-pressed={visible}
          className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-kc-navy"
        >
          {visible ? <EyeOff className="h-5 w-5" aria-hidden="true" /> : <Eye className="h-5 w-5" aria-hidden="true" />}
        </button>
      </div>
      <FieldError id={`${name}-error`} message={error} />
    </div>
  );
}

function passwordStrength(pw: string) {
  let score = 0;
  if (pw.length >= MIN_PASSWORD) score++;
  if (pw.length >= 10) score++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) score++;
  const labels = ["Too short", "Weak", "Fair", "Good", "Strong"];
  const colors = ["bg-red-400", "bg-red-400", "bg-amber-400", "bg-kc-leaf", "bg-kc-leaf"];
  return { score, label: labels[score], color: colors[score] };
}

// ---------------------------------------------------------------------------------------------

function RegisterContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { register } = useAuth();
  const logoInputRef = useRef<HTMLInputElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  // Invitation flow (from an email link)
  const invitationToken = searchParams?.get("invitationToken") || "";
  const invitationSchoolId = searchParams?.get("schoolId") || "";
  const invitedEmail = searchParams?.get("email") || "";
  const isInvitation = Boolean(invitationToken && invitationSchoolId);

  // "Join as a teacher" style links preselect the role
  const roleParam = searchParams?.get("role") || "";
  const initialRole = (ROLES.some((r) => r.value === roleParam) ? roleParam : "") as Role | "";

  const [form, setForm] = useState({
    firstName: "",
    lastName: "",
    email: invitedEmail,
    phone: "",
    role: initialRole,
    schoolType: "",
    schoolId: "",
    school: "",
    model: "",
    location: "",
    numberOfTeachers: "",
    numberOfStudents: "",
    password: "",
    confirmPassword: "",
    terms: false,
    whatsappConsent: false, // never ticked for them: WhatsApp needs the parent's own yes
  });
  const [children, setChildren] = useState<Child[]>([]);
  const [newChild, setNewChild] = useState({ firstName: "", lastName: "", className: "", grade: "" });
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const [stepIndex, setStepIndex] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const [invite, setInvite] = useState<{ role: string; schoolName: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [inviteProblem, setInviteProblem] = useState<{ code: string; error: string } | null>(null);

  const [schools, setSchools] = useState<{ _id: string; name: string; location?: string }[]>([]);
  const [loadingSchools, setLoadingSchools] = useState(false);
  const [classes, setClasses] = useState<string[]>([]);

  const steps: StepId[] = useMemo(() => {
    if (isInvitation) return ["about", "password"];
    if (form.role === "parent") return ["about", "role", "children", "password"];
    if (form.role === "school-leader") return ["about", "role", "school", "password"];
    return ["about", "role", "password"];
  }, [isInvitation, form.role]);
  const step = steps[Math.min(stepIndex, steps.length - 1)];
  const isLast = stepIndex >= steps.length - 1;

  // ---- data loading -------------------------------------------------------------------------

  // Check the invitation link as soon as the page opens, so an old or used link is explained
  // before anyone fills in the form. Also fills in the email when the link doesn't carry it.
  useEffect(() => {
    if (!isInvitation) return;
    const query = new URLSearchParams({ invitationToken, schoolId: invitationSchoolId, ...(invitedEmail && { email: invitedEmail }) });
    fetch(`/api/school/invitation/details?${query}`)
      .then((r) => r.json().catch(() => null))
      .then((d) => {
        if (d?.success && d.data?.email) setForm((f) => ({ ...f, email: f.email || d.data.email }));
        if (d?.success && d.data) setInvite({ role: d.data.role || "", schoolName: d.data.schoolName || "" });
        else if (d && !d.success && d.code) setInviteProblem({ code: d.code, error: d.error });
      })
      .catch(() => {});
  }, [isInvitation, invitedEmail, invitationToken, invitationSchoolId]);

  // Approved schools for teachers and parents
  useEffect(() => {
    if (!["parent", "teacher"].includes(form.role) || !form.schoolType) {
      setSchools([]);
      return;
    }
    let cancelled = false;
    setLoadingSchools(true);
    fetch(`/api/register/schools?${new URLSearchParams({ schoolType: form.schoolType })}`)
      .then((r) => r.json())
      .then((d) => !cancelled && setSchools(d?.success && Array.isArray(d.data) ? d.data : []))
      .catch(() => !cancelled && setSchools([]))
      .finally(() => !cancelled && setLoadingSchools(false));
    return () => {
      cancelled = true;
    };
  }, [form.role, form.schoolType]);

  // Class names for the parent's children: the chosen school's classes, else a general list
  useEffect(() => {
    if (form.role !== "parent") return;
    let cancelled = false;
    const query = form.schoolId ? `?schoolId=${encodeURIComponent(form.schoolId)}` : "";
    fetch(`/api/register/teacher-options${query}`)
      .then((r) => r.json())
      .then((d) => {
        const list: string[] = d?.success ? d.data?.classes || [] : [];
        if (!cancelled) setClasses(list.length ? list : FALLBACK_CLASSES);
      })
      .catch(() => !cancelled && setClasses(FALLBACK_CLASSES));
    return () => {
      cancelled = true;
    };
  }, [form.role, form.schoolId]);

  // ---- field updates ------------------------------------------------------------------------

  const clearError = (name: string) => setErrors((e) => (e[name] ? { ...e, [name]: "" } : e));

  const setValue = useCallback((name: string, value: string) => {
    setForm((f) => {
      const next = { ...f, [name]: value };
      // A school picked for one role or school type isn't valid for another
      if (name === "role" || name === "schoolType") next.schoolId = "";
      return next;
    });
    setErrors((e) => (e[name] ? { ...e, [name]: "" } : e));
    setFormError("");
  }, []);

  const pickLogo = (file?: File | null) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setErrors((e) => ({ ...e, schoolLogo: "Please choose an image (PNG, JPG, GIF or WebP)" }));
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      setErrors((e) => ({ ...e, schoolLogo: "The logo must be smaller than 10MB" }));
      return;
    }
    setLogoFile(file);
    const reader = new FileReader();
    reader.onloadend = () => setLogoPreview(String(reader.result));
    reader.readAsDataURL(file);
    clearError("schoolLogo");
  };

  const childReady = newChild.firstName.trim() && newChild.lastName.trim() && newChild.className;

  const addChild = () => {
    if (!childReady) {
      setErrors((e) => ({
        ...e,
        childFirstName: newChild.firstName.trim() ? "" : "Enter your child's first name",
        childLastName: newChild.lastName.trim() ? "" : "Enter your child's last name",
        childClass: newChild.className ? "" : "Choose a class",
      }));
      return false;
    }
    setChildren((list) => [
      ...list,
      {
        id: Date.now(),
        firstName: newChild.firstName.trim(),
        lastName: newChild.lastName.trim(),
        className: newChild.className,
        grade: newChild.grade.trim(),
      },
    ]);
    setNewChild({ firstName: "", lastName: "", className: "", grade: "" });
    setErrors((e) => ({ ...e, childFirstName: "", childLastName: "", childClass: "", children: "" }));
    return true;
  };

  // ---- validation ---------------------------------------------------------------------------

  const validate = (id: StepId): Record<string, string> => {
    const e: Record<string, string> = {};
    if (id === "about") {
      if (form.firstName.trim().length < 2) e.firstName = "Enter your first name (at least 2 letters)";
      if (form.lastName.trim().length < 2) e.lastName = "Enter your last name (at least 2 letters)";
      if (!isInvitation && !EMAIL_RE.test(form.email.trim())) e.email = "Enter a valid email address";
      if (form.phone.replace(/\D/g, "").length < 7) e.phone = "Enter a phone number we can reach you on";
    }
    if (id === "role") {
      if (!form.role) e.role = "Choose how you'll use KiddiesCheck";
      if (["parent", "teacher"].includes(form.role)) {
        if (!form.schoolType) e.schoolType = "Choose a school type";
        else if (!form.schoolId) e.schoolId = "Choose your school";
      }
    }
    if (id === "children" && children.length === 0) {
      e.children = "Add at least one child";
    }
    if (id === "school") {
      if (!form.school.trim()) e.school = "Enter your school's name";
      if (!form.model) e.model = "Choose the school model";
      if (!form.location.trim()) e.location = "Enter your school's location";
      if (!(Number(form.numberOfTeachers) > 0)) e.numberOfTeachers = "Enter the number of teachers";
      if (!(Number(form.numberOfStudents) > 0)) e.numberOfStudents = "Enter the number of students";
      if (!logoFile) e.schoolLogo = "Upload your school logo";
    }
    if (id === "password") {
      if (form.password.length < MIN_PASSWORD) e.password = `Use at least ${MIN_PASSWORD} characters`;
      if (!form.confirmPassword) e.confirmPassword = "Re-enter your password";
      else if (form.password !== form.confirmPassword) e.confirmPassword = "The passwords don't match";
      if (!isInvitation && !form.terms) e.terms = "Please accept the terms to continue";
    }
    return e;
  };

  const focusFirstError = () =>
    requestAnimationFrame(() => {
      cardRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    });

  // ---- navigation ---------------------------------------------------------------------------

  const goNext = () => {
    // A child typed in full but not yet added counts
    if (step === "children" && children.length === 0 && childReady) addChild();
    const stepErrors = step === "children" && childReady ? {} : validate(step);
    if (Object.values(stepErrors).some(Boolean)) {
      setErrors(stepErrors);
      focusFirstError();
      return;
    }
    setErrors({});
    setStepIndex((i) => Math.min(i + 1, steps.length - 1));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const goBack = () => {
    setErrors({});
    setFormError("");
    setStepIndex((i) => Math.max(i - 1, 0));
  };

  const submit = async () => {
    // Re-check every step, in case something was skipped
    for (let i = 0; i < steps.length; i++) {
      const stepErrors = validate(steps[i]);
      if (Object.values(stepErrors).some(Boolean)) {
        setStepIndex(i);
        setErrors(stepErrors);
        focusFirstError();
        return;
      }
    }

    setSubmitting(true);
    setFormError("");
    try {
      if (isInvitation) {
        const res = await fetch("/api/school/invitation/accept", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            invitationToken,
            schoolId: invitationSchoolId,
            firstName: form.firstName.trim(),
            lastName: form.lastName.trim(),
            email: form.email,
            phone: form.phone.trim(),
            password: form.password,
            confirmPassword: form.confirmPassword,
            whatsappConsent: invite?.role === "parent" && form.whatsappConsent,
          }),
        });
        const data = await res.json();
        if (!data.success && data.code) {
          setInviteProblem({ code: data.code, error: data.error });
          return;
        }
        if (!data.success) throw new Error(data.error || data.message || "We couldn't accept this invitation");
        if (data.data?.token) {
          localStorage.setItem("token", data.data.token);
          if (data.data.user?._id) localStorage.setItem("userId", data.data.user._id);
          if (data.data.user?.role) localStorage.setItem("userRole", data.data.user.role);
          else localStorage.removeItem("userRole");
          if (data.data.user?.schoolId) localStorage.setItem("schoolId", data.data.user.schoolId);
        }
        // Full load so the app starts with the new session
        window.location.assign("/dashboard");
        return;
      }

      let schoolLogo = "";
      if (form.role === "school-leader" && logoFile) {
        const upload = new FormData();
        upload.append("file", logoFile);
        upload.append("folder", "rayob/school-logos");
        const res = await fetch("/api/upload", { method: "POST", body: upload });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.success) throw new Error(data?.error || "We couldn't upload your logo. Please try again.");
        schoolLogo = data.url;
      }

      const email = form.email.trim().toLowerCase();
      const result = await register({
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        email,
        phone: form.phone.trim(),
        whatsappConsent: form.role === "parent" && form.whatsappConsent,
        role: form.role,
        password: form.password,
        confirmPassword: form.confirmPassword,
        schoolType: form.schoolType || undefined,
        schoolId: ["parent", "teacher"].includes(form.role) ? form.schoolId : undefined,
        ...(form.role === "school-leader"
          ? {
              school: form.school.trim(),
              location: form.location.trim(),
              model: form.model,
              numberOfTeachers: Number(form.numberOfTeachers),
              numberOfStudents: Number(form.numberOfStudents),
              schoolLogo,
            }
          : {}),
        children:
          form.role === "parent"
            ? children.map(({ firstName, lastName, className, grade }) => ({ firstName, lastName, className, grade }))
            : undefined,
      });

      if (!result?.success) throw new Error(result?.message || "Registration failed. Please try again.");
      router.push(`/register/verify-otp?email=${encodeURIComponent(email)}`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
      cardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    } finally {
      setSubmitting(false);
    }
  };

  // ---- render -------------------------------------------------------------------------------

  const strength = passwordStrength(form.password);
  const selectClass = (err?: string) => `${authInputClass(Boolean(err))} appearance-none bg-[length:1.25rem] bg-[right_0.75rem_center] bg-no-repeat pr-10`;
  const chevron = {
    backgroundImage:
      "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%2364748b' stroke-width='2'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")",
  };

  // An invitation link that can't be used: explain why instead of showing the form
  if (inviteProblem) {
    const accepted = inviteProblem.code === "accepted";
    return (
      <AuthShell
        title={accepted ? "You've already joined" : "This invitation link can't be used"}
        subtitle={accepted ? "Sign in to get to your school's dashboard." : "Nothing is wrong with your account. This link just isn't the current one."}
      >
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900" role="alert">
          <p className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{inviteProblem.error}</span>
          </p>
        </div>
        {inviteProblem.code === "replaced" && (
          <ul className="mt-4 list-disc space-y-1 pl-5 text-sm text-slate-600">
            <li>Search your inbox for &ldquo;invited to join&rdquo; and open the newest email.</li>
            <li>Check your spam or promotions folder too.</li>
            <li>Still stuck? Ask your school to resend the invitation from their Members page.</li>
          </ul>
        )}
        <div className="mt-6 flex flex-wrap gap-2">
          <Link
            href={`/login${invitedEmail ? `?email=${encodeURIComponent(invitedEmail)}` : ""}`}
            className="inline-flex items-center justify-center gap-2 rounded-full bg-kc-navy px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-kc-ink"
          >
            Sign in
          </Link>
          <Link
            href="/"
            className="inline-flex items-center justify-center gap-2 rounded-full border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-kc-navy transition hover:border-kc-navy/30"
          >
            Back to the website
          </Link>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      wide
      title={isInvitation ? "Complete your profile" : "Create your account"}
      subtitle={isInvitation ? "Set up your details to join your school on KiddiesCheck." : "It only takes a few minutes to get started."}
    >
      {/* Progress */}
      <ol className="mb-6 flex items-center gap-2" aria-label="Registration progress">
        {steps.map((id, i) => {
          const done = i < stepIndex;
          const current = i === stepIndex;
          return (
            <li key={id} className="flex flex-1 items-center gap-2" aria-current={current ? "step" : undefined}>
              <span
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold transition-colors duration-300 ${
                  done ? "bg-kc-leaf text-white" : current ? "bg-kc-navy text-white ring-4 ring-kc-navy/15" : "bg-white text-slate-400 ring-1 ring-slate-200"
                }`}
              >
                {done ? <Check className="h-4 w-4" aria-hidden="true" /> : i + 1}
              </span>
              <span className={`hidden text-sm font-medium sm:block ${current ? "text-kc-ink" : "text-slate-500"}`}>{STEP_LABELS[id]}</span>
              <span className="sr-only">{done ? " (done)" : ""}</span>
              {i < steps.length - 1 && (
                <span className="h-0.5 flex-1 overflow-hidden rounded-full bg-slate-200" aria-hidden="true">
                  <span className={`block h-full bg-kc-leaf transition-all duration-500 ${done ? "w-full" : "w-0"}`} />
                </span>
              )}
            </li>
          );
        })}
      </ol>

      <div ref={cardRef} className="scroll-mt-24 rounded-3xl bg-white p-6 shadow-xl shadow-kc-navy/5 ring-1 ring-slate-100 sm:p-8">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-kc-leaf">
          Step {stepIndex + 1} of {steps.length}
        </p>

        {formError && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800" role="alert">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" /> {formError}
          </div>
        )}

        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (isLast) submit();
            else goNext();
          }}
        >
          <div key={step} className="mt-4 space-y-5 motion-safe:animate-kc-fade-up">
            {/* ---- About you ---- */}
            {step === "about" && (
              <>
                <h2 className="font-display text-2xl font-semibold text-kc-ink">Tell us about yourself</h2>
                <div className="grid gap-5 sm:grid-cols-2">
                  <Field label="First name" name="firstName" value={form.firstName} error={errors.firstName} onValue={setValue} autoComplete="given-name" placeholder="Ada" />
                  <Field label="Last name" name="lastName" value={form.lastName} error={errors.lastName} onValue={setValue} autoComplete="family-name" placeholder="Okafor" />
                </div>
                <Field
                  label="Email address"
                  name="email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  value={form.email}
                  error={errors.email}
                  onValue={setValue}
                  disabled={isInvitation}
                  hint={isInvitation ? "This is the email your invitation was sent to." : "We'll send a code here to confirm it's you."}
                  placeholder="you@school.com"
                />
                <Field
                  label="Phone number"
                  name="phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  value={form.phone}
                  error={errors.phone}
                  onValue={setValue}
                  hint="Include your country code, e.g. +234"
                  placeholder="+234 800 000 0000"
                />
              </>
            )}

            {/* ---- Role and school ---- */}
            {step === "role" && (
              <>
                <h2 className="font-display text-2xl font-semibold text-kc-ink">How will you use KiddiesCheck?</h2>
                <fieldset>
                  <legend className="sr-only">Your role</legend>
                  <div className="grid gap-3 sm:grid-cols-3">
                    {ROLES.map(({ value, label, text, Icon }) => {
                      const selected = form.role === value;
                      return (
                        <label
                          key={value}
                          className={`relative flex cursor-pointer flex-col rounded-2xl border-2 p-4 transition-all duration-200 focus-within:ring-4 focus-within:ring-kc-sun/40 ${
                            selected ? "border-kc-navy bg-kc-sky/60 shadow-md" : "border-slate-200 hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-sm"
                          }`}
                        >
                          <input
                            type="radio"
                            name="role"
                            value={value}
                            checked={selected}
                            onChange={() => setValue("role", value)}
                            aria-invalid={errors.role ? true : undefined}
                            className="sr-only"
                          />
                          <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${selected ? "bg-kc-navy text-white" : "bg-kc-cream text-kc-navy"}`}>
                            <Icon className="h-5 w-5" aria-hidden="true" />
                          </span>
                          <span className="mt-3 font-semibold text-kc-ink">{label}</span>
                          <span className="mt-1 text-xs leading-relaxed text-slate-500">{text}</span>
                          {selected && (
                            <span className="absolute right-3 top-3 flex h-6 w-6 items-center justify-center rounded-full bg-kc-leaf text-white">
                              <Check className="h-4 w-4" aria-hidden="true" />
                            </span>
                          )}
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
                <FieldError id="role-error" message={errors.role} />
                <p className="text-xs text-slate-500">Learning specialists and other staff join through an invitation from their school.</p>

                {["parent", "teacher"].includes(form.role) && (
                  <div className="space-y-5 border-t border-slate-100 pt-5">
                    <fieldset>
                      <legend className="mb-2 text-sm font-medium text-slate-700">What kind of school is it?</legend>
                      <div className="grid gap-3 sm:grid-cols-2">
                        {[
                          { value: "my-childs-school", label: form.role === "parent" ? "My child's school" : "A school", text: "A private or public school" },
                          { value: "home-school", label: "Home school", text: "Home-based learning" },
                        ].map((opt) => (
                          <label
                            key={opt.value}
                            className={`flex cursor-pointer items-start gap-3 rounded-xl border-2 p-3.5 transition focus-within:ring-4 focus-within:ring-kc-sun/40 ${
                              form.schoolType === opt.value ? "border-kc-navy bg-kc-sky/60" : "border-slate-200 hover:border-slate-300"
                            }`}
                          >
                            <input
                              type="radio"
                              name="schoolType"
                              value={opt.value}
                              checked={form.schoolType === opt.value}
                              onChange={() => setValue("schoolType", opt.value)}
                              aria-invalid={errors.schoolType ? true : undefined}
                              className="mt-1 h-4 w-4 accent-[#1e3a8a]"
                            />
                            <span>
                              <span className="block text-sm font-semibold text-kc-ink">{opt.label}</span>
                              <span className="text-xs text-slate-500">{opt.text}</span>
                            </span>
                          </label>
                        ))}
                      </div>
                      <FieldError id="schoolType-error" message={errors.schoolType} />
                    </fieldset>

                    {form.schoolType && (
                      <div>
                        <label htmlFor="schoolId" className="mb-1.5 block text-sm font-medium text-slate-700">
                          Your school
                        </label>
                        <select
                          id="schoolId"
                          name="schoolId"
                          value={form.schoolId}
                          onChange={(e) => setValue("schoolId", e.target.value)}
                          disabled={loadingSchools || schools.length === 0}
                          aria-invalid={errors.schoolId ? true : undefined}
                          aria-describedby={errors.schoolId ? "schoolId-error" : undefined}
                          className={selectClass(errors.schoolId)}
                          style={chevron}
                        >
                          <option value="">{loadingSchools ? "Loading schools…" : schools.length === 0 ? "No schools found" : "Choose your school"}</option>
                          {schools.map((s) => (
                            <option key={s._id} value={s._id}>
                              {s.name}
                              {s.location ? ` (${s.location})` : ""}
                            </option>
                          ))}
                        </select>
                        <FieldError id="schoolId-error" message={errors.schoolId} />
                        {!loadingSchools && schools.length === 0 && (
                          <p className="mt-1.5 text-sm text-amber-700">
                            We couldn&apos;t find a school of this type yet. Try the other type, or ask your school to register first.
                          </p>
                        )}
                        <p className="mt-1.5 text-xs text-slate-500">An administrator approves new accounts before they can see school information.</p>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}

            {/* ---- Parent: children ---- */}
            {step === "children" && (
              <>
                <div>
                  <h2 className="font-display text-2xl font-semibold text-kc-ink">Your children</h2>
                  <p className="mt-1 text-sm text-slate-600">Add each child at this school. The school will confirm them.</p>
                </div>

                {children.length > 0 && (
                  <ul className="space-y-2">
                    {children.map((c) => (
                      <li key={c.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-kc-cream/50 px-4 py-3 motion-safe:animate-kc-fade-up">
                        <span className="min-w-0">
                          <span className="block truncate font-medium text-kc-ink">
                            {c.firstName} {c.lastName}
                          </span>
                          <span className="text-sm text-slate-500">
                            {c.className}
                            {c.grade ? ` · ${c.grade}` : ""}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setChildren((list) => list.filter((x) => x.id !== c.id))}
                          aria-label={`Remove ${c.firstName} ${c.lastName}`}
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-red-600 transition hover:bg-red-50"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}

                <div
                  className="space-y-4 rounded-2xl border border-dashed border-kc-navy/25 bg-kc-sky/30 p-4 sm:p-5"
                  onKeyDown={(e) => {
                    // Enter adds the child instead of moving to the next step
                    if (e.key === "Enter" && (e.target as HTMLElement).tagName !== "BUTTON") {
                      e.preventDefault();
                      addChild();
                    }
                  }}
                >
                  <p className="text-sm font-semibold text-kc-ink">{children.length ? "Add another child" : "Add a child"}</p>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field
                      label="First name"
                      name="childFirstName"
                      value={newChild.firstName}
                      error={errors.childFirstName}
                      onValue={(_, v) => {
                        setNewChild((c) => ({ ...c, firstName: v }));
                        clearError("childFirstName");
                      }}
                    />
                    <Field
                      label="Last name"
                      name="childLastName"
                      value={newChild.lastName}
                      error={errors.childLastName}
                      onValue={(_, v) => {
                        setNewChild((c) => ({ ...c, lastName: v }));
                        clearError("childLastName");
                      }}
                    />
                    <div>
                      <label htmlFor="childClass" className="mb-1.5 block text-sm font-medium text-slate-700">
                        Class
                      </label>
                      <select
                        id="childClass"
                        value={newChild.className}
                        onChange={(e) => {
                          setNewChild((c) => ({ ...c, className: e.target.value }));
                          clearError("childClass");
                        }}
                        aria-invalid={errors.childClass ? true : undefined}
                        aria-describedby={errors.childClass ? "childClass-error" : undefined}
                        className={selectClass(errors.childClass)}
                        style={chevron}
                      >
                        <option value="">Choose a class</option>
                        {classes.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                      <FieldError id="childClass-error" message={errors.childClass} />
                    </div>
                    <Field
                      label="Age"
                      name="childGrade"
                      optional
                      value={newChild.grade}
                      onValue={(_, v) => setNewChild((c) => ({ ...c, grade: v }))}
                      placeholder="e.g. 7 years"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={addChild}
                    className="inline-flex items-center gap-2 rounded-full border border-kc-navy/20 bg-white px-5 py-2.5 text-sm font-semibold text-kc-navy transition hover:-translate-y-0.5 hover:shadow-md"
                  >
                    <UserPlus className="h-4 w-4" aria-hidden="true" /> Add child
                  </button>
                </div>
                <FieldError id="children-error" message={errors.children} />
              </>
            )}

            {/* ---- School leader: school ---- */}
            {step === "school" && (
              <>
                <div>
                  <h2 className="font-display text-2xl font-semibold text-kc-ink">About your school</h2>
                  <p className="mt-1 text-sm text-slate-600">We&apos;ll review your school before it goes live. You can change these details later.</p>
                </div>
                <Field label="School name" name="school" value={form.school} error={errors.school} onValue={setValue} placeholder="e.g. St. Mary's Academy" autoComplete="organization" />
                <div className="grid gap-5 sm:grid-cols-2">
                  <div>
                    <label htmlFor="model" className="mb-1.5 block text-sm font-medium text-slate-700">
                      School model
                    </label>
                    <select
                      id="model"
                      name="model"
                      value={form.model}
                      onChange={(e) => setValue("model", e.target.value)}
                      aria-invalid={errors.model ? true : undefined}
                      aria-describedby={errors.model ? "model-error" : undefined}
                      className={selectClass(errors.model)}
                      style={chevron}
                    >
                      <option value="">Choose a model</option>
                      <option value="primary">Primary school</option>
                      <option value="secondary">Secondary school</option>
                      <option value="both">Primary and secondary</option>
                    </select>
                    <FieldError id="model-error" message={errors.model} />
                  </div>
                  <Field label="Location" name="location" value={form.location} error={errors.location} onValue={setValue} placeholder="e.g. Ikeja, Lagos" />
                  <Field label="Number of teachers" name="numberOfTeachers" type="number" inputMode="numeric" min={1} value={form.numberOfTeachers} error={errors.numberOfTeachers} onValue={setValue} placeholder="e.g. 25" />
                  <Field label="Number of students" name="numberOfStudents" type="number" inputMode="numeric" min={1} value={form.numberOfStudents} error={errors.numberOfStudents} onValue={setValue} placeholder="e.g. 400" />
                </div>

                <div>
                  <span id="logo-label" className="mb-1.5 block text-sm font-medium text-slate-700">
                    School logo
                  </span>
                  <button
                    type="button"
                    aria-labelledby="logo-label"
                    aria-describedby={errors.schoolLogo ? "schoolLogo-error" : "logo-hint"}
                    aria-invalid={errors.schoolLogo ? true : undefined}
                    onClick={() => logoInputRef.current?.click()}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragging(true);
                    }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragging(false);
                      pickLogo(e.dataTransfer.files?.[0]);
                    }}
                    className={`flex w-full items-center gap-4 rounded-2xl border-2 border-dashed p-4 text-left transition ${
                      errors.schoolLogo ? "border-red-300 bg-red-50" : dragging ? "border-kc-navy bg-kc-sky/60" : "border-slate-200 hover:border-kc-navy/40 hover:bg-kc-cream/60"
                    }`}
                  >
                    {logoPreview ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={logoPreview} alt="" className="h-16 w-16 shrink-0 rounded-xl bg-white object-contain ring-1 ring-slate-200" />
                    ) : (
                      <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-kc-cream text-kc-navy">
                        <ImagePlus className="h-7 w-7" aria-hidden="true" />
                      </span>
                    )}
                    <span>
                      <span className="block text-sm font-semibold text-kc-ink">{logoFile ? logoFile.name : "Upload your logo"}</span>
                      <span id="logo-hint" className="text-xs text-slate-500">
                        {logoFile ? "Click to change" : "Click or drag an image here · PNG, JPG, GIF or WebP, up to 10MB"}
                      </span>
                    </span>
                  </button>
                  <input ref={logoInputRef} type="file" accept="image/*" className="hidden" onChange={(e) => pickLogo(e.target.files?.[0])} />
                  <FieldError id="schoolLogo-error" message={errors.schoolLogo} />
                </div>
              </>
            )}

            {/* ---- Password ---- */}
            {step === "password" && (
              <>
                <h2 className="font-display text-2xl font-semibold text-kc-ink">Choose a password</h2>
                <div>
                  <PasswordField label="Password" name="password" value={form.password} error={errors.password} onValue={setValue} autoComplete="new-password" />
                  {form.password && !errors.password && (
                    <div className="mt-2 flex items-center gap-3" aria-live="polite">
                      <span className="flex h-1.5 flex-1 gap-1" aria-hidden="true">
                        {[1, 2, 3, 4].map((n) => (
                          <span key={n} className={`h-full flex-1 rounded-full transition-colors ${strength.score >= n ? strength.color : "bg-slate-200"}`} />
                        ))}
                      </span>
                      <span className="text-xs font-medium text-slate-600">{strength.label}</span>
                    </div>
                  )}
                  <p className="mt-1.5 text-xs text-slate-500">
                    At least {MIN_PASSWORD} characters. Longer, with a mix of letters, numbers and symbols, is stronger.
                  </p>
                </div>
                <PasswordField label="Confirm password" name="confirmPassword" value={form.confirmPassword} error={errors.confirmPassword} onValue={setValue} autoComplete="new-password" />

                {(isInvitation ? invite?.role === "parent" : form.role === "parent") && (
                  <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-4">
                    <input
                      type="checkbox"
                      checked={form.whatsappConsent}
                      onChange={(e) => setForm((f) => ({ ...f, whatsappConsent: e.target.checked }))}
                      className="mt-0.5 h-5 w-5 shrink-0 rounded accent-[#1e3a8a]"
                    />
                    <span className="text-sm text-slate-700">
                      <span className="font-semibold text-kc-ink">WhatsApp alerts (optional)</span>
                      <span className="mt-0.5 block">{consentWording(isInvitation ? invite?.schoolName : schools.find((x) => x._id === form.schoolId)?.name)}</span>
                      <span className="mt-1 block text-xs text-slate-500">Sent to the phone number above. You can change this later in your profile.</span>
                    </span>
                  </label>
                )}

                {!isInvitation && (
                  <div>
                    <label className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 ${errors.terms ? "border-red-300 bg-red-50" : "border-slate-200 bg-kc-cream/50"}`}>
                      <input
                        type="checkbox"
                        checked={form.terms}
                        onChange={(e) => {
                          setForm((f) => ({ ...f, terms: e.target.checked }));
                          clearError("terms");
                        }}
                        aria-invalid={errors.terms ? true : undefined}
                        aria-describedby={errors.terms ? "terms-error" : undefined}
                        className="mt-0.5 h-5 w-5 shrink-0 rounded accent-[#1e3a8a]"
                      />
                      <span className="text-sm text-slate-700">
                        I agree to the{" "}
                        <Link href="/terms" target="_blank" className="font-semibold text-kc-navy hover:underline">
                          Terms &amp; Conditions
                        </Link>{" "}
                        and{" "}
                        <Link href="/privacy" target="_blank" className="font-semibold text-kc-navy hover:underline">
                          Privacy Policy
                        </Link>
                      </span>
                    </label>
                    <FieldError id="terms-error" message={errors.terms} />
                  </div>
                )}
              </>
            )}
          </div>

          {/* Navigation */}
          <div className="mt-8 flex items-center gap-3 border-t border-slate-100 pt-6">
            {stepIndex > 0 && (
              <button
                type="button"
                onClick={goBack}
                disabled={submitting}
                className="inline-flex items-center gap-2 rounded-full px-5 py-3 font-semibold text-slate-600 transition hover:bg-slate-100 disabled:opacity-50"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back
              </button>
            )}
            <button
              type="submit"
              disabled={submitting}
              className="group ml-auto inline-flex items-center gap-2 rounded-full bg-kc-navy px-7 py-3 font-semibold text-white shadow-lg shadow-kc-navy/20 transition hover:-translate-y-0.5 hover:bg-kc-ink disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:translate-y-0"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> {isInvitation ? "Joining…" : "Creating account…"}
                </>
              ) : isLast ? (
                <>
                  {isInvitation ? "Join school" : "Create account"} <Check className="h-4 w-4" aria-hidden="true" />
                </>
              ) : (
                <>
                  Continue <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
                </>
              )}
            </button>
          </div>
        </form>
      </div>

      <p className="mt-6 text-center text-slate-600 lg:text-left">
        Already have an account?{" "}
        <Link href="/login" className="font-semibold text-kc-navy hover:underline">
          Sign in
        </Link>
      </p>
    </AuthShell>
  );
}

export default function Register() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[60vh] items-center justify-center bg-kc-cream">
          <Loader2 className="h-10 w-10 animate-spin text-kc-navy" aria-label="Loading" />
        </div>
      }
    >
      <RegisterContent />
    </Suspense>
  );
}
