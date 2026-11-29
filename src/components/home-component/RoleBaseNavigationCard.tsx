import Link from 'next/link';
import { ArrowRight, Check, HeartHandshake, Presentation, School } from 'lucide-react';
import SectionHeading from './landing/SectionHeading';
import Reveal from './landing/Reveal';

const ROLE_CARDS = [
  {
    role: 'School leaders',
    tagline: 'Run your whole school from one dashboard',
    points: ['Staff, classes and student records', 'Attendance and performance at a glance', 'Announcements to parents and staff'],
    href: '/register?role=school-leader',
    cta: 'Register your school',
    Icon: School,
    accent: 'bg-kc-navy text-white',
    bar: 'bg-kc-navy',
  },
  {
    role: 'Teachers',
    tagline: 'Less paperwork, more teaching',
    points: ['Quick attendance and assessment entry', 'Report cards from your phone', 'Feedback parents actually read'],
    href: '/register?role=teacher',
    cta: 'Join as a teacher',
    Icon: Presentation,
    accent: 'bg-kc-leaf text-white',
    bar: 'bg-kc-leaf',
  },
  {
    role: 'Parents',
    tagline: 'Know how your child is really doing',
    points: ['Progress charts and report cards', 'School messages in one inbox', 'Ideas to support learning at home'],
    href: '/register?role=parent',
    cta: 'Join as a parent',
    Icon: HeartHandshake,
    accent: 'bg-kc-coral text-white',
    bar: 'bg-kc-coral',
  },
];

export default function RoleBaseNavigationCard() {
  return (
    <section className="bg-white py-16 sm:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <SectionHeading
          eyebrow="Who it's for"
          title="Made for everyone who cares about a child's learning"
          intro="Each person gets a view built for their day, all working from the same up-to-date picture of every child."
        />

        <div className="grid gap-6 md:grid-cols-3">
          {ROLE_CARDS.map(({ role, tagline, points, href, cta, Icon, accent, bar }, i) => (
            <Reveal key={role} delay={i * 110}>
              <Link
                href={href}
                className="group relative flex h-full flex-col overflow-hidden rounded-3xl border border-slate-100 bg-kc-cream/60 p-7 transition duration-300 hover:-translate-y-1.5 hover:bg-white hover:shadow-2xl hover:shadow-kc-navy/10 focus:outline-none focus-visible:ring-4 focus-visible:ring-kc-sun/60"
              >
                <span aria-hidden="true" className={`absolute inset-x-0 top-0 h-1.5 origin-left scale-x-0 transition-transform duration-500 group-hover:scale-x-100 ${bar}`} />
                <span className={`flex h-14 w-14 items-center justify-center rounded-2xl shadow-lg transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-105 ${accent}`}>
                  <Icon className="h-7 w-7" aria-hidden="true" />
                </span>
                <h3 className="mt-6 font-display text-2xl font-semibold text-kc-ink">{role}</h3>
                <p className="mt-1 text-slate-600">{tagline}</p>
                <ul className="mt-5 flex-1 space-y-2.5">
                  {points.map((p) => (
                    <li key={p} className="flex items-start gap-2.5 text-sm text-slate-700">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-kc-leaf" aria-hidden="true" />
                      {p}
                    </li>
                  ))}
                </ul>
                <span className="mt-7 inline-flex items-center gap-2 text-sm font-semibold text-kc-navy">
                  {cta}
                  <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1.5" aria-hidden="true" />
                </span>
              </Link>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
