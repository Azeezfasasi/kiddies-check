"use client";
import { useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { pageNumbers } from "@/utils/pagination";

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
  prefix,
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
  /** Shown before the number, e.g. "₦" */
  prefix?: string;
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
            {prefix && <span className="mr-0.5 text-xl text-slate-400">{prefix}</span>}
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

// ---------------------------------------------------------------------------------------------
// Page-level building blocks

export const btn = {
  primary:
    "inline-flex items-center justify-center gap-2 rounded-full bg-kc-navy px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-kc-navy/20 transition hover:-translate-y-0.5 hover:bg-kc-ink disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:translate-y-0",
  secondary:
    "inline-flex items-center justify-center gap-2 rounded-full border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-kc-navy transition hover:-translate-y-0.5 hover:border-kc-navy/30 hover:shadow-sm disabled:cursor-not-allowed disabled:opacity-60",
  ghost: "inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-100 hover:text-kc-ink",
  danger: "inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-red-600 transition hover:bg-red-50",
  icon: "flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-kc-navy",
};

export const inputClass =
  "w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-kc-ink placeholder-slate-400 transition focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15";

/** Title row at the top of a dashboard page. */
export function PageHeader({ title, subtitle, actions, eyebrow }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; eyebrow?: string }) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between motion-safe:animate-kc-fade-up">
      <div className="min-w-0">
        {eyebrow && <p className="text-xs font-semibold uppercase tracking-[0.16em] text-kc-leaf">{eyebrow}</p>}
        <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-kc-ink sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500 sm:text-base">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

