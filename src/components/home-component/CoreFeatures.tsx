import React from 'react';
import { MessageSquareText, Sparkles, TrendingUp } from 'lucide-react';
import SectionHeading from './landing/SectionHeading';
import Reveal from './landing/Reveal';

// Illustrative class averages for the mock chart
const WEEKS = [
  { label: 'Wk 1', value: 58 },
  { label: 'Wk 2', value: 62 },
  { label: 'Wk 3', value: 61 },
  { label: 'Wk 4', value: 67 },
  { label: 'Wk 5', value: 71 },
  { label: 'Wk 6', value: 76 },
];

const CHAT = [
  { from: 'Teacher', text: 'Tobi struggled with fractions this week. Any ideas?', mine: true },
  { from: 'AI coach', text: 'Try pizza-slice visuals, then 10-minute practice on halves and quarters. I’ve drafted a note for his parents too.', mine: false },
];

function MiniChart() {
  return (
    <div className="rounded-2xl bg-white p-5 shadow-inner ring-1 ring-slate-100">
      <div className="flex items-baseline justify-between">
        <p className="text-sm font-semibold text-kc-ink">Primary 4 · Mathematics</p>
        <p className="flex items-center gap-1 text-xs font-semibold text-kc-leaf">
          <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" /> +18 pts this term
        </p>
      </div>
      <p className="text-xs text-slate-500">Class average by week (%)</p>
      <div className="relative mt-4 h-44" role="img" aria-label="Bar chart: class average rising from 58% in week 1 to 76% in week 6">
        {[25, 50, 75].map((g) => (
          <div key={g} aria-hidden="true" className="absolute inset-x-0 border-t border-dashed border-slate-100" style={{ bottom: `${g}%` }} />
        ))}
        <div className="relative flex h-full items-end gap-3 sm:gap-4">
          {WEEKS.map((w, i) => {
            const last = i === WEEKS.length - 1;
            return (
              <div key={w.label} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
                <span className={`text-[11px] font-semibold ${last ? 'text-kc-navy' : 'text-slate-400'}`}>{w.value}</span>
                <div
                  className={`w-full max-w-[2.5rem] origin-bottom scale-y-0 rounded-t-lg transition-transform duration-700 ease-out group-data-[shown=true]/reveal:scale-y-100 motion-reduce:transition-none ${
                    last ? 'bg-kc-navy' : 'bg-[#2a78d6]/70'
                  }`}
                  style={{ height: `${w.value}%`, transitionDelay: `${200 + i * 90}ms` }}
                />
              </div>
            );
          })}
        </div>
      </div>
      <div className="mt-2 flex gap-3 sm:gap-4">
        {WEEKS.map((w) => (
          <span key={w.label} className="flex-1 text-center text-[11px] text-slate-400">{w.label}</span>
        ))}
      </div>
    </div>
  );
}

export default function CoreFeatures() {
  return (
    <section className="relative overflow-hidden bg-kc-sky/60 py-16 sm:py-24">
      <div aria-hidden="true" className="pointer-events-none absolute -left-20 top-1/3 h-72 w-72 rounded-full bg-white/70 blur-3xl" />
      <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <SectionHeading
          eyebrow="See it in action"
          title="Progress you can see, not paperwork you chase"
          intro="Teachers record as they go. KiddiesCheck turns it into clear pictures for leaders and parents, and gentle next steps for every child."
        />

        <div className="grid gap-6 lg:grid-cols-5">
          {/* Insights */}
          <Reveal className="lg:col-span-3">
            <article className="h-full rounded-3xl bg-gradient-to-br from-white to-kc-cream p-6 shadow-xl shadow-kc-navy/5 ring-1 ring-slate-100 sm:p-8">
              <h3 className="font-display text-2xl font-semibold text-kc-ink">Real-time assessment insights</h3>
              <p className="mt-2 text-sm text-slate-600">Weekly scores become trends you can act on, and children who need a hand are flagged early.</p>
              <div className="mt-6">
                <MiniChart />
              </div>
            </article>
          </Reveal>

          <div className="grid gap-6 lg:col-span-2">
            {/* AI coach */}
            <Reveal delay={120}>
              <article className="rounded-3xl bg-white p-6 shadow-xl shadow-kc-navy/5 ring-1 ring-slate-100 sm:p-7">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
                    <Sparkles className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <h3 className="font-display text-xl font-semibold text-kc-ink">AI learning coach</h3>
                </div>
                <div className="mt-5 space-y-3">
                  {CHAT.map((m, i) => (
                    <div
                      key={i}
                      className={`max-w-[90%] translate-y-2 rounded-2xl px-4 py-2.5 text-sm opacity-0 transition-all duration-500 group-data-[shown=true]/reveal:translate-y-0 group-data-[shown=true]/reveal:opacity-100 motion-reduce:transition-none ${
                        m.mine ? 'ml-auto rounded-br-md bg-kc-navy text-white' : 'rounded-bl-md bg-indigo-50 text-slate-700'
                      }`}
                      style={{ transitionDelay: `${400 + i * 700}ms` }}
                    >
                      <span className={`block text-[11px] font-semibold ${m.mine ? 'text-blue-200' : 'text-indigo-600'}`}>{m.from}</span>
                      {m.text}
                    </div>
                  ))}
                </div>
              </article>
            </Reveal>

            {/* Remarks */}
            <Reveal delay={220}>
              <article className="rounded-3xl bg-white p-6 shadow-xl shadow-kc-navy/5 ring-1 ring-slate-100 sm:p-7">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
                    <MessageSquareText className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <h3 className="font-display text-xl font-semibold text-kc-ink">Feedback that lands</h3>
                </div>
                <div className="mt-5 space-y-3 text-sm">
                  <div className="rounded-2xl border border-amber-100 bg-amber-50/60 p-3">
                    <p className="text-[11px] font-semibold text-amber-700">10:08 AM · Mrs. Adeyemi, class teacher</p>
                    <p className="mt-1 text-slate-700">Amaka read her whole story aloud today. So proud of her!</p>
                  </div>
                  <div className="rounded-2xl border border-slate-100 bg-slate-50 p-3">
                    <p className="text-[11px] font-semibold text-slate-500">10:14 AM · Parent · <span className="text-kc-leaf">Read ✓</span></p>
                    <p className="mt-1 text-slate-700">Thank you! We’ll keep reading together at bedtime.</p>
                  </div>
                </div>
              </article>
            </Reveal>
          </div>
        </div>
      </div>
    </section>
  );
}
