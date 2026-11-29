import type { ReactNode } from "react";
import { CalendarCheck2, FileText, HeartHandshake, LineChart } from "lucide-react";
import { displayFont } from "@/components/home-component/landing/fonts";

const POINTS = [
  { Icon: CalendarCheck2, text: "Attendance and assessments in minutes, from any phone" },
  { Icon: LineChart, text: "Clear progress pictures for every child" },
  { Icon: FileText, text: "Report cards your school designs and publishes" },
  { Icon: HeartHandshake, text: "Parents and teachers working from the same page" },
];

/**
 * Split-screen frame for the sign-in and sign-up pages: a brand panel on large screens,
 * the form on a warm cream background everywhere.
 */
export default function AuthShell({
  children,
  title,
  subtitle,
  wide = false,
}: {
  children: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className={`${displayFont.variable} grid min-h-[calc(100vh-5rem)] bg-kc-cream lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]`}>
      {/* Brand panel */}
      <aside className="relative hidden bg-kc-ink px-10 py-14 text-white lg:block xl:px-16">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div aria-hidden="true" className="absolute -right-24 -top-24 h-80 w-80 rounded-full bg-kc-navy blur-3xl" />
        <div aria-hidden="true" className="absolute -bottom-24 -left-16 h-72 w-72 rounded-full bg-kc-leaf/25 blur-3xl" />
        <div
          aria-hidden="true"
          className="absolute bottom-10 right-10 h-24 w-40 opacity-25"
          style={{ backgroundImage: "radial-gradient(#f5b83d 1.2px, transparent 1.2px)", backgroundSize: "14px 14px" }}
        />
        </div>
        <div className="relative max-w-md lg:sticky lg:top-32 lg:mt-[8vh]">
          <p className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-kc-sun">
            <span className="h-px w-6 bg-kc-sun" aria-hidden="true" />
            KiddiesCheck
          </p>
          <h2 className="mt-4 font-display text-4xl font-semibold leading-tight xl:text-5xl">
            Every child, seen and supported.
          </h2>
          <p className="mt-4 text-blue-100">
            One calm place for schools, teachers and parents to follow each child&apos;s learning together.
          </p>
          <ul className="mt-10 space-y-4">
            {POINTS.map(({ Icon, text }, i) => (
              <li
                key={text}
                className="flex items-center gap-3 motion-safe:animate-kc-fade-up"
                style={{ animationDelay: `${150 + i * 100}ms` }}
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-kc-sun">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="text-sm text-blue-50">{text}</span>
              </li>
            ))}
          </ul>
        </div>
      </aside>

      {/* Form */}
      <main className="flex items-start justify-center px-4 py-10 sm:px-6 sm:py-14 lg:items-center">
        <div className={`w-full ${wide ? "max-w-2xl" : "max-w-md"} motion-safe:animate-kc-fade-up`}>
          <div className="mb-8 text-center lg:text-left">
            <h1 className="font-display text-3xl font-semibold tracking-tight text-kc-ink sm:text-4xl">{title}</h1>
            {subtitle && <p className="mt-2 text-slate-600">{subtitle}</p>}
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}

/** Shared input styling for the auth forms. */
export const authInputClass = (hasError = false) =>
  `w-full rounded-xl border bg-white px-4 py-3 text-kc-ink placeholder-slate-400 shadow-sm transition focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500 ${
    hasError ? "border-red-400 focus:border-red-400 focus:ring-red-200" : "border-slate-200 focus:border-kc-navy focus:ring-kc-navy/20"
  }`;
