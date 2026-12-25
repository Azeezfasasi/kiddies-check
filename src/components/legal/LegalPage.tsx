import type { ReactNode } from "react";
import Link from "next/link";
import { displayFont } from "@/components/home-component/landing/fonts";

export interface LegalSection {
  id: string;
  title: string;
  body: ReactNode;
}

export const LEGAL_CONTACT_EMAIL = "info@kiddiescheck.org";
export const LEGAL_LAST_UPDATED = "29 November 2026";

/** Shared layout for the Terms and Privacy pages: title band, contents list, readable body. */
export default function LegalPage({
  eyebrow,
  title,
  intro,
  sections,
  related,
  lastUpdated = LEGAL_LAST_UPDATED,
}: {
  eyebrow: string;
  title: string;
  intro: ReactNode;
  sections: LegalSection[];
  related: { href: string; label: string };
  /** Defaults to the shared date; a page changed on its own passes its own */
  lastUpdated?: string;
}) {
  return (
    <div className={`${displayFont.variable} bg-kc-cream`}>
      {/* Title band */}
      <header className="border-b border-kc-sand bg-white">
        <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
          <p className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-kc-leaf">
            <span className="h-px w-6 bg-kc-leaf" aria-hidden="true" />
            {eyebrow}
          </p>
          <h1 className="mt-3 font-display text-4xl font-semibold tracking-tight text-kc-ink sm:text-5xl">{title}</h1>
          <p className="mt-3 text-sm text-slate-500">Last updated: {lastUpdated}</p>
          <div className="mt-5 max-w-3xl text-lg leading-relaxed text-slate-600">{intro}</div>
        </div>
      </header>

      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:px-6 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-14 lg:px-8 lg:py-16">
        {/* Contents */}
        <nav aria-label="On this page" className="lg:sticky lg:top-28 lg:self-start">
          <details className="group rounded-2xl bg-white p-4 ring-1 ring-slate-100 lg:hidden">
            <summary className="cursor-pointer text-sm font-semibold text-kc-ink">On this page</summary>
            <ContentsList sections={sections} />
          </details>
          <div className="hidden lg:block">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">On this page</p>
            <ContentsList sections={sections} />
            <Link href={related.href} className="mt-6 inline-block text-sm font-semibold text-kc-navy hover:underline">
              {related.label} →
            </Link>
          </div>
        </nav>

        {/* Body */}
        <article className="min-w-0 rounded-3xl bg-white p-6 shadow-sm ring-1 ring-slate-100 sm:p-10">
          {sections.map((s, i) => (
            <section key={s.id} id={s.id} aria-labelledby={`${s.id}-title`} className={`scroll-mt-28 ${i > 0 ? "mt-10 border-t border-slate-100 pt-10" : ""}`}>
              <h2 id={`${s.id}-title`} className="font-display text-2xl font-semibold text-kc-ink">
                <span className="mr-2 text-kc-sun">{i + 1}.</span>
                {s.title}
              </h2>
              <div className="legal-body mt-4 space-y-4 leading-relaxed text-slate-700 [&_a]:font-medium [&_a]:text-kc-navy [&_a]:underline [&_li]:pl-1 [&_strong]:text-kc-ink [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-6">
                {s.body}
              </div>
            </section>
          ))}
          <p className="mt-12 rounded-2xl bg-kc-cream p-5 text-sm text-slate-600">
            Questions about this page? Email us at <a href={`mailto:${LEGAL_CONTACT_EMAIL}`} className="font-medium text-kc-navy underline">{LEGAL_CONTACT_EMAIL}</a> or use our{" "}
            <Link href="/contact-us" className="font-medium text-kc-navy underline">contact page</Link>. See also our{" "}
            <Link href={related.href} className="font-medium text-kc-navy underline">{related.label}</Link>.
          </p>
        </article>
      </div>
    </div>
  );
}

function ContentsList({ sections }: { sections: LegalSection[] }) {
  return (
    <ol className="mt-3 space-y-1 text-sm">
      {sections.map((s, i) => (
        <li key={s.id}>
          <a href={`#${s.id}`} className="flex gap-2 rounded-lg px-2 py-1.5 text-slate-600 transition hover:bg-kc-cream hover:text-kc-ink">
            <span className="w-5 shrink-0 text-slate-400">{i + 1}.</span>
            {s.title}
          </a>
        </li>
      ))}
    </ol>
  );
}
