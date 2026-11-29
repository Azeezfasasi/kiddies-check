'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import Reveal from './landing/Reveal';

const DEFAULT_CONTENT = {
  title: "About Kiddies Check",
  paragraphs: [
    {
      _id: '1',
      text: "Kiddies Check is a dynamic, solutions-driven Educational and Management Company committed to delivering world-class services across multiple sectors. Established in 2020 and legally incorporated in Nigeria in 2025 with a passion for innovation, educational excellence, and sustainable project delivery.",
      order: 0,
    },
    {
      _id: '2',
      text: "We bring together nearly two decades of multidisciplinary experience spanning education, curriculum development, student services, and educational management.",
      order: 1,
    }
  ],
  image: {
    url: "/images/telecom2.jpeg",
    alt: "Kiddies Check Team",
  },
  ctaButton: {
    label: "Learn More",
    href: "/about-us",
  },
};

/**
 * Turns an admin-written paragraph into blocks. A short first line followed by a blank line
 * becomes a small heading; "[Button text]" lines are dropped because real buttons follow.
 */
function toBlocks(text: string) {
  const chunks = String(text || '')
    .split(/\n\s*\n/)
    .map((c) => c.split('\n').filter((l) => !/^\s*\[[^\]]+\]\s*$/.test(l)).join('\n').trim())
    .filter(Boolean);
  if (chunks.length > 1 && chunks[0].length <= 80) {
    return { heading: chunks[0], body: chunks.slice(1) };
  }
  return { heading: null, body: chunks };
}

export default function HomeAbout() {
  const [content, setContent] = useState(DEFAULT_CONTENT);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchContent = async () => {
      try {
        const response = await fetch('/api/home-about');
        const data = await response.json();
        setContent(data.success && data.data ? data.data : DEFAULT_CONTENT);
      } catch (error) {
        console.error('Failed to fetch home about content:', error);
        setContent(DEFAULT_CONTENT);
      } finally {
        setLoading(false);
      }
    };
    fetchContent();
  }, []);

  if (loading) {
    return (
      <section className="bg-kc-cream py-16 sm:py-24" aria-busy="true">
        <div className="mx-auto grid max-w-7xl gap-12 px-4 sm:px-6 lg:grid-cols-2 lg:px-8">
          <div className="aspect-[4/3] animate-pulse rounded-[2rem] bg-kc-sand" />
          <div className="space-y-4">
            <div className="h-10 w-2/3 animate-pulse rounded-xl bg-kc-sand" />
            <div className="h-4 w-full animate-pulse rounded-full bg-kc-sand" />
            <div className="h-4 w-5/6 animate-pulse rounded-full bg-kc-sand" />
          </div>
        </div>
      </section>
    );
  }

  const blocks = [...(content.paragraphs || [])]
    .sort((a, b) => (a.order || 0) - (b.order || 0))
    .map((p) => ({ id: p._id, ...toBlocks(p.text) }))
    .filter((b) => b.heading || b.body.length);

  return (
    <section className="relative overflow-hidden bg-kc-cream py-16 sm:py-24">
      <div className="mx-auto grid max-w-7xl items-center gap-12 px-4 sm:px-6 lg:grid-cols-2 lg:gap-16 lg:px-8">
        {/* Image */}
        <Reveal className="relative mx-auto w-full max-w-xl lg:max-w-none">
          <div aria-hidden="true" className="absolute -bottom-4 -left-4 h-full w-full rounded-[2rem] border-2 border-dashed border-kc-leaf/40" />
          <div className="relative aspect-[4/3] overflow-hidden rounded-[2rem] shadow-xl shadow-kc-navy/10 ring-4 ring-white">
            <Image
              src={content.image?.url || "/images/telecom2.jpeg"}
              alt={content.image?.alt || "Kiddies Check Team"}
              fill
              sizes="(min-width: 1024px) 50vw, 100vw"
              className="object-cover transition-transform duration-[1.5s] ease-out hover:scale-105"
            />
          </div>
          <div aria-hidden="true" className="absolute -right-4 -top-4 h-20 w-20 rounded-full bg-kc-sun/40 motion-safe:animate-kc-float" />
        </Reveal>

        {/* Text */}
        <div className="min-w-0">
          <Reveal>
            <p className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-kc-leaf">
              <span className="h-px w-6 bg-kc-leaf" aria-hidden="true" />
              Our story
            </p>
            <h2 className="mt-3 font-display text-3xl font-semibold leading-tight tracking-tight text-kc-ink sm:text-4xl lg:text-[2.75rem]">
              {content.title}
            </h2>
          </Reveal>

          <div className="mt-6 space-y-5">
            {blocks.map((b, i) => (
              <Reveal key={b.id} delay={i * 90}>
                {b.heading && <h3 className="mb-1 text-lg font-semibold text-kc-navy">{b.heading}</h3>}
                {b.body.map((t, j) => (
                  <p key={j} className="whitespace-pre-line leading-relaxed text-slate-600">
                    {t}
                  </p>
                ))}
              </Reveal>
            ))}
          </div>

          <Reveal delay={150} className="mt-8 flex flex-wrap gap-3">
            <Link
              href={content.ctaButton?.href || "/about-us"}
              className="group inline-flex items-center gap-2 rounded-full bg-kc-navy px-6 py-3 font-semibold text-white shadow-lg shadow-kc-navy/20 transition hover:-translate-y-0.5 hover:bg-kc-ink"
            >
              {content.ctaButton?.label || "Learn More"}
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
            </Link>
            <Link
              href="/request-a-quote"
              className="inline-flex items-center gap-2 rounded-full border border-kc-navy/20 bg-white px-6 py-3 font-semibold text-kc-navy transition hover:-translate-y-0.5 hover:shadow-md"
            >
              Book a demo
            </Link>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
