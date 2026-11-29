"use client"
import Image from 'next/image'
import Link from 'next/link'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowRight, CalendarCheck2, Check, ChevronLeft, ChevronRight, FileCheck2, Sparkles } from 'lucide-react'

type Slide = {
  _id: string
  title: string
  subtitle?: string
  ctaLabel?: string
  ctaHref?: string
  secondaryCtaLabel?: string
  secondaryCtaHref?: string
  image?: string
  alt?: string
  order?: number
}

const DEFAULT_SLIDES: Slide[] = [
  {
    _id: '1',
    title: 'Enhanced Home-School Collaboration',
    subtitle: 'Bridge communication gaps with real-time learning analytics, alerts, and teacher feedback.',
    ctaLabel: 'Get started',
    ctaHref: '/register',
    image: '/images/hero-education.jpg',
    alt: 'Teacher and parent reviewing a child’s progress',
  },
]

const HIGHLIGHTS = ['Attendance', 'Assessments', 'Report cards', 'Parent messaging']
const SLIDE_MS = 6500

/** Title with its last word underlined by a hand-drawn stroke. */
function Headline({ text }: { text: string }) {
  const words = text.trim().split(/\s+/)
  const last = words.pop()
  return (
    <>
      {words.join(' ')}{' '}
      {last && (
        <span className="relative inline-block whitespace-nowrap">
          <span className="relative z-10">{last}</span>
          <svg
            aria-hidden="true"
            viewBox="0 0 200 20"
            preserveAspectRatio="none"
            className="absolute -bottom-1 left-0 h-3 w-full text-kc-sun sm:h-4"
          >
            <path
              d="M3 14 C 50 4, 120 3, 197 9"
              stroke="currentColor"
              strokeWidth="7"
              fill="none"
              strokeLinecap="round"
              pathLength={1}
              className="motion-safe:[stroke-dasharray:1] motion-safe:[stroke-dashoffset:1] motion-safe:animate-kc-draw"
            />
          </svg>
        </span>
      )}
    </>
  )
}

