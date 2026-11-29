import React from 'react';
import { BellRing, Clock3, Users } from 'lucide-react';
import SectionHeading from './landing/SectionHeading';
import Reveal from './landing/Reveal';

const IMPACT = [
  {
    Icon: Users,
    value: '85%+',
    title: 'Parent engagement',
    description: 'Real-time updates help parents stay informed and get involved without delays.',
  },
  {
    Icon: Clock3,
    value: '40%',
    title: 'Less time on records',
    description: 'One workflow for class assessments, feedback and progress records.',
  },
  {
    Icon: BellRing,
    value: 'Real-time',
    title: 'Accountability',
    description: 'Automatic notices and clear dashboards keep school leaders in control.',
  },
];

export default function VisualizeImpact() {
  return (
    <section className="relative overflow-hidden bg-kc-ink py-16 sm:py-24">
      <div aria-hidden="true" className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-kc-navy blur-3xl" />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-8 left-8 h-24 w-40 opacity-20"
        style={{ backgroundImage: 'radial-gradient(#f5b83d 1.2px, transparent 1.2px)', backgroundSize: '14px 14px' }}
      />
      <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <SectionHeading
          tone="dark"
          eyebrow="Expected impact"
          title="The difference your school community can expect"
          intro="Outcomes that build trust between parents, teachers and school leaders, on one shared platform."
        />
        <div className="grid gap-6 md:grid-cols-3">
          {IMPACT.map(({ Icon, value, title, description }, i) => (
            <Reveal key={title} delay={i * 120}>
              <article className="group h-full rounded-3xl border border-white/10 bg-white/5 p-7 backdrop-blur transition duration-300 hover:-translate-y-1 hover:bg-white/10">
                <Icon className="h-7 w-7 text-kc-sun transition-transform duration-300 group-hover:scale-110" aria-hidden="true" />
                <p className="mt-6 font-display text-5xl font-semibold tracking-tight text-white">{value}</p>
                <h3 className="mt-2 text-lg font-semibold text-kc-sun">{title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-blue-100/90">{description}</p>
              </article>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
