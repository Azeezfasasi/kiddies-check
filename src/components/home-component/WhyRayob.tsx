'use client'

import React, { useState, useEffect } from 'react'
import Link from 'next/link'
import { ArrowRight, CheckCircle, Zap, Target, Shield, Users, Briefcase, Handshake } from 'lucide-react'
import Reveal from './landing/Reveal'

const iconMap = {
  Zap, Target, Shield, Users, Briefcase, CheckCircle, Handshake
}

const TINTS = [
  'bg-sky-50 text-sky-700',
  'bg-emerald-50 text-emerald-700',
  'bg-amber-50 text-amber-700',
  'bg-rose-50 text-rose-700',
  'bg-violet-50 text-violet-700',
  'bg-indigo-50 text-indigo-700',
]

export default function WhyRayob() {
  const [content, setContent] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const fetchContent = async () => {
      try {
        const response = await fetch('/api/why-rayob')
        const result = await response.json()
        if (result.success) setContent(result.data)
      } catch (error) {
        console.error('Error fetching WhyRayob content:', error)
      } finally {
        setLoading(false)
      }
    }
    fetchContent()
  }, [])

  if (loading) {
    return (
      <section className="bg-kc-cream py-16 sm:py-24" aria-busy="true">
        <div className="mx-auto grid max-w-7xl gap-6 px-4 sm:px-6 md:grid-cols-2 lg:px-8">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-40 animate-pulse rounded-3xl bg-kc-sand" />
          ))}
        </div>
      </section>
    )
  }

  if (!content || !content.reasons?.length) return null

  const reasons = [...content.reasons]
    .sort((a, b) => (a.order || 0) - (b.order || 0))
    .map((reason) => ({ ...reason, Icon: iconMap[reason.icon] || Zap }))

  return (
    <section className="bg-kc-cream py-16 sm:py-24">
      <div className="mx-auto grid max-w-7xl gap-12 px-4 sm:px-6 lg:grid-cols-[0.85fr_1.15fr] lg:gap-16 lg:px-8">
        {/* Heading column (sticks while the reasons scroll on large screens) */}
        <div className="lg:sticky lg:top-32 lg:self-start">
          <Reveal>
            <p className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-kc-leaf">
              <span className="h-px w-6 bg-kc-leaf" aria-hidden="true" />
              Why KiddiesCheck
            </p>
            <h2 className="mt-3 font-display text-3xl font-semibold leading-tight tracking-tight text-kc-ink sm:text-4xl lg:text-[2.75rem]">
              {content.heading}
            </h2>
            {content.subheading && <p className="mt-4 text-lg leading-relaxed text-slate-600">{content.subheading}</p>}
            <div className="mt-8 flex flex-wrap gap-3">
              <Link
                href={content.ctaButton1?.href || '/contact-us'}
                className="group inline-flex items-center gap-2 rounded-full bg-kc-navy px-6 py-3 font-semibold text-white shadow-lg shadow-kc-navy/20 transition hover:-translate-y-0.5 hover:bg-kc-ink"
              >
                {content.ctaButton1?.label || 'Contact Us Today'}
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
              </Link>
              <Link
                href={content.ctaButton2?.href || '/about-us'}
                className="inline-flex items-center rounded-full border border-kc-navy/20 bg-white px-6 py-3 font-semibold text-kc-navy transition hover:-translate-y-0.5 hover:shadow-md"
              >
                {content.ctaButton2?.label || 'Learn More'}
              </Link>
            </div>
          </Reveal>
        </div>

        {/* Reasons */}
        <ul className="grid gap-5 sm:grid-cols-2">
          {reasons.map(({ Icon, ...reason }, i) => (
            <Reveal as="li" key={reason._id || reason.id} delay={(i % 2) * 100}>
              <div className="group h-full rounded-3xl bg-white p-6 shadow-sm ring-1 ring-slate-100 transition duration-300 hover:-translate-y-1 hover:shadow-xl hover:shadow-kc-navy/10 sm:p-7">
                <div className="flex items-center justify-between">
                  <span className={`flex h-12 w-12 items-center justify-center rounded-2xl transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-110 ${TINTS[i % TINTS.length]}`}>
                    <Icon className="h-6 w-6" aria-hidden="true" />
                  </span>
                  <span className="font-display text-3xl font-semibold text-kc-sand transition-colors group-hover:text-kc-sun" aria-hidden="true">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                </div>
                <h3 className="mt-5 text-lg font-semibold text-kc-ink">{reason.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{String(reason.description || '').trim()}</p>
              </div>
            </Reveal>
          ))}
        </ul>
      </div>
    </section>
  )
}
