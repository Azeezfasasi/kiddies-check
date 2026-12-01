"use client";

/**
 * Small, consistent chart pieces for the dashboard, built in plain HTML/CSS.
 *
 * Rules they follow (see the data-viz notes in each chart):
 * - Text always uses text colours; colour only marks bars, segments and swatches.
 * - Every chart also has a table view, so no value depends on colour or hover alone.
 * - Thin bars with rounded ends, 2px gaps between touching segments, hairline tracks.
 * - Deltas only appear when there is a real earlier period to compare with.
 */

import { useId, useState, type ComponentType, type ReactNode } from "react";
import { ArrowDownRight, ArrowUpRight, CheckCircle2, Clock, Minus, Table2, XCircle } from "lucide-react";

// Fixed colours (validated with the data-viz palette checker on the white card surface)
export const STATUS = {
  good: "#0aac23",
  warning: "#fbb315",
  critical: "#dc3c3d",
} as const;
export const ACCENT = "#257de0"; // single-series bars
export const TRACK = "#eef0f3"; // unfilled part of a bar

const pct = (n: number, total: number) => (total > 0 ? Math.round((n / total) * 100) : 0);
export const formatNumber = (n: number) => n.toLocaleString();

// ---------------------------------------------------------------------------------------------

export function ChartCard({
  title,
  subtitle,
  action,
  children,
  table,
}: {
  title: string;
  subtitle?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  /** The same data as a table, behind a toggle */
  table?: ReactNode;
}) {
  const [showTable, setShowTable] = useState(false);
  const id = useId();
  return (
    <section className="relative rounded-2xl border border-slate-200/70 bg-white p-5 shadow-sm sm:p-6" aria-labelledby={`${id}-title`}>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id={`${id}-title`} className="font-display text-lg font-semibold text-kc-ink sm:text-xl">
            {title}
          </h3>
          {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {action}
          {table && (
            <button
              type="button"
              onClick={() => setShowTable((v) => !v)}
              aria-expanded={showTable}
              aria-controls={`${id}-table`}
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 transition hover:border-kc-navy/30 hover:text-kc-navy"
            >
              <Table2 className="h-3.5 w-3.5" aria-hidden="true" /> {showTable ? "Show chart" : "View as table"}
            </button>
          )}
        </div>
      </div>
      {showTable && table ? (
        <div id={`${id}-table`} className="overflow-x-auto">
          {table}
        </div>
      ) : (
        children
      )}
    </section>
  );
}

/** A plain data table for the table view. */
export function DataTable({ columns, rows }: { columns: string[]; rows: (string | number)[][] }) {
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
          {columns.map((c, i) => (
            <th key={c} className={`px-3 py-2 font-semibold ${i > 0 ? "text-right" : ""}`}>
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {rows.map((r, i) => (
          <tr key={i}>
            {r.map((cell, j) => (
              <td key={j} className={`px-3 py-2 ${j === 0 ? "text-kc-ink" : "text-right tabular-nums text-slate-700"}`}>
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// ---------------------------------------------------------------------------------------------

/** Signed change against a named earlier period. `upIsGood` sets the colour; an arrow and words carry it too. */
export function Delta({ value, suffix = "%", label, upIsGood = true }: { value: number; suffix?: string; label: string; upIsGood?: boolean }) {
  if (value === 0) {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500">
        <Minus className="h-3.5 w-3.5" aria-hidden="true" /> No change {label}
      </span>
    );
  }
  const up = value > 0;
  const good = up === upIsGood;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-semibold ${good ? "text-emerald-700" : "text-red-700"}`}>
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {up ? "+" : "−"}
      {Math.abs(value)}
      {suffix} <span className="font-medium text-slate-500">{label}</span>
    </span>
  );
}

/** One headline number. Sans figures, no decoration. */
export function Figure({
  label,
  value,
  suffix,
  note,
  delta,
  icon: Icon,
  emphasis = false,
}: {
  label: string;
  value: string | number;
  suffix?: string;
  note?: ReactNode;
  delta?: ReactNode;
  icon?: ComponentType<{ className?: string }>;
  emphasis?: boolean;
}) {
  return (
    <div className={`rounded-xl border p-4 ${emphasis ? "border-kc-navy/15 bg-kc-sky/60" : "border-slate-200/80 bg-slate-50/60"}`}>
      <p className="flex items-center gap-1.5 text-sm font-medium text-slate-600">
        {Icon && <Icon className="h-4 w-4 text-slate-400" aria-hidden="true" />}
        {label}
      </p>
      <p className="mt-1.5 flex items-baseline font-sans text-3xl font-semibold tracking-tight text-kc-ink">
        {value}
        {suffix && <span className={`text-lg font-medium text-slate-400 ${suffix.startsWith("/") ? "ml-1.5" : "ml-0.5"}`}>{suffix}</span>}
      </p>
      {delta && <div className="mt-1">{delta}</div>}
      {note && <p className="mt-1 text-xs text-slate-500">{note}</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------

export type BarRow = { key: string; label: string; value: number; color?: string; hint?: string };

/**
 * One bar per row on a shared scale: label, bar, value and share. Rows keep the order given
 * (natural order for ordered bands, largest first for plain categories).
 */
export function BarList({ rows, total, showShare = true, unit }: { rows: BarRow[]; total?: number; showShare?: boolean; unit?: string }) {
  const sum = total ?? rows.reduce((s, r) => s + r.value, 0);
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-3">
      {rows.map((r) => {
        const width = (r.value / max) * 100;
        return (
          // Narrow screens: name and figures on one line, the bar full width underneath
          <li
            key={r.key}
            className="group grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1.5 sm:grid-cols-[minmax(9rem,13rem)_1fr_auto] [grid-template-areas:'name_value'_'bar_bar'] sm:[grid-template-areas:'name_bar_value']"
          >
            <span className="flex min-w-0 items-center gap-2 text-sm text-slate-700 [grid-area:name]">
              {r.color && <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: r.color }} aria-hidden="true" />}
              <span className="truncate" title={r.label}>
                {r.label}
              </span>
            </span>
            <span className="relative h-3 rounded-full [grid-area:bar]" style={{ backgroundColor: TRACK }} aria-hidden="true">
              {r.value > 0 && (
                <span
                  className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-700 ease-out group-hover:brightness-95"
                  style={{ width: `max(${width}%, 6px)`, backgroundColor: r.color || ACCENT }}
                />
              )}
            </span>
            <span className="min-w-[4.5rem] text-right text-sm tabular-nums text-slate-700 [grid-area:value]">
              <span className="font-semibold text-kc-ink">{formatNumber(r.value)}</span>
              {unit && <span className="text-slate-500"> {unit}</span>}
              {showShare && <span className="ml-1.5 text-slate-500">{pct(r.value, sum)}%</span>}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

// ---------------------------------------------------------------------------------------------

export type Segment = { key: string; label: string; value: number; color: string; textColor?: string };

/**
 * One whole split into parts. Tall: shares printed inside blocks that can fit them, legend below.
 * Thin: no text (the row around it carries the figures). Every block shows its name, count and
 * share on hover or keyboard focus.
 */
export function SegmentedBar({ segments, variant = "tall", label }: { segments: Segment[]; variant?: "tall" | "thin"; label: string }) {
  const total = segments.reduce((s, x) => s + x.value, 0);
  const [active, setActive] = useState<string | null>(null);
  const shown = segments.filter((s) => s.value > 0);
  if (total === 0) {
    return <div className={`${variant === "tall" ? "h-7" : "h-2"} rounded-full`} style={{ backgroundColor: TRACK }} aria-label={`${label}: no data`} />;
  }
  const summary = shown.map((s) => `${s.label} ${formatNumber(s.value)} (${pct(s.value, total)}%)`).join(", ");
  return (
    <div className="relative">
      <div className={`flex w-full gap-[2px] ${variant === "tall" ? "h-7" : "h-2"}`} role="img" aria-label={`${label}: ${summary}`}>
        {shown.map((s, i) => {
          const share = pct(s.value, total);
          const first = i === 0;
          const last = i === shown.length - 1;
          const radius = variant === "thin" ? "9999px" : "4px";
          return (
            <div
              key={s.key}
              tabIndex={variant === "tall" ? 0 : -1}
              onMouseEnter={() => setActive(s.key)}
              onMouseLeave={() => setActive(null)}
              onFocus={() => setActive(s.key)}
              onBlur={() => setActive(null)}
              className="relative flex min-w-[3px] items-center overflow-visible outline-none transition-opacity focus-visible:ring-2 focus-visible:ring-kc-navy focus-visible:ring-offset-1"
              style={{
                flexGrow: s.value,
                flexBasis: 0,
                backgroundColor: s.color,
                opacity: active && active !== s.key ? 0.55 : 1,
                borderTopLeftRadius: first ? radius : variant === "thin" ? 0 : "4px",
                borderBottomLeftRadius: first ? radius : variant === "thin" ? 0 : "4px",
                borderTopRightRadius: last ? radius : variant === "thin" ? 0 : "4px",
                borderBottomRightRadius: last ? radius : variant === "thin" ? 0 : "4px",
              }}
            >
              {/* Share inside the block only when it comfortably fits */}
              {variant === "tall" && share >= 9 && (
                <span className="pl-2 text-xs font-semibold" style={{ color: s.textColor || "#ffffff" }}>
                  {share}%
                </span>
              )}
              {active === s.key && (
                <span
                  role="tooltip"
                  className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 -translate-x-1/2 whitespace-nowrap rounded-lg bg-kc-ink px-2.5 py-1.5 text-xs text-white shadow-lg"
                >
                  <span className="font-semibold">{s.label}</span> · {formatNumber(s.value)} · {share}%
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Names for a segmented bar, in block order. Counts are listed only when asked. */
export function Legend({ items, withCounts = false }: { items: Segment[]; withCounts?: boolean }) {
  return (
    <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-sm text-slate-600">
      {items.map((s) => (
        <li key={s.key} className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: s.color }} aria-hidden="true" />
          {s.label}
          {withCounts && <span className="tabular-nums text-slate-500">({formatNumber(s.value)})</span>}
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------------------------------------

/** Status with an icon and a word, never colour alone. */
export function StatusChip({ status, children }: { status: "good" | "warning" | "critical"; children: ReactNode }) {
  const Icon = status === "good" ? CheckCircle2 : status === "warning" ? Clock : XCircle;
  const cls =
    status === "good"
      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
      : status === "warning"
        ? "border-amber-200 bg-amber-50 text-amber-800"
        : "border-red-200 bg-red-50 text-red-800";
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold ${cls}`}>
      <Icon className="h-3.5 w-3.5" aria-hidden="true" /> {children}
    </span>
  );
}

/** Ratio against a limit: same-hue track, figure beside it. */
export function Meter({ value, max, color = STATUS.good, label }: { value: number; max: number; color?: string; label: string }) {
  const share = pct(value, max);
  return (
    <div className="flex items-center gap-3" role="img" aria-label={`${label}: ${value} of ${max} (${share}%)`}>
      <span className="relative h-2 flex-1 rounded-full" style={{ backgroundColor: `${color}26` }} aria-hidden="true">
        <span className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-700" style={{ width: `${share}%`, backgroundColor: color }} />
      </span>
      {/* Fixed width so every meter's track ends at the same point */}
      <span className="w-[4.75rem] shrink-0 text-right text-sm tabular-nums text-slate-600">
        <span className="font-semibold text-kc-ink">{value}</span> of {max}
      </span>
    </div>
  );
}

/** Calm empty state inside a chart card. */
export function ChartEmpty({ children }: { children: ReactNode }) {
  return <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-10 text-center text-sm text-slate-500">{children}</p>;
}
