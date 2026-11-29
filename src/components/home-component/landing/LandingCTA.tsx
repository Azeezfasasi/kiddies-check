import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import Reveal from './Reveal'

export default function LandingCTA() {
  return (
    <section className="bg-white px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
      <Reveal className="mx-auto max-w-6xl">
        <div className="relative overflow-hidden rounded-[2.5rem] bg-kc-navy px-6 py-14 text-center sm:px-12 sm:py-16">
          {/* Decorations */}
          <div aria-hidden="true" className="absolute -left-16 -top-16 h-56 w-56 rounded-full bg-kc-sun/20 motion-safe:animate-kc-float" />
          <div aria-hidden="true" className="absolute -bottom-20 -right-10 h-64 w-64 rounded-full bg-kc-leaf/25 motion-safe:animate-kc-float motion-safe:[animation-delay:2s]" />
          <svg aria-hidden="true" viewBox="0 0 24 24" className="absolute right-[12%] top-10 h-8 w-8 text-kc-sun motion-safe:animate-pulse">
            <path fill="currentColor" d="M12 2l2.4 6.9H22l-6 4.4 2.3 7L12 16l-6.3 4.3 2.3-7-6-4.4h7.6z" />
          </svg>
          <svg aria-hidden="true" viewBox="0 0 24 24" className="absolute bottom-12 left-[14%] h-5 w-5 text-white/60 motion-safe:animate-pulse motion-safe:[animation-delay:1s]">
            <path fill="currentColor" d="M12 2l2.4 6.9H22l-6 4.4 2.3 7L12 16l-6.3 4.3 2.3-7-6-4.4h7.6z" />
          </svg>

          <div className="relative">
            <h2 className="mx-auto max-w-2xl font-display text-3xl font-semibold leading-tight text-white sm:text-4xl lg:text-5xl">
              Ready to bring KiddiesCheck to your school?
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-blue-100">
              Getting started is simple, and we’re here to help your teachers, parents and leaders every step of the way.
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Link
                href="/register?role=school-leader"
                className="group inline-flex items-center gap-2 rounded-full bg-kc-sun px-7 py-3.5 font-semibold text-kc-ink shadow-lg transition hover:-translate-y-0.5 hover:bg-amber-300 focus:outline-none focus-visible:ring-4 focus-visible:ring-white/60"
              >
                Register your school
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
              </Link>
              <Link
                href="/request-a-quote"
                className="inline-flex items-center rounded-full border border-white/30 px-7 py-3.5 font-semibold text-white transition hover:-translate-y-0.5 hover:bg-white/10 focus:outline-none focus-visible:ring-4 focus-visible:ring-white/60"
              >
                Book a demo
              </Link>
            </div>
          </div>
        </div>
      </Reveal>
    </section>
  )
}
