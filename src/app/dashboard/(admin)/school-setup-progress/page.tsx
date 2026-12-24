"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowRight, CheckCircle2, ListChecks, Loader2, RefreshCw } from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "@/context/AuthContext";
import { EmptyState, LoadingBlock, PageHeader, Pager, Panel, SearchInput, btn, inputClass } from "@/components/dashboard-ui";
import { ProgressBar } from "@/components/school-setup/SchoolSetup";
import { switchHeaderSchool } from "@/app/components/SchoolSwitcher";
import { SETUP_GROUPS } from "@/utils/setupChecklist";
import { hasAllSchoolAccess } from "@/utils/roles";

type Progress = { done: number; applicable: number };
type SchoolRow = {
  id: string;
  name: string;
  approvalStatus: string;
  isActive: boolean;
  essential: Progress;
  overall: Progress;
  unchecked: number;
  setupComplete: boolean;
  biggestGap: { key: string; title: string; todo: string } | null;
  unfinished: string[];
  lastActivity: string | null;
};
type Data = { checkedAt: string; lastActivityKnown: boolean; items: { key: string; title: string; group: string }[]; schools: SchoolRow[] };

const PAGE_SIZE = 20;
const ratio = (p: Progress) => (p.applicable ? p.done / p.applicable : 0);
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

const SORTS = {
  least: { label: "Least complete first", fn: (a: SchoolRow, b: SchoolRow) => ratio(a.essential) - ratio(b.essential) || ratio(a.overall) - ratio(b.overall) || a.name.localeCompare(b.name) },
  most: { label: "Most complete first", fn: (a: SchoolRow, b: SchoolRow) => ratio(b.essential) - ratio(a.essential) || ratio(b.overall) - ratio(a.overall) || a.name.localeCompare(b.name) },
  quiet: { label: "Least recent activity first", fn: (a: SchoolRow, b: SchoolRow) => (a.lastActivity || "").localeCompare(b.lastActivity || "") || a.name.localeCompare(b.name) },
  name: { label: "School name", fn: (a: SchoolRow, b: SchoolRow) => a.name.localeCompare(b.name) },
} as const;
type SortKey = keyof typeof SORTS;

const STATUS_NOTE: Record<string, string> = { pending: "Awaiting approval", rejected: "Registration rejected" };