/** Friendly empty or "nothing found" state. */
export function EmptyState({ icon: Icon, title, text, action }: { icon: ComponentType<{ className?: string }>; title: string; text?: ReactNode; action?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
      <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-kc-sky text-kc-navy">
        <Icon className="h-7 w-7" aria-hidden="true" />
      </span>
      <h2 className="mt-4 font-display text-xl font-semibold text-kc-ink">{title}</h2>
      {text && <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">{text}</p>}
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  );
}

/** Search box with an icon and a clear button. */
export function SearchInput({ value, onChange, placeholder = "Search", label = "Search" }: { value: string; onChange: (v: string) => void; placeholder?: string; label?: string }) {
  return (
    <div className="relative min-w-0 flex-1">
      <svg className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
      <input type="search" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className={`${inputClass} pl-10 pr-9`} />
      {value && (
        <button type="button" onClick={() => onChange("")} aria-label="Clear search" className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-600">
          ×
        </button>
      )}
    </div>
  );
}

/** Spinner block for a page or panel that is loading. */
export function LoadingBlock({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-24 text-slate-500" aria-busy="true">
      <span className="h-10 w-10 animate-spin rounded-full border-[3px] border-kc-navy/15 border-t-kc-navy" aria-hidden="true" />
      <p className="text-sm">{label}</p>
    </div>
  );
}

/** Confirmation dialog for destructive actions. Escape or the backdrop cancels. */
export function ConfirmDialog({
  title,
  message,
  confirmLabel = "Delete",
  busy = false,
  tone = "danger",
  onConfirm,
  onCancel,
}: {
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  busy?: boolean;
  tone?: "danger" | "primary";
  onConfirm: () => void;
  onCancel: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onCancel();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [busy, onCancel]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title">
      <div className="kc-anim-fade absolute inset-0 bg-kc-ink/50 backdrop-blur-[2px]" onClick={() => !busy && onCancel()} />
      <div className="kc-anim-drop relative w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl">
        <h2 id="confirm-title" className="font-display text-xl font-semibold text-kc-ink">{title}</h2>
        <div className="mt-2 text-sm text-slate-600">{message}</div>
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" autoFocus onClick={onCancel} disabled={busy} className={btn.secondary}>
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={tone === "danger" ? "inline-flex items-center justify-center gap-2 rounded-full bg-red-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-red-700 disabled:opacity-60" : btn.primary}
          >
            {busy ? "Working…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/** "Showing x–y of z" plus compact page buttons. Renders nothing for a single page. */
export function Pager({ page, pageSize, total, onPage, noun = "items" }: { page: number; pageSize: number; total: number; onPage: (p: number) => void; noun?: string }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total === 0) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  const cell = "min-w-[2.25rem] rounded-lg px-2.5 py-1.5 text-sm font-medium transition";
  return (
    <div className="mt-5 flex flex-col items-center justify-between gap-3 sm:flex-row">
      <p className="text-sm text-slate-500">
        Showing <span className="font-semibold text-kc-ink">{from}–{to}</span> of <span className="font-semibold text-kc-ink">{total}</span> {noun}
      </p>
      {pages > 1 && (
        <nav aria-label="Pagination" className="flex flex-wrap items-center justify-center gap-1">
          <button type="button" onClick={() => onPage(page - 1)} disabled={page === 1} aria-label="Previous page" className={`${cell} text-slate-600 hover:bg-white disabled:opacity-40`}>
            ‹
          </button>
          {pageNumbers(page, pages).map((p, i) =>
            p === "…" ? (
              <span key={`gap-${i}`} className="px-1 text-slate-400" aria-hidden="true">…</span>
            ) : (
              <button
                key={p}
                type="button"
                onClick={() => onPage(p)}
                aria-current={p === page ? "page" : undefined}
                className={`${cell} ${p === page ? "bg-kc-navy text-white shadow-sm" : "text-slate-600 hover:bg-white"}`}
              >
                {p}
              </button>
            )
          )}
          <button type="button" onClick={() => onPage(page + 1)} disabled={page === pages} aria-label="Next page" className={`${cell} text-slate-600 hover:bg-white disabled:opacity-40`}>
            ›
          </button>
        </nav>
      )}
    </div>
  );
}

/** Small "more actions" menu. Opens in a fixed layer so table overflow can't clip it. */
export function ActionMenu({ label, items }: { label: string; items: { label: string; icon: ComponentType<{ className?: string }>; onClick: () => void; danger?: boolean }[] }) {
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!pos) return;
    const close = () => setPos(null);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    document.getElementById("dashboard-scroll")?.addEventListener("scroll", close, { passive: true });
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
      document.getElementById("dashboard-scroll")?.removeEventListener("scroll", close);
    };
  }, [pos]);
  if (items.length === 0) return null;
  return (
    <>
      <button
        ref={btnRef}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={Boolean(pos)}
        onClick={() => {
          if (pos) return setPos(null);
          const r = btnRef.current!.getBoundingClientRect();
          const menuHeight = items.length * 40 + 16;
          const top = r.bottom + menuHeight > window.innerHeight ? Math.max(8, r.top - menuHeight - 4) : r.bottom + 4;
          setPos({ top, right: Math.max(8, window.innerWidth - r.right) });
        }}
        className={btn.icon}
      >
        <svg className="h-5 w-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="5" cy="12" r="1.8" />
          <circle cx="12" cy="12" r="1.8" />
          <circle cx="19" cy="12" r="1.8" />
        </svg>
      </button>
      {pos && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setPos(null)} aria-hidden="true" />
          <div role="menu" className="kc-anim-drop fixed z-50 w-52 rounded-2xl border border-slate-100 bg-white p-1.5 shadow-2xl shadow-kc-navy/15" style={{ top: pos.top, right: pos.right }}>
            {items.map(({ label: l, icon: I, onClick, danger }) => (
              <button
                key={l}
                type="button"
                role="menuitem"
                onClick={() => {
                  setPos(null);
                  onClick();
                }}
                className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm transition ${danger ? "text-red-600 hover:bg-red-50" : "text-slate-700 hover:bg-kc-cream"}`}
              >
                <I className={`h-4 w-4 ${danger ? "" : "text-kc-navy"}`} />
                {l}
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );
}
