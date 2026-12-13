"use client";

import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Link2, Loader2, X } from "lucide-react";
import toast from "react-hot-toast";
import { btn, LoadingBlock } from "@/components/dashboard-ui";

type Match = { studentId: string; studentName: string; className: string; guardianEmail: string; parentId: string; parentName: string };
type Found = { matches: Match[]; staffEmails: number; noAccount: number };

/**
 * Children with no parent whose parent / guardian email matches a parent account.
 * Staff tick the ones to link (all ticked to start with).
 */
export default function ParentMatchesModal({ schoolId, onClose, onLinked }: { schoolId: string; onClose: () => void; onLinked: () => void }) {
  const [found, setFound] = useState<Found | null>(null);
  const [failed, setFailed] = useState("");
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const res = await fetch(`/api/school/parent-matches?schoolId=${schoolId}`);
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || data.message || "Couldn't look for matches");
        if (!live) return;
        setFound(data);
        setChosen(new Set(data.matches.map((m: Match) => m.studentId)));
      } catch (error) {
        if (live) setFailed(error instanceof Error ? error.message : "Couldn't look for matches");
      }
    })();
    return () => {
      live = false;
    };
  }, [schoolId]);

  // Grouped by parent, so siblings show together
  const groups = useMemo(() => {
    const map = new Map<string, { parentName: string; email: string; children: Match[] }>();
    for (const m of found?.matches ?? []) {
      const g = map.get(m.parentId) ?? { parentName: m.parentName, email: m.guardianEmail, children: [] };
      g.children.push(m);
      map.set(m.parentId, g);
    }
    return [...map.entries()];
  }, [found]);

  const total = found?.matches.length ?? 0;
  const toggle = (id: string) =>
    setChosen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const allOn = total > 0 && chosen.size === total;

  const link = async () => {
    if (!chosen.size) return;
    setBusy(true);
    try {
      const res = await fetch("/api/school/parent-matches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ schoolId, studentIds: [...chosen] }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || data.message || "Couldn't link the parents");
      toast.success(`${data.linked} ${data.linked === 1 ? "child" : "children"} linked to ${data.linked === 1 ? "a parent" : "their parents"}`);
      if (data.skipped > 0) toast(`${data.skipped} had changed since the list loaded and ${data.skipped === 1 ? "was" : "were"} left alone`, { icon: "ℹ️" });
      onLinked();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't link the parents");
    } finally {
      setBusy(false);
    }
  };

  const close = () => !busy && onClose();

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="pm-title">
      <div className="kc-anim-fade absolute inset-0 bg-kc-ink/50 backdrop-blur-[2px]" onClick={close} />
      <div className="kc-anim-drop relative flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 bg-gradient-to-br from-kc-sky/70 via-white to-kc-cream/60 px-5 py-4">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-kc-navy text-white shadow-md shadow-kc-navy/20">
              <Link2 className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 id="pm-title" className="font-display text-xl font-semibold text-kc-ink">
                Find parent matches
              </h2>
              <p className="text-sm text-slate-500">Children with no parent yet whose parent / guardian email matches a parent account.</p>
            </div>
          </div>
          <button type="button" onClick={close} disabled={busy} className={btn.icon} aria-label="Close">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5">
          {failed ? (
            <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{failed}</p>
          ) : !found ? (
            <LoadingBlock label="Looking for matches…" />
          ) : total === 0 ? (
            <div className="py-6 text-center">
              <CheckCircle2 className="mx-auto h-10 w-10 text-kc-leaf" aria-hidden="true" />
              <p className="mt-3 font-semibold text-kc-ink">No new matches</p>
              <p className="mx-auto mt-1 max-w-sm text-sm text-slate-500">
                Every child whose parent / guardian email belongs to a parent account is already linked.
              </p>
            </div>
          ) : (
            <>
              <label className="mb-3 flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={allOn}
                  onChange={() => setChosen(allOn ? new Set() : new Set(found.matches.map((m) => m.studentId)))}
                  className="h-4 w-4 rounded border-slate-300 text-kc-navy focus:ring-kc-navy"
                />
                Select all ({total})
              </label>
              <ul className="space-y-3">
                {groups.map(([parentId, g]) => (
                  <li key={parentId} className="rounded-2xl border border-slate-200/80 p-3">
                    <p className="font-semibold text-kc-ink">{g.parentName}</p>
                    <p className="truncate text-xs text-slate-500">{g.email}</p>
                    <ul className="mt-2 space-y-1">
                      {g.children.map((m) => (
                        <li key={m.studentId}>
                          <label className="flex cursor-pointer items-center gap-2 rounded-lg px-1 py-1 text-sm hover:bg-slate-50">
                            <input
                              type="checkbox"
                              checked={chosen.has(m.studentId)}
                              onChange={() => toggle(m.studentId)}
                              className="h-4 w-4 rounded border-slate-300 text-kc-navy focus:ring-kc-navy"
                            />
                            <span className="min-w-0 flex-1 truncate text-slate-800">{m.studentName}</span>
                            {m.className && <span className="shrink-0 text-xs text-slate-500">{m.className}</span>}
                          </label>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            </>
          )}
          {found && (found.staffEmails > 0 || found.noAccount > 0) && (
            <div className="mt-4 space-y-1 text-xs text-slate-500">
              {found.noAccount > 0 && (
                <p>
                  {found.noAccount} {found.noAccount === 1 ? "child has a parent email" : "children have parent emails"} with no account yet. They&apos;re linked when the parent joins.
                </p>
              )}
              {found.staffEmails > 0 && (
                <p>
                  {found.staffEmails} {found.staffEmails === 1 ? "child has a parent email that belongs" : "children have parent emails that belong"} to a staff account. Link those manually from the Students page.
                </p>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3">
          <button type="button" onClick={close} disabled={busy} className={btn.secondary}>
            {total ? "Cancel" : "Close"}
          </button>
          {total > 0 && (
            <button type="button" onClick={link} disabled={busy || !chosen.size} className={btn.primary}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              Link {chosen.size} {chosen.size === 1 ? "child" : "children"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