/** Platform view: every school's setup progress, least complete first. */
export default function SchoolSetupProgressPage() {
  const { user, loading: authLoading } = useAuth();
  const allowed = !!user && hasAllSchoolAccess(user.role);
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [missing, setMissing] = useState("");
  const [sort, setSort] = useState<SortKey>("least");
  const [page, setPage] = useState(1);
  const [opening, setOpening] = useState("");

  const load = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/school-setup/schools${refresh ? "?refresh=1" : ""}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.message || "The schools couldn't be loaded.");
      setData(json);
    } catch (e) {
      setError((e as Error).message || "The schools couldn't be loaded.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (allowed) load();
  }, [allowed, load]);
  useEffect(() => setPage(1), [query, missing, sort]);

  const shown = useMemo(() => {
    if (!data) return [];
    const q = query.trim().toLowerCase();
    return data.schools
      .filter((s) => (!q || s.name.toLowerCase().includes(q)) && (!missing || s.unfinished.includes(missing)))
      .sort(SORTS[sort].fn);
  }, [data, query, missing, sort]);

  const complete = data ? data.schools.filter((s) => s.setupComplete).length : 0;
  const missingTitle = data?.items.find((i) => i.key === missing)?.title;

  const open = async (s: SchoolRow) => {
    if (opening) return;
    setOpening(s.id);
    try {
      await switchHeaderSchool(s.id);
      // A full load, so the header and every page pick up the new school
      window.location.href = "/dashboard/school-setup";
    } catch (e) {
      toast.error((e as Error).message);
      setOpening("");
    }
  };

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        eyebrow="Platform"
        title="School setup"
        subtitle="How far each school has got with setting up, and what's holding them back."
        actions={
          allowed ? (
            <div className="flex flex-wrap items-center gap-3">
              {data && <span className="text-sm text-slate-500">Last checked {timeOf(data.checkedAt)}</span>}
              <button type="button" onClick={() => load(true)} disabled={refreshing || loading} className={btn.secondary}>
                <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} aria-hidden="true" /> {refreshing ? "Checking…" : "Refresh"}
              </button>
            </div>
          ) : undefined
        }
      />

      {authLoading ? (
        <LoadingBlock label="Loading…" />
      ) : !allowed ? (
        <EmptyState icon={ListChecks} title="Not available" text="This page is for platform admins." />
      ) : loading && !data ? (
        <LoadingBlock label="Checking every school's setup…" />
      ) : error && !data ? (
        <EmptyState
          icon={ListChecks}
          title="The schools couldn't be loaded"
          text={error}
          action={
            <button type="button" onClick={() => load()} className={btn.primary}>
              Try again
            </button>
          }
        />
      ) : data ? (
        <div className="space-y-4">
          <Panel>
            <p className="text-sm text-slate-700">
              <span className="font-semibold text-kc-ink">
                {complete} of {data.schools.length}
              </span>{" "}
              {data.schools.length === 1 ? "school has" : "schools have"} finished the essential steps.
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto_auto]">
              <SearchInput value={query} onChange={setQuery} placeholder="Search schools" label="Search schools" />
              <div>
                <label htmlFor="setup-missing" className="sr-only">
                  Show schools
                </label>
                <select id="setup-missing" value={missing} onChange={(e) => setMissing(e.target.value)} className={`${inputClass} sm:w-64`}>
                  <option value="">All schools</option>
                  {SETUP_GROUPS.map((g) => (
                    <optgroup key={g.key} label={`Unfinished: ${g.title}`}>
                      {data.items
                        .filter((i) => i.group === g.key)
                        .map((i) => (
                          <option key={i.key} value={i.key}>
                            {i.title}
                          </option>
                        ))}
                    </optgroup>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="setup-sort" className="sr-only">
                  Sort
                </label>
                <select id="setup-sort" value={sort} onChange={(e) => setSort(e.target.value as SortKey)} className={`${inputClass} sm:w-56`}>
                  {Object.entries(SORTS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <p className="mt-3 text-sm text-slate-500" aria-live="polite">
              {missingTitle ? `${shown.length} ${shown.length === 1 ? "school hasn't" : "schools haven't"} finished: ${missingTitle}` : `${shown.length} ${shown.length === 1 ? "school" : "schools"}`}
            </p>
          </Panel>

          {shown.length === 0 ? (
            <EmptyState icon={CheckCircle2} title="No schools to show" text={missingTitle ? `Every school has finished "${missingTitle}".` : "No school matches your search."} />
          ) : (
            <>
              <ul className="space-y-3" aria-label="Schools">
                {shown.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((s) => (
                  <li key={s.id} className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-5">
                    <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                      <div className="min-w-0 flex-1 space-y-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h2 className="font-semibold text-kc-ink">{s.name}</h2>
                            {s.setupComplete && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200">
                                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Setup complete
                              </span>
                            )}
                            {STATUS_NOTE[s.approvalStatus] && <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">{STATUS_NOTE[s.approvalStatus]}</span>}
                            {!s.isActive && <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">Deactivated</span>}
                          </div>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {s.lastActivity ? `Last activity ${fmtDate(s.lastActivity)}` : data.lastActivityKnown ? "No activity yet" : "Last activity couldn't be checked"}
                          </p>
                        </div>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <ProgressBar label="Essential steps" done={s.essential.done} total={s.essential.applicable} tone={s.setupComplete ? "leaf" : "navy"} />
                          <ProgressBar label="All steps" done={s.overall.done} total={s.overall.applicable} />
                        </div>
                        {s.biggestGap && (
                          <p className="text-sm text-slate-700">
                            <span className="font-semibold text-kc-ink">Biggest gap:</span> {s.biggestGap.title}. <span className="text-slate-500">{s.biggestGap.todo}</span>
                          </p>
                        )}
                        {s.unchecked > 0 && (
                          <p className="flex items-center gap-1.5 text-xs text-rose-700">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            {s.unchecked === 1 ? "1 item couldn't be checked." : `${s.unchecked} items couldn't be checked.`}
                          </p>
                        )}
                      </div>
                      <button type="button" onClick={() => open(s)} disabled={!!opening} className={`${btn.secondary} w-full shrink-0 lg:w-auto`} aria-label={`Open the checklist for ${s.name}`}>
                        {opening === s.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
                        Open checklist <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
              <Pager page={page} pageSize={PAGE_SIZE} total={shown.length} noun="schools" onPage={setPage} />
            </>
          )}
          <p className="text-xs text-slate-500">Opening a school switches the school in the header to it, then shows its full checklist.</p>
        </div>
      ) : null}
    </div>
  );
}
