"use client";
import { useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";

/** Tones for stat tiles and icon badges: one tint per meaning, consistent across the dashboard. */
export const TONES = {
  navy: "bg-kc-sky text-kc-navy",
  leaf: "bg-emerald-50 text-emerald-700",
  sun: "bg-amber-50 text-amber-700",
  coral: "bg-rose-50 text-rose-700",
  violet: "bg-violet-50 text-violet-700",
  teal: "bg-teal-50 text-teal-700",
  slate: "bg-slate-100 text-slate-700",
} as const;
export type Tone = keyof typeof TONES;

/** Counts up to `value` once, easing out; shows the final value straight away for reduced motion. */
export function AnimatedNumber({ value = 0, decimals = 0, duration = 900 }: { value?: number | string; decimals?: number; duration?: number }) {
  const target = Number(value) || 0;
  const [display, setDisplay] = useState(0);
  const from = useRef(0);

  useEffect(() => {
    const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce) {
      setDisplay(target);
      from.current = target;
      return;
    }
    let frame = 0;
    const start = performance.now();
    const begin = from.current;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(begin + (target - begin) * eased);
      if (t < 1) frame = requestAnimationFrame(step);
      else from.current = target;
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, duration]);

  return <>{display.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}</>;
}

/** A single metric: tinted icon, label, big number and an optional note. */
export function StatTile({
  icon: Icon,
  label,
  value,
  suffix,
  note,
  tone = "navy",
  loading = false,
  decimals = 0,
  index = 0,
}: {
  icon: ComponentType<{ className?: string }>;
  label: string;
  value: number | string;
  suffix?: string;
  note?: string;
  tone?: Tone;
  loading?: boolean;
  decimals?: number;
  index?: number;
}) {
  return (
    <div
      className="group relative overflow-hidden rounded-2xl border border-slate-200/70 bg-white p-5 shadow-sm transition duration-300 hover:-translate-y-0.5 hover:shadow-md motion-safe:animate-kc-fade-up"
      style={{ animationDelay: `${index * 60}ms` }}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium text-slate-500">{label}</p>
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-transform duration-300 group-hover:scale-110 ${TONES[tone]}`}>
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
      </div>
      <div className="mt-2 flex items-baseline gap-1.5">
        {loading ? (
          <span className="h-9 w-16 animate-pulse rounded-lg bg-slate-100" aria-label="Loading" />
        ) : (
          <span className="font-display text-3xl font-semibold tracking-tight text-kc-ink tabular-nums sm:text-[2rem]">
            <AnimatedNumber value={value} decimals={decimals} />
            {suffix && <span className="ml-0.5 text-xl text-slate-400">{suffix}</span>}
          </span>
        )}
      </div>
      {note && <p className="mt-1 text-xs text-slate-500">{note}</p>}
    </div>
  );
}

/** Heading for a block of the dashboard. */
export function SectionHeader({ title, subtitle, action, icon: Icon }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode; icon?: ComponentType<{ className?: string }> }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h2 className="flex items-center gap-2 font-display text-xl font-semibold text-kc-ink sm:text-2xl">
          {Icon && <Icon className="h-5 w-5 text-kc-navy" aria-hidden="true" />}
          {title}
        </h2>
        {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

/** White rounded panel used for charts, lists and forms on the dashboard. */
export function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-slate-200/70 bg-white p-5 shadow-sm sm:p-6 ${className}`}>{children}</div>;
}
