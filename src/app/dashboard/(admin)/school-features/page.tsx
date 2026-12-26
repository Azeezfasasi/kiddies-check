"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { BellRing, CheckCircle2, History, Loader2, PauseCircle, School, ToggleRight, X } from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "@/context/AuthContext";
import { EmptyState, PageHeader, SearchInput, StatTile, btn, inputClass } from "@/components/dashboard-ui";
import { type FeatureLevel, type FeatureLevels, featureLabel, SCHOOL_FEATURES, type SchoolFeatureKey } from "@/utils/schoolFeatures";

type Detail = { level: FeatureLevel; reason?: string; until?: string | null };
type Row = { _id: string; name: string; location: string; logo: string; levels: FeatureLevels; details: Partial<Record<SchoolFeatureKey, Detail>> };
type Change = { school: string; schoolName?: string; feature: SchoolFeatureKey; from: FeatureLevel; to: FeatureLevel; reason: string; until: string | null; by: string; at: string };

const LEVEL_LABEL: Record<FeatureLevel, string> = { on: "On", "read-only": "View only", off: "Off" };
const CELL: Record<FeatureLevel, string> = {
  on: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  "read-only": "bg-amber-50 text-amber-900 ring-amber-300",
  off: "bg-rose-50 text-rose-800 ring-rose-300",
};
const withoutKey = <T,>(obj: Record<string, T>, key: string) => Object.fromEntries(Object.entries(obj).filter(([k]) => k !== key));
const fmtDate = (d: string | null | undefined) => (d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "");

