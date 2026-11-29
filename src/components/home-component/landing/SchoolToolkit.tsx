import { CalendarCheck2, FileText, LineChart, Megaphone, MonitorCheck, Sparkles } from 'lucide-react'
import SectionHeading from './SectionHeading'
import Reveal from './Reveal'

const TOOLS = [
  {
    Icon: CalendarCheck2,
    title: 'Attendance',
    text: 'Mark the register in seconds from any phone, and spot absence patterns early.',
    tint: 'bg-emerald-50 text-emerald-700 ring-emerald-100',
  },
  {
    Icon: LineChart,
    title: 'Assessments & learning data',
    text: 'Record weekly scores and watch each child’s progress take shape over the term.',
    tint: 'bg-sky-50 text-sky-700 ring-sky-100',
  },
  {
    Icon: FileText,
    title: 'Report cards',
    text: 'Choose the fields your school uses, fill them in on your phone, and publish to parents.',
    tint: 'bg-amber-50 text-amber-700 ring-amber-100',
  },
  {
    Icon: MonitorCheck,
    title: 'CBT exams',
    text: 'Set computer-based tests, diagrams included, and let the marking happen for you.',
    tint: 'bg-violet-50 text-violet-700 ring-violet-100',
  },
  {
    Icon: Megaphone,
    title: 'School messaging',
    text: 'Send announcements to parents, staff or a single class, by inbox and email.',
    tint: 'bg-rose-50 text-rose-700 ring-rose-100',
  },
  {
    Icon: Sparkles,
    title: 'AI learning coach',
    text: 'Gentle, personal suggestions that help teachers and parents support every child.',
    tint: 'bg-indigo-50 text-indigo-700 ring-indigo-100',
  },
]

export default function SchoolToolkit() {
  return (
    <section className="bg-white py-16 sm:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <SectionHeading
          eyebrow="One calm place"
          title="Everything your school day runs on"
          intro="KiddiesCheck brings the register, the markbook, report cards and parent updates together, so teachers spend less time on paperwork and more time with children."
        />
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {TOOLS.map(({ Icon, title, text, tint }, i) => (
            <Reveal as="li" key={title} delay={i * 80}>
              <div className="group h-full rounded-3xl border border-slate-100 bg-white p-6 transition duration-300 hover:-translate-y-1 hover:border-transparent hover:shadow-xl hover:shadow-kc-navy/10 sm:p-7">
                <span
                  className={`flex h-12 w-12 items-center justify-center rounded-2xl ring-1 transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-110 ${tint}`}
                >
                  <Icon className="h-6 w-6" aria-hidden="true" />
                </span>
                <h3 className="mt-5 text-lg font-semibold text-kc-ink">{title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{text}</p>
              </div>
            </Reveal>
          ))}
        </ul>
      </div>
    </section>
  )
}
