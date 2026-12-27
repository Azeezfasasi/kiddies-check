"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, HeartPulse } from "lucide-react";
import type { HealthLevel } from "@/utils/health";

export type HealthFlag = { level: HealthLevel; highlights: string[] };
type Flags = Record<string, HealthFlag>;

/**
 * Health badges for the pupils on a page (the register, a class list, a profile). Quiet when the
 * person can't see health records or the network is down: the page just shows no badges.
 */
export function useHealthFlags({ schoolId, classId, studentId, enabled = true }: { schoolId?: string | null; classId?: string | null; studentId?: string | null; enabled?: boolean }) {
  const [flags, setFlags] = useState<Flags>({});
  const [access, setAccess] = useState(false);
  const [visible, setVisible] = useState(false);

  const load = useCallback(async () => {
    if (!enabled || !schoolId) return;
    const q = new URLSearchParams({ schoolId });
    if (classId) q.set("classId", classId);
    if (studentId) q.set("studentId", studentId);
    try {
      const r = await fetch(`/api/health/flags?${q}`, { credentials: "same-origin" });
      if (!r.ok) return;
      const d = await r.json();
      setFlags(d.flags || {});
      setAccess(!!d.access);
      setVisible(!!d.visible);
    } catch {
      // Offline or failed: no badges
    }
  }, [schoolId, classId, studentId, enabled]);

  useEffect(() => {
    setFlags({});
    load();
  }, [load]);

  return { flags, access, visible, reload: load };
}

/**
 * A small badge beside a pupil's name: red for a severe allergy, amber for other health needs.
 * With onClick it's a button that opens the record; the highlights are its tooltip.
 */
export function HealthBadge({ flag, onClick, compact = false }: { flag?: HealthFlag | null; onClick?: () => void; compact?: boolean }) {
  if (!flag || flag.level === "none") return null;
  const severe = flag.level === "severe";
  const label = severe ? "Severe allergy" : "Health needs";
  const tip = flag.highlights.length ? `${label}: ${flag.highlights.join(", ")}` : label;
  const Icon = severe ? AlertTriangle : HeartPulse;
  const cls = `inline-flex shrink-0 items-center gap-1 rounded-full font-semibold ${compact ? "px-1.5 py-0.5 text-[11px]" : "px-2 py-0.5 text-xs"} ${
    severe ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-900"
  }`;
  const body = (
    <>
      <Icon className="h-3 w-3" aria-hidden="true" />
      {compact ? <span className="sr-only">{label}</span> : label}
    </>
  );
  if (!onClick)
    return (
      <span className={cls} title={tip}>
        {body}
      </span>
    );
  return (
    <button
      type="button"
      title={tip}
      aria-label={`${tip}. Open health record`}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={`${cls} transition hover:brightness-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-kc-navy/40`}
    >
      {body}
    </button>
  );
}