export default function SchoolFeaturesPage() {
  const { user } = useAuth();
  const [schools, setSchools] = useState<Row[]>([]);
  const [history, setHistory] = useState<Change[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [pausedOnly, setPausedOnly] = useState(false);
  const [staged, setStaged] = useState<Record<string, Partial<Record<SchoolFeatureKey, FeatureLevel>>>>({});
  const [reviewing, setReviewing] = useState<Row | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/school-features");
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.message || "Couldn't load school features");
      setSchools(d.schools);
      setHistory(d.history);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't load school features");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    if (user?.role === "admin") load();
  }, [user?.role, load]);

  const pausedCount = (r: Row) => SCHOOL_FEATURES.filter((f) => r.levels[f.key] !== "on").length;
  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return schools.filter((s) => (!q || `${s.name} ${s.location}`.toLowerCase().includes(q)) && (!pausedOnly || pausedCount(s) > 0 || staged[s._id]));
  }, [schools, query, pausedOnly, staged]);
  const totals = useMemo(() => {
    const withPaused = schools.filter((s) => pausedCount(s) > 0);
    return { schools: schools.length, allOn: schools.length - withPaused.length, withPaused: withPaused.length, paused: schools.reduce((n, s) => n + pausedCount(s), 0) };
  }, [schools]);

  const levelShown = (r: Row, k: SchoolFeatureKey) => staged[r._id]?.[k] ?? r.levels[k];
  const stage = (r: Row, k: SchoolFeatureKey, v: FeatureLevel) =>
    setStaged((prev) => {
      const next = { ...(prev[r._id] || {}) };
      if (r.levels[k] === v) delete next[k];
      else next[k] = v;
      const out = { ...prev };
      if (Object.keys(next).length) out[r._id] = next;
      else delete out[r._id];
      return out;
    });
  const stageAll = (r: Row, v: FeatureLevel) => SCHOOL_FEATURES.forEach((f) => stage(r, f.key, v));

  if (user && user.role !== "admin") {
    return <EmptyState icon={ToggleRight} title="Admins only" text="Only KiddiesCheck platform admins can change which features a school has." />;
  }

  const names = new Map(schools.map((s) => [s._id, s.name]));
  return (
    <div className="mx-auto max-w-[96rem]">
      <PageHeader
        eyebrow="Platform"
        title="School features"
        subtitle="Turn features on, to view-only, or off for each school. Nothing is ever deleted: turning a feature back on brings everything back."
      />

      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatTile icon={School} label="Schools" value={totals.schools} loading={loading} index={0} />
        <StatTile icon={CheckCircle2} label="Everything on" value={totals.allOn} tone="leaf" loading={loading} index={1} />
        <StatTile icon={PauseCircle} label="With paused features" value={totals.withPaused} tone="sun" loading={loading} index={2} />
        <StatTile icon={ToggleRight} label="Paused features in total" value={totals.paused} tone="coral" loading={loading} index={3} />
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200/70 bg-white shadow-sm">
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="sm:w-72">
              <SearchInput value={query} onChange={setQuery} placeholder="Search schools" label="Search schools" />
            </div>
            <label className="inline-flex items-center gap-2 text-sm text-slate-600">
              <input type="checkbox" checked={pausedOnly} onChange={(e) => setPausedOnly(e.target.checked)} className="h-4 w-4 rounded border-slate-300 accent-kc-navy" />
              Only schools with paused features
            </label>
          </div>
          <ul className="flex flex-wrap gap-2 text-xs" aria-label="Key">
            {(["on", "read-only", "off"] as FeatureLevel[]).map((l) => (
              <li key={l} className={`rounded-full px-2.5 py-1 font-semibold ring-1 ${CELL[l]}`}>
                {LEVEL_LABEL[l]}
              </li>
            ))}
          </ul>
        </div>

        {loading && !schools.length ? (
          <div className="flex items-center justify-center gap-2 p-12 text-sm text-slate-500">
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> Loading schools…
          </div>
        ) : list.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500">{schools.length ? "No schools match." : "No schools yet."}</p>
        ) : (
          <div className="overflow-x-auto [--kc-school-col:9.5rem] sm:[--kc-school-col:13rem]">
            {/* Fixed layout takes widths from the colgroup, so the school column keeps its room. */}
            <table className="min-w-full table-fixed text-sm" style={{ width: `calc(var(--kc-school-col) + ${SCHOOL_FEATURES.length} * 4.25rem)` }}>
              <caption className="sr-only">Features per school</caption>
              <colgroup>
                <col className="w-[var(--kc-school-col)]" />
                {SCHOOL_FEATURES.map((f) => (
                  <col key={f.key} className="w-[4.25rem]" />
                ))}
              </colgroup>
              <thead>
                <tr className="text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th scope="col" className="sticky left-0 z-10 bg-white px-3 py-3 align-bottom shadow-[1px_0_0_#e2e8f0]">
                    School
                  </th>
                  {SCHOOL_FEATURES.map((f) => (
                    <th key={f.key} scope="col" className="px-0.5 py-3 text-center align-bottom leading-tight" title={`${f.label}: ${f.description}`}>
                      {f.short}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {list.map((r) => {
                  const pending = Object.keys(staged[r._id] || {}).length;
                  return (
                    <tr key={r._id} className={pending ? "bg-kc-sky/30" : "hover:bg-slate-50/60"}>
                      <th scope="row" className={`sticky left-0 z-10 px-3 py-2.5 text-left align-top font-normal shadow-[1px_0_0_#e2e8f0] ${pending ? "bg-[#eef5ff]" : "bg-white"}`}>
                        <span className="line-clamp-2 break-words font-semibold leading-snug text-kc-ink" title={r.name}>
                          {r.name}
                        </span>
                        <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-slate-500">
                          <span className="truncate">{pausedCount(r) ? `${pausedCount(r)} paused` : "All on"}</span>
                          <span aria-hidden="true">·</span>
                          <select
                            value=""
                            onChange={(e) => e.target.value && stageAll(r, e.target.value as FeatureLevel)}
                            aria-label={`Set every feature at ${r.name}`}
                            className="cursor-pointer rounded border-0 bg-transparent p-0 text-xs font-medium text-kc-navy underline-offset-2 hover:underline focus:outline-none focus:ring-2 focus:ring-kc-navy/30"
                          >
                            <option value="">Set all…</option>
                            <option value="on">All on</option>
                            <option value="read-only">All view only</option>
                            <option value="off">All off</option>
                          </select>
                        </span>
                        {pending > 0 && (
                          <span className="mt-2 flex items-center gap-1.5">
                            <button type="button" className={`${btn.primary} !px-3 !py-1 !text-xs`} onClick={() => setReviewing(r)}>
                              Review {pending} change{pending === 1 ? "" : "s"}
                            </button>
                            <button type="button" className="rounded-full px-2 py-1 text-xs font-medium text-slate-500 hover:bg-white hover:text-kc-ink" onClick={() => setStaged((prev) => withoutKey(prev, r._id))}>
                              Undo
                            </button>
                          </span>
                        )}
                      </th>
                      {SCHOOL_FEATURES.map((f) => {
                        const v = levelShown(r, f.key);
                        const changed = staged[r._id]?.[f.key] !== undefined;
                        const d = r.details[f.key];
                        return (
                          <td key={f.key} className="px-0.5 py-2 text-center align-top">
                            <select
                              value={v}
                              onChange={(e) => stage(r, f.key, e.target.value as FeatureLevel)}
                              aria-label={`${f.label} at ${r.name}`}
                              title={d?.until ? `${LEVEL_LABEL[d.level]} until ${fmtDate(d.until)}${d.reason ? ` · ${d.reason}` : ""}` : d?.reason || f.label}
                              className={`w-[3.85rem] cursor-pointer appearance-none rounded-full px-1 py-1 text-center text-[11px] font-semibold ring-1 transition focus:outline-none focus:ring-2 focus:ring-kc-navy ${CELL[v]} ${changed ? "outline outline-2 outline-offset-1 outline-kc-navy" : ""}`}
                            >
                              {(["on", "read-only", "off"] as FeatureLevel[]).map((l) => (
                                <option key={l} value={l}>
                                  {LEVEL_LABEL[l]}
                                </option>
                              ))}
                            </select>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <p className="mt-3 text-xs text-slate-500">
        View only: staff can see existing records but can&apos;t add or change anything. Off: the feature is locked. Parents can always see past report cards and bills. KiddiesCheck staff are never locked out.
      </p>

      <section className="mt-8" aria-labelledby="history-title">
        <h2 id="history-title" className="mb-3 flex items-center gap-2 font-display text-lg font-semibold text-kc-ink">
          <History className="h-5 w-5 text-kc-navy" aria-hidden="true" /> Recent changes
        </h2>
        {history.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-slate-200 bg-white p-6 text-center text-sm text-slate-500">No changes yet.</p>
        ) : (
          <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200/70 bg-white shadow-sm">
            {history.map((h, i) => (
              <li key={i} className="flex flex-col gap-1 px-4 py-3 text-sm sm:flex-row sm:items-center sm:gap-4">
                <span className="w-40 shrink-0 text-xs text-slate-500">{new Date(h.at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
                <span className="min-w-0 flex-1">
                  <strong className="font-semibold text-kc-ink">{h.schoolName || names.get(h.school)}</strong> · {featureLabel(h.feature)}:{" "}
                  <span className="text-slate-500">{LEVEL_LABEL[h.from]}</span> → <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${CELL[h.to]}`}>{LEVEL_LABEL[h.to]}</span>
                  {h.until ? <span className="text-slate-500"> until {fmtDate(h.until)}</span> : null}
                  {h.reason ? <span className="block truncate text-xs text-slate-500">“{h.reason}”</span> : null}
                </span>
                <span className="text-xs text-slate-400">by {h.by}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {reviewing && (
        <ReviewModal
          school={reviewing}
          changes={staged[reviewing._id] || {}}
          onClose={() => setReviewing(null)}
          onSaved={() => {
            setStaged((prev) => withoutKey(prev, reviewing._id));
            setReviewing(null);
            load();
          }}
        />
      )}
    </div>
  );
}

function ReviewModal({ school, changes, onClose, onSaved }: { school: Row; changes: Partial<Record<SchoolFeatureKey, FeatureLevel>>; onClose: () => void; onSaved: () => void }) {
  const [reason, setReason] = useState("");
  const [until, setUntil] = useState("");
  const [notify, setNotify] = useState(true);
  const [saving, setSaving] = useState(false);
  const entries = Object.entries(changes) as [SchoolFeatureKey, FeatureLevel][];
  const pausing = entries.some(([, v]) => v !== "on");
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch("/api/admin/school-features", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ schoolId: school._id, changes, reason, until: pausing && until ? `${until}T23:59:59` : null, notify }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.message || "Couldn't save");
      toast.success(
        d.notified == null
          ? `Saved changes for ${school.name}`
          : `Saved. ${d.notified} school leader${d.notified === 1 ? " was" : "s were"} told by message and email.`
      );
      onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="sf-review-title">
      <div className="absolute inset-0 bg-kc-ink/50 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <div className="kc-anim-drop relative flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl">
        <div className="flex items-start gap-3 border-b border-slate-100 bg-gradient-to-br from-kc-sky/70 via-white to-kc-cream/60 px-5 py-4">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-kc-navy text-white">
            <ToggleRight className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="sf-review-title" className="font-display text-lg font-semibold text-kc-ink">
              Change features for {school.name}
            </h2>
            <p className="text-sm text-slate-500">
              {entries.length} change{entries.length === 1 ? "" : "s"} · takes effect straight away
            </p>
          </div>
          <button type="button" onClick={onClose} className={btn.icon} aria-label="Close">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {entries.map(([k, v]) => (
              <li key={k} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                <span className="font-medium text-kc-ink">{featureLabel(k)}</span>
                <span className="flex items-center gap-2 text-xs">
                  <span className={`rounded-full px-2 py-0.5 font-semibold ring-1 ${CELL[school.levels[k]]}`}>{LEVEL_LABEL[school.levels[k]]}</span>→
                  <span className={`rounded-full px-2 py-0.5 font-semibold ring-1 ${CELL[v]}`}>{LEVEL_LABEL[v]}</span>
                </span>
              </li>
            ))}
          </ul>
          <label className="block text-sm font-medium text-kc-ink">
            Reason <span className="font-normal text-slate-400">(shown to the school&apos;s leaders)</span>
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} rows={2} className={`${inputClass} mt-1`} placeholder="e.g. Second term invoice is unpaid" />
          </label>
          {pausing && (
            <label className="block text-sm font-medium text-kc-ink">
              Turn back on automatically after <span className="font-normal text-slate-400">(optional)</span>
              <input type="date" min={tomorrow} value={until} onChange={(e) => setUntil(e.target.value)} className={`${inputClass} mt-1`} />
              <span className="mt-1 block text-xs font-normal text-slate-500">Leave empty to keep it paused until you turn it back on.</span>
            </label>
          )}
          <label className="flex items-start gap-3 rounded-xl border border-slate-200 p-3 text-sm">
            <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} className="mt-0.5 h-4 w-4 accent-kc-navy" />
            <span>
              <span className="flex items-center gap-1.5 font-medium text-kc-ink">
                <BellRing className="h-4 w-4 text-kc-navy" aria-hidden="true" /> Tell the school&apos;s leaders
              </span>
              <span className="text-slate-500">They get a message in their KiddiesCheck inbox and an email, listing what changed{reason ? " and why" : ""}.</span>
            </span>
          </label>
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3">
          <button type="button" className={btn.secondary} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={btn.primary} onClick={save} disabled={saving}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Save changes
          </button>
        </div>
      </div>
    </div>
  );
}