export default function Hero() {
  const [slides, setSlides] = useState<Slide[]>([])
  const [loading, setLoading] = useState(true)
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  const touchX = useRef<number | null>(null)

  useEffect(() => {
    const fetchSlides = async () => {
      try {
        const response = await fetch('/api/hero')
        const data = await response.json()
        if (data.success && data.slides && data.slides.length > 0) {
          setSlides([...data.slides].sort((a, b) => (a.order || 0) - (b.order || 0)))
        } else {
          setSlides(DEFAULT_SLIDES)
        }
      } catch (error) {
        console.error('Failed to fetch hero slides:', error)
        setSlides(DEFAULT_SLIDES)
      } finally {
        setLoading(false)
      }
    }
    fetchSlides()
  }, [])

  const count = slides.length
  const go = useCallback((i: number) => setIndex(((i % count) + count) % count), [count])

  // Auto-advance, paused while hovered/focused, when the tab is hidden, or for reduced motion
  useEffect(() => {
    if (count <= 1 || paused) return
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const t = setInterval(() => {
      if (!document.hidden) setIndex((i) => (i + 1) % count)
    }, SLIDE_MS)
    return () => clearInterval(t)
  }, [count, paused])

  if (loading) {
    return (
      <section className="bg-kc-cream" aria-busy="true">
        <div className="mx-auto grid min-h-[560px] max-w-7xl items-center gap-10 px-4 py-14 sm:px-6 lg:grid-cols-2 lg:px-8">
          <div className="space-y-5">
            <div className="h-4 w-48 animate-pulse rounded-full bg-kc-sand" />
            <div className="h-12 w-full animate-pulse rounded-xl bg-kc-sand" />
            <div className="h-12 w-3/4 animate-pulse rounded-xl bg-kc-sand" />
            <div className="h-5 w-2/3 animate-pulse rounded-full bg-kc-sand" />
          </div>
          <div className="hidden aspect-[4/3] animate-pulse rounded-[2rem] bg-kc-sand lg:block" />
        </div>
      </section>
    )
  }

  const s = slides[index] || slides[0]
  if (!s) return null

  return (
    <section
      className="relative overflow-hidden bg-kc-cream"
      aria-roledescription="carousel"
      aria-label="Highlights"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
      onTouchStart={(e) => (touchX.current = e.touches[0].clientX)}
      onTouchEnd={(e) => {
        if (touchX.current == null) return
        const dx = e.changedTouches[0].clientX - touchX.current
        if (Math.abs(dx) > 50) go(index + (dx < 0 ? 1 : -1))
        touchX.current = null
      }}
    >
      {/* Decorations */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-kc-sky blur-2xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-32 -left-24 h-80 w-80 rounded-full bg-kc-sand/70 blur-2xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-10 hidden h-28 w-40 opacity-40 lg:block"
        style={{ backgroundImage: 'radial-gradient(#1e3a8a 1.2px, transparent 1.2px)', backgroundSize: '14px 14px' }}
      />

      <div className="relative mx-auto grid max-w-7xl items-center gap-12 px-4 py-12 sm:px-6 sm:py-16 lg:grid-cols-[1.05fr_1fr] lg:gap-16 lg:px-8 lg:py-20">
        {/* Text */}
        <div className="min-w-0">
          <p className="inline-flex items-center gap-2 rounded-full border border-kc-leaf/20 bg-white/70 px-3 py-1.5 text-xs font-semibold text-kc-leaf shadow-sm backdrop-blur motion-safe:animate-kc-fade-up sm:text-sm">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            For schools, teachers &amp; parents
          </p>

          <div key={s._id} className="lg:min-h-[19rem]" aria-live="polite">
            <h1 className="mt-5 font-display text-4xl font-semibold leading-[1.1] tracking-tight text-kc-ink motion-safe:animate-kc-fade-up sm:text-5xl lg:text-[3.6rem]">
              <Headline text={s.title} />
            </h1>
            {s.subtitle && (
              <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-600 motion-safe:animate-kc-fade-up motion-safe:[animation-delay:120ms] sm:text-lg">
                {s.subtitle}
              </p>
            )}
            <div className="mt-8 flex flex-wrap gap-3 motion-safe:animate-kc-fade-up motion-safe:[animation-delay:220ms]">
              <Link
                href={s.ctaHref || '/register'}
                className="group inline-flex items-center gap-2 rounded-full bg-kc-navy px-6 py-3 font-semibold text-white shadow-lg shadow-kc-navy/20 transition hover:-translate-y-0.5 hover:bg-kc-ink hover:shadow-xl focus:outline-none focus-visible:ring-4 focus-visible:ring-kc-sun/60"
              >
                {s.ctaLabel || 'Get started'}
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
              </Link>
              <Link
                href={s.secondaryCtaHref || '/request-a-quote'}
                className="inline-flex items-center gap-2 rounded-full border border-kc-navy/20 bg-white px-6 py-3 font-semibold text-kc-navy transition hover:-translate-y-0.5 hover:border-kc-navy/40 hover:shadow-md focus:outline-none focus-visible:ring-4 focus-visible:ring-kc-sun/60"
              >
                {s.secondaryCtaLabel || 'Book a demo'}
              </Link>
            </div>
          </div>

          <ul className="mt-8 flex flex-wrap gap-x-5 gap-y-2 text-sm text-slate-600">
            {HIGHLIGHTS.map((h) => (
              <li key={h} className="flex items-center gap-1.5">
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-kc-leaf/10 text-kc-leaf">
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
                {h}
              </li>
            ))}
          </ul>

          {count > 1 && (
            <div className="mt-10 flex items-center gap-3">
              <button
                type="button"
                aria-label="Previous slide"
                onClick={() => go(index - 1)}
                className="flex h-10 w-10 items-center justify-center rounded-full border border-kc-navy/15 bg-white text-kc-navy transition hover:bg-kc-navy hover:text-white"
              >
                <ChevronLeft className="h-5 w-5" aria-hidden="true" />
              </button>
              <div className="flex items-center gap-2">
                {slides.map((sl, i) => (
                  <button
                    key={sl._id}
                    type="button"
                    aria-label={`Go to slide ${i + 1}`}
                    aria-current={i === index ? 'true' : undefined}
                    onClick={() => go(i)}
                    className={`h-2.5 rounded-full transition-all duration-500 ${
                      i === index ? 'w-8 bg-kc-navy' : 'w-2.5 bg-kc-navy/20 hover:bg-kc-navy/40'
                    }`}
                  />
                ))}
              </div>
              <button
                type="button"
                aria-label="Next slide"
                onClick={() => go(index + 1)}
                className="flex h-10 w-10 items-center justify-center rounded-full border border-kc-navy/15 bg-white text-kc-navy transition hover:bg-kc-navy hover:text-white"
              >
                <ChevronRight className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>

        {/* Image */}
        <div className="relative mx-auto w-full max-w-xl lg:max-w-none">
          <div aria-hidden="true" className="absolute -inset-3 rotate-3 rounded-[2.25rem] bg-kc-sun/35 sm:-inset-4" />
          <div aria-hidden="true" className="absolute -inset-3 -rotate-2 rounded-[2.25rem] bg-kc-leaf/15 sm:-inset-4" />
          <div className="relative aspect-[4/3.3] overflow-hidden rounded-[2rem] bg-kc-sand shadow-2xl shadow-kc-navy/15 ring-4 ring-white">
            {slides.map((sl, i) =>
              sl.image ? (
                <Image
                  key={sl._id}
                  src={sl.image}
                  alt={i === index ? sl.alt || sl.title : ''}
                  fill
                  sizes="(min-width: 1024px) 45vw, 100vw"
                  priority={i === 0}
                  className={`object-cover transition-all duration-1000 ease-out ${
                    i === index ? 'scale-100 opacity-100' : 'scale-105 opacity-0'
                  }`}
                />
              ) : null
            )}
          </div>

          {/* Floating cards */}
          <div className="absolute -left-3 bottom-8 hidden items-center gap-3 rounded-2xl bg-white/95 px-4 py-3 shadow-xl ring-1 ring-slate-900/5 backdrop-blur motion-safe:animate-kc-float sm:flex lg:-left-10">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-kc-leaf/10 text-kc-leaf">
              <CalendarCheck2 className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="text-sm">
              <span className="block font-semibold text-kc-ink">Attendance marked</span>
              <span className="block text-xs text-slate-500">Primary 3 · just now</span>
            </span>
          </div>
          <div className="absolute -right-3 top-8 hidden items-center gap-3 rounded-2xl bg-white/95 px-4 py-3 shadow-xl ring-1 ring-slate-900/5 backdrop-blur motion-safe:animate-kc-float motion-safe:[animation-delay:1.5s] sm:flex lg:-right-6">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-kc-sun/20 text-amber-700">
              <FileCheck2 className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="text-sm">
              <span className="block font-semibold text-kc-ink">Report card ready</span>
              <span className="block text-xs text-slate-500">Sent to parents</span>
            </span>
          </div>
        </div>
      </div>
    </section>
  )
}
