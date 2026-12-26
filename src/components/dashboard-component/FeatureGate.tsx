"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Eye, Lock } from "lucide-react";
import type { ReactNode } from "react";
import { useSchoolFeatures } from "@/context/SchoolFeaturesContext";
import { featureForPath, featureIs, featureLabel, type SchoolFeatureKey } from "@/utils/schoolFeatures";

const untilText = (until?: string | null) =>
  until ? ` until ${new Date(until).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}` : "";

/** Locked screen for a switched-off feature, or a view-only notice above the page. */
export function FeatureGate({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { levelFor, details, loading } = useSchoolFeatures();
  const key = featureForPath(pathname);
  if (!key) return <>{children}</>;
  // Wait for the school's switches before showing a feature page, so a locked page never starts loading
  if (loading) return <div className="h-40 animate-pulse rounded-3xl bg-kc-navy/5" aria-busy="true" aria-label="Loading" />;
  const level = levelFor(key);
  if (level === "on") return <>{children}</>;
  if (level === "off") return <FeatureLocked feature={key} until={details[key]?.until} reason={details[key]?.reason} />;
  return (
    <>
      <ViewOnlyNotice feature={key} until={details[key]?.until} />
      {children}
    </>
  );
}

export function ViewOnlyNotice({ feature, until }: { feature: SchoolFeatureKey; until?: string | null }) {
  return (
    <div role="status" className="mb-5 flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
      <Eye className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" aria-hidden="true" />
      <p>
        <strong className="font-semibold">{featureIs(feature)} view-only for your school{untilText(until)}.</strong> You can see existing records, but adding or changing anything is paused. Please contact KiddiesCheck to change this.
      </p>
    </div>
  );
}

export function FeatureLocked({ feature, until, reason }: { feature: SchoolFeatureKey; until?: string | null; reason?: string }) {
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center px-4 py-16 text-center motion-safe:animate-kc-fade-up">
      <span className="flex h-16 w-16 items-center justify-center rounded-3xl bg-kc-sky text-kc-navy">
        <Lock className="h-8 w-8" aria-hidden="true" />
      </span>
      <h1 className="mt-5 font-display text-2xl font-semibold text-kc-ink">{featureIs(feature)} turned off for your school</h1>
      <p className="mt-2 text-slate-600">
        KiddiesCheck has paused this feature{untilText(until)}. Nothing has been deleted: all your records will be here again as soon as it&apos;s turned back on.
      </p>
      {reason && <p className="mt-3 rounded-xl bg-slate-100 px-4 py-2 text-sm text-slate-600">Reason: {reason}</p>}
      <p className="mt-3 text-sm text-slate-500">Please contact KiddiesCheck to turn it back on.</p>
      <Link href="/dashboard" className="mt-6 inline-flex items-center rounded-full bg-kc-navy px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-kc-navy/20 transition hover:bg-kc-ink">
        Back to the dashboard
      </Link>
    </div>
  );
}

/** For school leaders on the dashboard: which features are paused, and why. */
export function PausedFeaturesBanner() {
  const { levelFor, details, bypass } = useSchoolFeatures();
  if (bypass) return null;
  const paused = (Object.keys(details) as SchoolFeatureKey[]).filter((k) => levelFor(k) !== "on");
  if (!paused.length) return null;
  const reasons = [...new Set(paused.map((k) => details[k]?.reason).filter(Boolean))];
  return (
    <section aria-labelledby="paused-title" className="mt-6 rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 via-white to-white p-5 shadow-sm">
      <h2 id="paused-title" className="flex items-center gap-2 font-display text-lg font-semibold text-kc-ink">
        <Lock className="h-5 w-5 text-amber-600" aria-hidden="true" /> Some features are paused for your school
      </h2>
      <ul className="mt-3 flex flex-wrap gap-2">
        {paused.map((k) => (
          <li key={k} className={`rounded-full px-3 py-1 text-sm font-medium ${levelFor(k) === "off" ? "bg-rose-50 text-rose-700 ring-1 ring-rose-200" : "bg-amber-100 text-amber-800 ring-1 ring-amber-200"}`}>
            {featureLabel(k)} · {levelFor(k) === "off" ? "off" : "view-only"}
            {details[k]?.until ? ` until ${new Date(details[k]!.until!).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}` : ""}
          </li>
        ))}
      </ul>
      {reasons.length > 0 && <p className="mt-3 text-sm text-slate-600">Reason: {reasons.join("; ")}</p>}
      <p className="mt-1 text-sm text-slate-500">Nothing has been deleted. Please contact KiddiesCheck to turn these back on.</p>
    </section>
  );
}

/** Pages a bursar / accountant can open: their dashboard, messages, billing, payroll, data download and profile. */
const BURSAR_PAGES = ["/dashboard/messages", "/dashboard/billing", "/dashboard/payroll", "/dashboard/my-payslips", "/dashboard/data-export", "/dashboard/my-profile"];

/**
 * Keeps roles with a narrow job on their own pages. A bursar who opens any other dashboard
 * address (by link or by typing it) sees why, instead of an empty page; the server refuses
 * the data anyway.
 */
export function RoleGate({ role, children }: { role: string | undefined; children: ReactNode }) {
  const pathname = usePathname() || "";
  if (role !== "bursar") return <>{children}</>;
  const allowed = pathname === "/dashboard" || BURSAR_PAGES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  if (allowed) return <>{children}</>;
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center px-4 py-16 text-center motion-safe:animate-kc-fade-up">
      <span className="flex h-16 w-16 items-center justify-center rounded-3xl bg-kc-sky text-kc-navy">
        <Lock className="h-8 w-8" aria-hidden="true" />
      </span>
      <h1 className="mt-5 font-display text-2xl font-semibold text-kc-ink">This page isn&apos;t part of the bursar role</h1>
      <p className="mt-2 text-slate-600">As a bursar / accountant you can use the dashboard, messages, billing, payroll and Download School Data.</p>
      <Link href="/dashboard/billing" className="mt-6 inline-flex items-center rounded-full bg-kc-navy px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-kc-navy/20 transition hover:bg-kc-ink">
        Go to billing
      </Link>
    </div>
  );
}
