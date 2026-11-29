'use client';

import { Quote, Star } from "lucide-react";
import { useEffect, useState } from "react";
import SectionHeading from "./landing/SectionHeading";
import Reveal from "./landing/Reveal";

const AVATAR_TINTS = ["bg-kc-navy", "bg-kc-leaf", "bg-kc-coral", "bg-amber-600"];

const initials = (name: string) =>
  String(name || "")
    .split(/\s+/)
    .filter((w) => w && !/^(engr|dr|mr|mrs|ms|prof)\.?$/i.test(w))
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");

export default function TestimonialsSection() {
  const [testimonials, setTestimonials] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchTestimonials = async () => {
      try {
        const response = await fetch('/api/testimonials');
        const data = await response.json();
        if (data.success && data.testimonials) {
          setTestimonials([...data.testimonials].sort((a, b) => (a.order || 0) - (b.order || 0)));
        }
      } catch (error) {
        console.error('Failed to fetch testimonials:', error);
      } finally {
        setLoading(false);
      }
    };
    fetchTestimonials();
  }, []);

  if (loading || testimonials.length === 0) return null;

  return (
    <section className="bg-kc-cream py-16 sm:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <SectionHeading eyebrow="Kind words" title="What people say about KiddiesCheck" />

        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {testimonials.map((t, i) => (
            <Reveal key={t._id || t.id} delay={(i % 3) * 110}>
              <figure className="group relative flex h-full flex-col rounded-3xl bg-white p-7 shadow-sm ring-1 ring-slate-100 transition duration-300 hover:-translate-y-1 hover:shadow-xl hover:shadow-kc-navy/10">
                <Quote className="absolute right-6 top-6 h-10 w-10 text-kc-sand transition-colors group-hover:text-kc-sun/50" aria-hidden="true" />
                <div className="flex gap-0.5 text-kc-sun" aria-label={`${t.rating || 5} out of 5 stars`}>
                  {[...Array(t.rating || 5)].map((_, s) => (
                    <Star key={s} className="h-4 w-4" fill="currentColor" aria-hidden="true" />
                  ))}
                </div>
                <blockquote className="mt-4 flex-1 leading-relaxed text-slate-700">“{t.message}”</blockquote>
                <figcaption className="mt-6 flex items-center gap-3 border-t border-slate-100 pt-5">
                  <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-semibold text-white ${AVATAR_TINTS[i % AVATAR_TINTS.length]}`} aria-hidden="true">
                    {initials(t.name)}
                  </span>
                  <span className="min-w-0">
                    <span className="block font-semibold text-kc-ink">{t.name}</span>
                    {t.position && <span className="block truncate text-sm text-slate-500">{t.position}</span>}
                  </span>
                </figcaption>
              </figure>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
