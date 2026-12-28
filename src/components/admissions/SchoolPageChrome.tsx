"use client";

import Link from "next/link";
import { useEffect, type ReactNode } from "react";

/**
 * A school's own page (its application form, a family's progress page): without the KiddiesCheck
 * site header and announcement ticker, so it reads as the school's page on any website.
 */
export default function SchoolPageChrome({ children }: { children: ReactNode }) {
  useEffect(() => {
    document.body.classList.add("hide-site-header", "hide-message-ticker");
    return () => document.body.classList.remove("hide-site-header", "hide-message-ticker");
  }, []);
  return (
    <div className="min-h-screen bg-gradient-to-b from-kc-sky/50 via-white to-kc-cream/40 px-4 py-8 sm:py-12">
      <div className="mx-auto max-w-2xl">{children}</div>
      <p className="mt-10 text-center text-xs text-slate-400">
        Applications are handled by the school using{" "}
        <Link href="/" className="font-medium text-slate-500 underline-offset-2 hover:underline">
          KiddiesCheck
        </Link>
      </p>
    </div>
  );
}

export function SchoolHeading({ school, title, subtitle }: { school: { name: string; logo?: string }; title: string; subtitle?: string }) {
  return (
    <header className="mb-6 flex items-center gap-4">
      {school.logo ? (
        // eslint-disable-next-line @next/next/no-img-element -- a school's logo can be on any host
        <img src={school.logo} alt="" className="h-16 w-16 shrink-0 rounded-2xl bg-white object-contain p-1 shadow-sm ring-1 ring-slate-200" />
      ) : (
        <span aria-hidden="true" className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-kc-navy font-display text-2xl font-semibold text-white">
          {school.name.slice(0, 1).toUpperCase()}
        </span>
      )}
      <div className="min-w-0">
        <p className="text-sm font-medium text-kc-navy">{school.name}</p>
        <h1 className="font-display text-2xl font-semibold text-kc-ink sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
      </div>
    </header>
  );
}
