"use client";

import { useState } from "react";
import { BellOff, BellRing, Pencil, Pill, Stethoscope, Trash2 } from "lucide-react";
import toast from "react-hot-toast";
import { btn, ConfirmDialog } from "@/components/dashboard-ui";
import { api } from "@/components/payroll/PayrollUi";
import { LEAVES_SCHOOL, OUTCOME_LABELS } from "@/utils/sickBay";
import type { SickBayEntryView } from "./SickBayModal";

const when = (iso: string, withDay: boolean) =>
  new Date(iso).toLocaleString("en-GB", withDay ? { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" } : { hour: "2-digit", minute: "2-digit" });

/**
 * Sick bay entries, newest first. showPupil: the school's log (each entry names the pupil).
 * Staff who may correct or delete an entry get the buttons; parents just read.
 */
export default function SickBayList({
  entries,
  showPupil = false,
  withDay = true,
  onEdit,
  onChanged,
  onOpenPupil,
}: {
  entries: SickBayEntryView[];
  showPupil?: boolean;
  withDay?: boolean;
  onEdit?: (e: SickBayEntryView) => void;
  onChanged?: () => void;
  onOpenPupil?: (id: string) => void;
}) {
  const [deleting, setDeleting] = useState<SickBayEntryView | null>(null);
  const [busy, setBusy] = useState(false);

  const remove = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await api(`/api/health/log/${deleting.id}`, "DELETE");
      toast.success("Entry deleted");
      setDeleting(null);
      onChanged?.();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <ul className="space-y-2" aria-label="Sick bay entries">
        {entries.map((e) => {
          const leaves = LEAVES_SCHOOL.includes(e.outcome);
          const Icon = e.kind === "visit" ? Stethoscope : Pill;
          return (
            <li key={e.id} className={`rounded-xl border bg-white px-3 py-2.5 ${leaves ? "border-red-200" : "border-slate-200"}`}>
              <div className="flex items-start gap-3">
                <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${e.kind === "visit" ? "bg-kc-sky text-kc-navy" : "bg-violet-50 text-violet-700"}`}>
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1 text-sm">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="font-semibold tabular-nums text-kc-ink">{when(e.at, withDay)}</span>
                    {showPupil && e.student && (
                      onOpenPupil ? (
                        <button type="button" className="font-semibold text-kc-navy hover:underline" onClick={() => onOpenPupil(e.student!.id)}>{e.student.name}</button>
                      ) : (
                        <span className="font-semibold text-kc-ink">{e.student.name}</span>
                      )
                    )}
                    {showPupil && e.className && <span className="text-slate-500">{e.className}</span>}
                    <span className="text-slate-700">{e.kind === "visit" ? e.complaint : "Medicine"}</span>
                    {e.temperature != null && <span className="rounded-full bg-slate-100 px-2 text-xs font-medium text-slate-700">{e.temperature}°C</span>}
                    {e.kind === "visit" && (
                      <span className={`rounded-full px-2 text-xs font-semibold ${leaves ? "bg-red-100 text-red-800" : "bg-emerald-50 text-emerald-700"}`}>{OUTCOME_LABELS[e.outcome]}</span>
                    )}
                  </p>
                  {e.action && <p className="text-slate-600">{e.action}</p>}
                  {e.medicines.length > 0 && (
                    <p className="text-slate-600">
                      Given: {e.medicines.map((m) => `${m.name}${m.dose ? ` ${m.dose}` : ""} at ${when(m.at, false)}`).join(", ")}
                    </p>
                  )}
                  {e.notes && <p className="text-slate-500">{e.notes}</p>}
                  <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-400">
                    {e.parentToldAt ? <BellRing className="h-3 w-3" aria-hidden="true" /> : <BellOff className="h-3 w-3" aria-hidden="true" />}
                    {e.recordedBy ? `By ${e.recordedBy} · ` : ""}
                    {e.parentToldAt ? "Parent told" : e.tellParent ? "Parent alert on" : "Parent not told"}
                  </p>
                </div>
                {(e.canChange || e.canDelete) && (
                  <div className="flex shrink-0 gap-0.5">
                    {e.canChange && onEdit && (
                      <button type="button" className={btn.icon} onClick={() => onEdit(e)} aria-label={`Correct the entry at ${when(e.at, withDay)}`}>
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                    {e.canDelete && (
                      <button type="button" className={btn.icon} onClick={() => setDeleting(e)} aria-label={`Delete the entry at ${when(e.at, withDay)}`}>
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {deleting && (
        <ConfirmDialog
          title="Delete this entry?"
          message="It will be removed from the sick bay log. The deletion is recorded in the activity log."
          confirmLabel="Delete"
          busy={busy}
          onConfirm={remove}
          onCancel={() => setDeleting(null)}
        />
      )}
    </>
  );
}
