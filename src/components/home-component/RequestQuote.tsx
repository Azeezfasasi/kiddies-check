"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { AlertCircle, CalendarCheck2, Check, CheckCircle2, Clock, Loader2, MonitorPlay, Send, ShieldCheck, Sparkles } from "lucide-react";
import { displayFont } from "@/components/home-component/landing/fonts";
import {
  CONTACT_ROLES,
  CURRENT_SYSTEMS,
  DEMO_FORMATS,
  INTERESTS,
  REFERRALS,
  SCHOOL_LEVELS,
  STUDENT_COUNTS,
  TEACHER_COUNTS,
  TIME_SLOTS,
} from "@/utils/demoRequest";

const EMPTY = {
  name: "",
  role: "",
  email: "",
  phone: "",
  whatsapp: true,
  schoolName: "",
  schoolLevels: [] as string[],
  location: "",
  country: "Nigeria",
  studentCount: "",
  teacherCount: "",
  interests: [] as string[],
  currentSystem: "",
  demoFormat: "Online video call",
  preferredDate: "",
  preferredTime: "",
  referral: "",
  message: "",
  website: "", // hidden from people; bots fill it in
};

const input =
  "w-full rounded-xl border bg-white px-4 py-3 text-kc-ink placeholder-slate-400 shadow-sm transition focus:outline-none focus:ring-2";
const inputTone = (bad: boolean) => (bad ? "border-red-400 focus:ring-red-200" : "border-slate-200 focus:border-kc-navy focus:ring-kc-navy/20");

