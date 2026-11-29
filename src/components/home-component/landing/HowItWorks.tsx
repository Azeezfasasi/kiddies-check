import { School, PencilLine, HeartHandshake } from 'lucide-react'
import SectionHeading from './SectionHeading'
import Reveal from './Reveal'

const STEPS = [
  {
    Icon: School,
    title: 'Set up your school',
    text: 'Add your classes, subjects and staff, or invite your team by email. We’ll help you get going.',
  },
  {
    Icon: PencilLine,
    title: 'Teachers record as they teach',
    text: 'Attendance, assessments and feedback take minutes, from any phone, in the classroom.',
  },
  {
    Icon: HeartHandshake,
    title: 'Parents follow along',
    text: 'Progress, report cards and school messages reach families automatically.',
  },
]

export default function HowItWorks() {
  return (
    <section className="bg-white py-16 sm:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <SectionHeading eyebrow="How it works" title="Up and running in three simple steps" />
        <ol className="relative grid gap-10 md:grid-cols-3 md:gap-8">
          {/* Dotted path joining the steps */}
          <div aria-hidden="true" className="absolute left-[16%] right-[16%] top-8 hidden border-t-2 border-dashed border-kc-sun/60 md:block" />
          {STEPS.map(({ Icon, title, text }, i) => (
            <Reveal as="li" key={title} delay={i * 150} className="relative text-center">
              <div className="relative mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-kc-cream text-kc-navy ring-8 ring-white transition-transform duration-300 hover:scale-110">
                <Icon className="h-7 w-7" aria-hidden="true" />
                <span className="absolute -right-1 -top-1 flex h-6 w-6 items-center justify-center rounded-full bg-kc-sun text-xs font-bold text-kc-ink">
                  {i + 1}
                </span>
              </div>
              <h3 className="mt-6 font-display text-xl font-semibold text-kc-ink">{title}</h3>
              <p className="mx-auto mt-2 max-w-xs text-sm leading-relaxed text-slate-600">{text}</p>
            </Reveal>
          ))}
        </ol>
      </div>
    </section>
  )
}
