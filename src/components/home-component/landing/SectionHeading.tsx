import type { ReactNode } from 'react'
import Reveal from './Reveal'

/** Eyebrow + serif title + intro, shared by every landing section. */
export default function SectionHeading({
  eyebrow,
  title,
  intro,
  align = 'center',
  tone = 'light',
}: {
  eyebrow?: string
  title: ReactNode
  intro?: ReactNode
  align?: 'center' | 'left'
  tone?: 'light' | 'dark'
}) {
  const dark = tone === 'dark'
  return (
    <Reveal className={`${align === 'center' ? 'mx-auto max-w-3xl text-center' : 'max-w-2xl'} mb-10 sm:mb-14`}>
      {eyebrow && (
        <p
          className={`inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] ${
            dark ? 'text-kc-sun' : 'text-kc-leaf'
          }`}
        >
          <span className={`h-px w-6 ${dark ? 'bg-kc-sun' : 'bg-kc-leaf'}`} aria-hidden="true" />
          {eyebrow}
        </p>
      )}
      <h2
        className={`mt-3 font-display text-3xl font-semibold leading-tight tracking-tight sm:text-4xl lg:text-[2.75rem] ${
          dark ? 'text-white' : 'text-kc-ink'
        }`}
      >
        {title}
      </h2>
      {intro && <p className={`mt-4 text-base leading-relaxed sm:text-lg ${dark ? 'text-blue-100' : 'text-slate-600'}`}>{intro}</p>}
    </Reveal>
  )
}