/** Tomorrow in the visitor's time zone, as YYYY-MM-DD (the earliest demo day). */
const tomorrow = () => {
  const d = new Date(Date.now() + 86400000);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

function Section({ step, title, hint, children }: { step: number; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <fieldset className="border-t border-slate-100 pt-6 first:border-t-0 first:pt-0">
      <legend className="flex items-center gap-3">
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-kc-navy text-xs font-bold text-white">{step}</span>
        <span className="font-display text-xl font-semibold text-kc-ink">{title}</span>
      </legend>
      {hint && <p className="mt-1 pl-10 text-sm text-slate-500">{hint}</p>}
      <div className="mt-4 space-y-4">{children}</div>
    </fieldset>
  );
}

function Chips({ options, value, onToggle, label }: { options: readonly string[]; value: string[]; onToggle: (o: string) => void; label: string }) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={label}>
      {options.map((o) => {
        const on = value.includes(o);
        return (
          <button
            key={o}
            type="button"
            aria-pressed={on}
            onClick={() => onToggle(o)}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-sm font-medium transition ${
              on ? "border-kc-navy bg-kc-navy text-white" : "border-slate-200 bg-white text-slate-700 hover:border-kc-navy/40"
            }`}
          >
            {on && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
            {o}
          </button>
        );
      })}
    </div>
  );
}

export default function RequestQuote() {
  const [form, setForm] = useState(EMPTY);
  const [touched, setTouched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<{ name: string; email: string } | null>(null);

  const set = (name: keyof typeof EMPTY, value: unknown) => {
    setForm((f) => ({ ...f, [name]: value }));
    setError("");
  };
  const toggle = (name: "schoolLevels" | "interests", value: string) =>
    setForm((f) => {
      const list = f[name];
      return { ...f, [name]: list.includes(value) ? list.filter((v) => v !== value) : [...list, value] };
    });

  const missing = useMemo(() => {
    const m: Record<string, boolean> = {};
    if (form.name.trim().length < 2) m.name = true;
    if (!form.role) m.role = true;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) m.email = true;
    if (form.phone.replace(/\D/g, "").length < 7) m.phone = true;
    if (form.schoolName.trim().length < 2) m.schoolName = true;
    if (form.schoolLevels.length === 0) m.schoolLevels = true;
    if (!form.location.trim()) m.location = true;
    if (!form.studentCount) m.studentCount = true;
    if (form.interests.length === 0) m.interests = true;
    if (!form.demoFormat) m.demoFormat = true;
    return m;
  }, [form]);
  const bad = (k: string) => touched && missing[k];

  const handleSubmit = async (e) => {
    e.preventDefault();
    setTouched(true);
    if (Object.keys(missing).length) {
      setError("Please fill in the highlighted fields.");
      // Wait for the highlighted fields to render, then move to the first one
      requestAnimationFrame(() => document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.message || "We couldn't send your request.");
      setDone({ name: form.name.trim().split(" ")[0], email: form.email.trim() });
      setForm(EMPTY);
      setTouched(false);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const label = (text: string, htmlFor: string, optional = false) => (
    <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-medium text-slate-700">
      {text} {optional && <span className="font-normal text-slate-400">(optional)</span>}
    </label>
  );

  return (
    <section className={`${displayFont.variable} bg-kc-cream`} id="request-demo">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:px-6 sm:py-16 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-14 lg:px-8">
        {/* What to expect */}
        <aside className="lg:sticky lg:top-28 lg:self-start">
          <p className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-kc-leaf">
            <span className="h-px w-6 bg-kc-leaf" aria-hidden="true" /> Book a demo
          </p>
          <h1 className="mt-3 font-display text-4xl font-semibold leading-tight tracking-tight text-kc-ink sm:text-5xl">See KiddiesCheck at your school</h1>
          <p className="mt-4 text-lg leading-relaxed text-slate-600">
            Tell us a little about your school and we&apos;ll walk you through the parts that matter to you, with your own classes and questions in mind.
          </p>
          <ul className="mt-8 space-y-4">
            {[
              { Icon: MonitorPlay, title: "A 30-minute guided tour", text: "Online, by phone, or at your school. Whatever suits your team." },
              { Icon: Sparkles, title: "Shaped around your school", text: "We focus on the tools you pick, from attendance to report cards." },
              { Icon: Clock, title: "We reply within one working day", text: "To agree a time that works for you." },
              { Icon: ShieldCheck, title: "No obligation", text: "Ask anything. There's no pressure to sign up." },
            ].map(({ Icon, title, text }) => (
              <li key={title} className="flex gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-kc-navy shadow-sm ring-1 ring-slate-100">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span>
                  <span className="block font-semibold text-kc-ink">{title}</span>
                  <span className="text-sm text-slate-600">{text}</span>
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-8 text-sm text-slate-500">
            Prefer to talk now? Call <a href="tel:+2348138386301" className="font-semibold text-kc-navy">+234 813 838 6301</a> or email{" "}
            <a href="mailto:info@kiddiescheck.org" className="font-semibold text-kc-navy">info@kiddiescheck.org</a>.
          </p>
        </aside>

        {/* Form */}
        <div>
          {done ? (
            <div className="rounded-3xl bg-white p-8 text-center shadow-xl shadow-kc-navy/5 ring-1 ring-slate-100 sm:p-12" role="status">
              <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
                <CheckCircle2 className="h-9 w-9" aria-hidden="true" />
              </span>
              <h2 className="mt-5 font-display text-3xl font-semibold text-kc-ink">Thank you{done.name ? `, ${done.name}` : ""}!</h2>
              <p className="mx-auto mt-2 max-w-md text-slate-600">
                Your demo request is in. We&apos;ve sent a confirmation to <span className="font-semibold text-kc-ink">{done.email}</span>, and we&apos;ll be in touch within one working day to agree a time.
              </p>
              <div className="mt-8 flex flex-wrap justify-center gap-3">
                <Link href="/" className="inline-flex items-center rounded-full border border-kc-navy/20 bg-white px-6 py-3 font-semibold text-kc-navy transition hover:-translate-y-0.5">
                  Back to home
                </Link>
                <Link href="/register?role=school-leader" className="inline-flex items-center gap-2 rounded-full bg-kc-navy px-6 py-3 font-semibold text-white shadow-lg shadow-kc-navy/20 transition hover:-translate-y-0.5 hover:bg-kc-ink">
                  Register your school now
                </Link>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="space-y-6 rounded-3xl bg-white p-5 shadow-xl shadow-kc-navy/5 ring-1 ring-slate-100 sm:p-8">
              {/* Honeypot */}
              <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
                <label htmlFor="website">Website</label>
                <input id="website" tabIndex={-1} autoComplete="off" value={form.website} onChange={(e) => set("website", e.target.value)} />
              </div>

              <Section step={1} title="About you">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    {label("Full name", "rq-name")}
                    <input id="rq-name" value={form.name} onChange={(e) => set("name", e.target.value)} autoComplete="name" aria-invalid={bad("name") || undefined} className={`${input} ${inputTone(!!bad("name"))}`} placeholder="Ada Okafor" />
                  </div>
                  <div>
                    {label("Your role", "rq-role")}
                    <select id="rq-role" value={form.role} onChange={(e) => set("role", e.target.value)} aria-invalid={bad("role") || undefined} className={`${input} ${inputTone(!!bad("role"))}`}>
                      <option value="">Choose your role</option>
                      {CONTACT_ROLES.map((r) => (
                        <option key={r}>{r}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    {label("Email address", "rq-email")}
                    <input id="rq-email" type="email" inputMode="email" value={form.email} onChange={(e) => set("email", e.target.value)} autoComplete="email" aria-invalid={bad("email") || undefined} className={`${input} ${inputTone(!!bad("email"))}`} placeholder="you@school.com" />
                  </div>
                  <div>
                    {label("Phone number", "rq-phone")}
                    <input id="rq-phone" type="tel" inputMode="tel" value={form.phone} onChange={(e) => set("phone", e.target.value)} autoComplete="tel" aria-invalid={bad("phone") || undefined} className={`${input} ${inputTone(!!bad("phone"))}`} placeholder="+234 800 000 0000" />
                    <label className="mt-2 flex cursor-pointer items-center gap-2 text-sm text-slate-600">
                      <input type="checkbox" checked={form.whatsapp} onChange={(e) => set("whatsapp", e.target.checked)} className="h-4 w-4 accent-[#2f8f55]" />
                      You can reach me on WhatsApp on this number
                    </label>
                  </div>
                </div>
              </Section>

              <Section step={2} title="About your school">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    {label("School name", "rq-school")}
                    <input id="rq-school" value={form.schoolName} onChange={(e) => set("schoolName", e.target.value)} autoComplete="organization" aria-invalid={bad("schoolName") || undefined} className={`${input} ${inputTone(!!bad("schoolName"))}`} placeholder="e.g. St. Mary's Academy" />
                  </div>
                  <div>
                    {label("City / state", "rq-location")}
                    <input id="rq-location" value={form.location} onChange={(e) => set("location", e.target.value)} aria-invalid={bad("location") || undefined} className={`${input} ${inputTone(!!bad("location"))}`} placeholder="e.g. Ikeja, Lagos" />
                  </div>
                  <div>
                    {label("Country", "rq-country")}
                    <input id="rq-country" value={form.country} onChange={(e) => set("country", e.target.value)} autoComplete="country-name" className={`${input} ${inputTone(false)}`} />
                  </div>
                  <div>
                    {label("Number of students", "rq-students")}
                    <select id="rq-students" value={form.studentCount} onChange={(e) => set("studentCount", e.target.value)} aria-invalid={bad("studentCount") || undefined} className={`${input} ${inputTone(!!bad("studentCount"))}`}>
                      <option value="">Choose a range</option>
                      {STUDENT_COUNTS.map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    {label("Number of teachers", "rq-teachers", true)}
                    <select id="rq-teachers" value={form.teacherCount} onChange={(e) => set("teacherCount", e.target.value)} className={`${input} ${inputTone(false)}`}>
                      <option value="">Choose a range</option>
                      {TEACHER_COUNTS.map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <p className={`mb-2 text-sm font-medium ${bad("schoolLevels") ? "text-red-600" : "text-slate-700"}`}>Levels you teach</p>
                  <Chips options={SCHOOL_LEVELS} value={form.schoolLevels} onToggle={(o) => toggle("schoolLevels", o)} label="Levels you teach" />
                </div>
                <div>
                  {label("What do you use for school records today?", "rq-current", true)}
                  <select id="rq-current" value={form.currentSystem} onChange={(e) => set("currentSystem", e.target.value)} className={`${input} ${inputTone(false)}`}>
                    <option value="">Choose one</option>
                    {CURRENT_SYSTEMS.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </div>
              </Section>

              <Section step={3} title="What would you like to see?" hint="Pick everything that interests you. We'll shape the demo around it.">
                <div className={bad("interests") ? "rounded-2xl ring-2 ring-red-200 ring-offset-4" : ""}>
                  <Chips options={INTERESTS} value={form.interests} onToggle={(o) => toggle("interests", o)} label="Features you'd like to see" />
                </div>
              </Section>

              <Section step={4} title="Your demo">
                <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="How you'd like the demo">
                  {DEMO_FORMATS.map((f) => (
                    <label
                      key={f}
                      className={`flex cursor-pointer items-center gap-2 rounded-xl border-2 px-3.5 py-3 text-sm font-medium transition focus-within:ring-4 focus-within:ring-kc-sun/40 ${
                        form.demoFormat === f ? "border-kc-navy bg-kc-sky/60 text-kc-navy" : "border-slate-200 text-slate-700 hover:border-slate-300"
                      }`}
                    >
                      <input type="radio" name="demoFormat" value={f} checked={form.demoFormat === f} onChange={() => set("demoFormat", f)} className="sr-only" />
                      <CalendarCheck2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                      {f}
                    </label>
                  ))}
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    {label("Preferred day", "rq-date", true)}
                    <input id="rq-date" type="date" min={tomorrow()} value={form.preferredDate} onChange={(e) => set("preferredDate", e.target.value)} className={`${input} ${inputTone(false)}`} />
                  </div>
                  <div>
                    {label("Preferred time", "rq-time", true)}
                    <select id="rq-time" value={form.preferredTime} onChange={(e) => set("preferredTime", e.target.value)} className={`${input} ${inputTone(false)}`}>
                      <option value="">Any time</option>
                      {TIME_SLOTS.map((t) => (
                        <option key={t}>{t}</option>
                      ))}
                    </select>
                  </div>
                </div>
              </Section>

              <Section step={5} title="Anything else?">
                <div>
                  {label("Questions or things you'd like us to cover", "rq-message", true)}
                  <textarea id="rq-message" rows={4} value={form.message} onChange={(e) => set("message", e.target.value)} className={`${input} ${inputTone(false)}`} placeholder="For example: we run two campuses, and we'd like to see how report cards work for nursery." />
                </div>
                <div>
                  {label("How did you hear about us?", "rq-referral", true)}
                  <select id="rq-referral" value={form.referral} onChange={(e) => set("referral", e.target.value)} className={`${input} ${inputTone(false)}`}>
                    <option value="">Choose one</option>
                    {REFERRALS.map((r) => (
                      <option key={r}>{r}</option>
                    ))}
                  </select>
                </div>
              </Section>

              {error && (
                <p className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700" role="alert">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> {error}
                </p>
              )}

              <div className="flex flex-col items-center gap-3 border-t border-slate-100 pt-6 sm:flex-row sm:justify-between">
                <p className="text-xs text-slate-500">
                  We&apos;ll only use your details to arrange the demo. See our <Link href="/privacy" className="font-medium text-kc-navy underline">Privacy Policy</Link>.
                </p>
                <button
                  type="submit"
                  disabled={loading}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-kc-navy px-8 py-3.5 font-semibold text-white shadow-lg shadow-kc-navy/20 transition hover:-translate-y-0.5 hover:bg-kc-ink disabled:opacity-60 sm:w-auto"
                >
                  {loading ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : <Send className="h-4 w-4" aria-hidden="true" />}
                  {loading ? "Sending…" : "Request my demo"}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
