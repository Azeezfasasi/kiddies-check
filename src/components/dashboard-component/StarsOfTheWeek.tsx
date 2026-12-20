"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { EyeOff, Loader2, Medal, PartyPopper, RotateCcw, School, Star, Trophy } from "lucide-react";
import toast from "react-hot-toast";
import { ConfirmDialog } from "@/components/dashboard-ui";
import { cachedFetch } from "@/utils/clientCache";

type Card = {
  id: string;
  name: string;
  subtitle: string;
  reasons: { label: string; value: string }[];
  isYou: boolean;
  isYourChild: boolean;
  celebrations: number;
  celebratedByMe: boolean;
};
type SchoolStars = {
  schoolId: string;
  schoolName: string;
  week: { label: string; start: string; end: string };
  teacher: Card | null;
  student: Card | null;
  canHide: boolean;
  readOnly?: boolean;
  hidden: { teacher: number; student: number } | null;
};
type Kind = "teacher" | "student";
type Network = {
  week: { label: string; start: string; end: string };
  winner: { id: string; name: string; subtitle: string; score: number; reasons: { label: string; value: string }[] } | null;
  runnersUp: { id: string; name: string; score: number }[];
} | null;

/** School of the week across every school (admins and all-schools platform staff only). */
function SchoolOfTheWeek({ network }: { network: NonNullable<Network> }) {
  const w = network.winner;
  return (
    <article className="flex flex-col overflow-hidden rounded-2xl border border-slate-200/70 bg-white shadow-sm">
      <header className="flex items-center justify-between gap-2 bg-gradient-to-r from-[#1e3a8a] to-[#2f5fb8] px-5 py-3 text-white">
        <h3 className="flex items-center gap-2 font-semibold">
          <Trophy className="h-5 w-5" aria-hidden="true" /> School of the week
        </h3>
        <span className="rounded-full bg-white/20 px-2.5 py-1 text-xs font-medium">All schools</span>
      </header>
      {w ? (
        <div className="flex flex-1 flex-col gap-4 p-5">
          <div className="flex items-center gap-4">
            <span className="relative flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-kc-sky text-kc-navy">
              <School className="h-7 w-7" aria-hidden="true" />
              <span className="absolute -bottom-1 -right-1 flex h-7 w-7 items-center justify-center rounded-full bg-kc-sun text-white ring-2 ring-white">
                <Star className="h-4 w-4 fill-current" aria-hidden="true" />
              </span>
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate font-display text-xl font-semibold text-kc-ink">{w.name}</p>
              {w.subtitle && <p className="truncate text-sm text-slate-500">{w.subtitle}</p>}
            </div>
            <span className="shrink-0 text-right">
              <span className="block font-display text-2xl font-semibold text-kc-navy">{w.score}</span>
              <span className="block text-[10px] uppercase tracking-wide text-slate-400">score</span>
            </span>
          </div>
          <ul className="flex flex-wrap gap-1.5">
            {w.reasons.map((r) => (
              <li key={r.label} className="rounded-full bg-kc-sky px-2.5 py-1 text-xs text-kc-navy">
                <span className="font-semibold">{r.value}</span> {r.label.toLowerCase()}
              </li>
            ))}
          </ul>
          {network.runnersUp.length > 0 && (
            <div className="mt-auto border-t border-slate-100 pt-3">
              <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Runners-up</p>
              <ol className="space-y-1">
                {network.runnersUp.map((p, i) => (
                  <li key={p.id} className="flex items-center gap-2 text-sm">
                    <Medal className={`h-4 w-4 ${i === 0 ? "text-slate-400" : "text-amber-700"}`} aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate text-slate-700">{p.name}</span>
                    <span className="font-semibold text-kc-ink">{p.score}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}
          <Link href="/dashboard/manage-schools" className="text-sm font-semibold text-kc-navy hover:underline">
            See all schools
          </Link>
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-8 text-center">
          <p className="font-medium text-kc-ink">No school of the week this time</p>
          <p className="max-w-xs text-sm text-slate-500">No school recorded enough attendance and assessments last week.</p>
        </div>
      )}
    </article>
  );
}

const KIND = {
  teacher: { title: "Teacher of the week", header: "from-[#b7791f] to-[#f5b83d]", avatar: "bg-amber-100 text-amber-800", chip: "bg-amber-50 text-amber-900", empty: "Not enough sign-ins, register marking or assessments were recorded last week to pick a teacher." },
  student: { title: "Student of the week", header: "from-[#15803d] to-[#34a853]", avatar: "bg-emerald-100 text-emerald-800", chip: "bg-emerald-50 text-emerald-900", empty: "Not enough assessments were recorded last week to pick a student." },
} as const;

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase();
const weekText = (label: string) => label.replace(/\s*\(Week \d+\)/, "");

/**
 * Last week's teacher and student of the week for the viewer's school (staff) or their
 * children's schools (parents), with a celebrate button and, for school leaders and
 * learning specialists, "Hide this pick".
 */
export default function StarsOfTheWeek({ parent = false }: { parent?: boolean }) {
  const [schools, setSchools] = useState<SchoolStars[] | null>(null);
  const [network, setNetwork] = useState<Network>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ schoolId: string; kind: Kind; name: string } | null>(null);

  const load = useCallback(() => {
    const schoolId = parent ? "" : localStorage.getItem("activeSchoolId") || localStorage.getItem("schoolId") || "";
    // Without a school selected, admins still get the school of the week
    cachedFetch(`/api/school/stars${schoolId ? `?schoolId=${schoolId}` : ""}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        setSchools(d?.schools ?? []);
        setNetwork(d?.network ?? null);
      })
      .catch(() => setSchools([]));
  }, [parent]);
  useEffect(load, [load]);

  const act = async (schoolId: string, kind: Kind, action: "celebrate" | "hide" | "unhide") => {
    setBusy(`${schoolId}-${kind}-${action}`);
    try {
      const res = await fetch("/api/school/stars", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ schoolId, kind, action }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.message || "Couldn't save that");
      setSchools((prev) => prev?.map((s) => (s.schoolId === schoolId ? d.school : s)) ?? prev);
      if (action === "hide") toast.success("Pick hidden. The next one is shown instead.");
      if (action === "unhide") toast.success("Hidden picks are back");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save that");
    } finally {
      setBusy(null);
    }
  };

  // Nothing to show: no school, or no stars and nothing hidden
  const visible = (schools ?? []).filter((s) => s.teacher || s.student || s.canHide);
  if (!schools || (visible.length === 0 && !network)) return null;

  return (
    <section aria-labelledby="stars-heading" className="mt-6 space-y-6">
      {visible.length === 0 && network && (
        <div>
          <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
            <h2 id="stars-heading" className="flex items-center gap-2 font-display text-xl font-semibold text-kc-ink">
              <Star className="h-5 w-5 fill-kc-sun text-kc-sun" aria-hidden="true" /> Stars of the week
            </h2>
            <p className="text-sm text-slate-500">Last week, {weekText(network.week.label)}</p>
          </div>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <SchoolOfTheWeek network={network} />
          </div>
          <p className="mt-2 text-sm text-slate-500">Switch to a school to see its teacher and student of the week.</p>
        </div>
      )}
      {visible.map((s, si) => (
        <div key={s.schoolId}>
          <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
            <h2 id="stars-heading" className="flex items-center gap-2 font-display text-xl font-semibold text-kc-ink">
              <Star className="h-5 w-5 fill-kc-sun text-kc-sun" aria-hidden="true" /> Stars of the week
              {visible.length > 1 && <span className="text-base font-normal text-slate-500">· {s.schoolName}</span>}
            </h2>
            <p className="text-sm text-slate-500">Last week, {weekText(s.week.label)}</p>
          </div>
          {s.readOnly && <p className="mb-3 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">Stars of the week are view-only for your school right now, so celebrating is paused.</p>}
          <div className={`grid gap-4 md:grid-cols-2 ${network && si === 0 ? "xl:grid-cols-3" : ""}`}>
            {network && si === 0 && <SchoolOfTheWeek network={network} />}
            {(["teacher", "student"] as Kind[]).map((kind) => {
              const c = s[kind];
              const meta = KIND[kind];
              const hiddenCount = s.hidden?.[kind] ?? 0;
              return (
                <article key={kind} className="flex flex-col overflow-hidden rounded-2xl border border-slate-200/70 bg-white shadow-sm">
                  <header className={`flex items-center justify-between gap-2 bg-gradient-to-r px-5 py-3 text-white ${meta.header}`}>
                    <h3 className="flex items-center gap-2 font-semibold">
                      <Trophy className="h-5 w-5" aria-hidden="true" /> {meta.title}
                    </h3>
                    {s.canHide && c && (
                      <button
                        type="button"
                        onClick={() => setConfirm({ schoolId: s.schoolId, kind, name: c.name })}
                        className="inline-flex items-center gap-1 rounded-full bg-white/20 px-2.5 py-1 text-xs font-medium hover:bg-white/30"
                      >
                        <EyeOff className="h-3.5 w-3.5" aria-hidden="true" /> Hide this pick
                      </button>
                    )}
                  </header>

                  {c ? (
                    <div className="flex flex-1 flex-col gap-4 p-5">
                      {(c.isYou || c.isYourChild) && (
                        <p className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-kc-sun/25 to-kc-cream px-3 py-2 text-sm font-semibold text-kc-ink">
                          <PartyPopper className="h-5 w-5 text-amber-600" aria-hidden="true" />
                          {c.isYou ? "Congratulations, you're Teacher of the week!" : `${c.name.split(" ")[0]} is Student of the week!`}
                        </p>
                      )}
                      <div className="flex items-center gap-4">
                        <span className={`relative flex h-16 w-16 shrink-0 items-center justify-center rounded-full text-lg font-bold ${meta.avatar}`}>
                          {initials(c.name)}
                          <span className="absolute -bottom-1 -right-1 flex h-7 w-7 items-center justify-center rounded-full bg-kc-sun text-white ring-2 ring-white">
                            <Star className="h-4 w-4 fill-current" aria-hidden="true" />
                          </span>
                        </span>
                        <div className="min-w-0">
                          <p className="truncate font-display text-xl font-semibold text-kc-ink">{c.name}</p>
                          {c.subtitle && <p className="truncate text-sm text-slate-500">{c.subtitle}</p>}
                        </div>
                      </div>
                      {c.reasons.length > 0 && (
                        <ul className="flex flex-wrap gap-1.5">
                          {c.reasons.map((r) => (
                            <li key={r.label} className={`rounded-full px-2.5 py-1 text-xs ${meta.chip}`}>
                              <span className="font-semibold">{r.value}</span> {r.label.toLowerCase()}
                            </li>
                          ))}
                        </ul>
                      )}
                      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                        <span className="text-sm text-slate-500" aria-live="polite">
                          {c.celebrations ? `${c.celebrations} ${c.celebrations === 1 ? "person" : "people"} celebrated` : "Be the first to celebrate"}
                        </span>
                        <button
                          type="button"
                          disabled={c.celebratedByMe || busy !== null || !!s.readOnly}
                          onClick={() => act(s.schoolId, kind, "celebrate")}
                          className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold transition ${
                            c.celebratedByMe ? "bg-emerald-50 text-emerald-700" : "bg-kc-navy text-white shadow-md shadow-kc-navy/20 hover:-translate-y-0.5 hover:bg-kc-ink"
                          }`}
                        >
                          {busy === `${s.schoolId}-${kind}-celebrate` ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <span aria-hidden="true">👏</span>}
                          {c.celebratedByMe ? "You celebrated" : "Celebrate"}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-8 text-center">
                      <p className="font-medium text-kc-ink">No {kind} of the week this time</p>
                      <p className="max-w-xs text-sm text-slate-500">{hiddenCount ? "All picks for last week have been hidden." : meta.empty}</p>
                    </div>
                  )}

                  {s.canHide && hiddenCount > 0 && (
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => act(s.schoolId, kind, "unhide")}
                      className="flex items-center justify-center gap-1.5 border-t border-slate-100 bg-slate-50 py-2 text-xs font-medium text-slate-600 hover:text-kc-navy"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> {hiddenCount} hidden pick{hiddenCount === 1 ? "" : "s"}: show again
                    </button>
                  )}
                </article>
              );
            })}
          </div>
        </div>
      ))}

      {confirm && (
        <ConfirmDialog
          title={`Hide ${confirm.name}?`}
          message="They won't be shown as this week's star on anyone's dashboard. The next pick is shown instead, and you can bring hidden picks back."
          confirmLabel="Hide this pick"
          busy={busy !== null}
          onConfirm={async () => {
            await act(confirm.schoolId, confirm.kind, "hide");
            setConfirm(null);
          }}
          onCancel={() => setConfirm(null)}
        />
      )}
    </section>
  );
}
