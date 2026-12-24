"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { AlertTriangle, ArrowRight, CheckCircle2, ChevronDown, CircleDashed, Circle, Eye, ListChecks, Loader2, MinusCircle, PartyPopper, RefreshCw, Send } from "lucide-react";
import toast from "react-hot-toast";
import { btn, Pager, Panel, SectionHeader } from "@/components/dashboard-ui";
import { AssignTeacher, ResendButton, ResendResult, sentRecently, useResend, useStaff, type ResendOutcome } from "./QuickFixes";
import { SETUP_GROUPS, STATUS_LABEL, type SetupItemResult, type SetupStatus, type SetupSummary } from "@/utils/setupChecklist";

/**
 * The school setup checklist on screen: the full list (page and platform view) and the dashboard
 * card. Statuses come from /api/school-setup, worked out on the server from live data.
 */

export type SetupData = {
  school: { id: string; name: string };
  checkedAt: string;
  canEdit: boolean;
  items: SetupItemResult[];
  summary: SetupSummary;
  cardHiddenUntil: string | null;
};

/** The school selected in the header, read the same way as every other dashboard page. */
export const headerSchoolId = () => (typeof window === "undefined" ? "" : localStorage.getItem("activeSchoolId") || localStorage.getItem("schoolId") || "");

export function useSchoolSetup(schoolId: string) {
  const [data, setData] = useState<SetupData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(
    async (refresh = false) => {
      if (!schoolId) return;
      if (refresh) setRefreshing(true);
      else setLoading(true);
      setError("");
      try {
        const res = await fetch(`/api/school-setup?schoolId=${schoolId}${refresh ? "&refresh=1" : ""}`);
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.success) throw new Error(json.message || "The setup checklist couldn't be loaded.");
        setData(json);
      } catch (e) {
        setError((e as Error).message || "The setup checklist couldn't be loaded.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [schoolId]
  );

  useEffect(() => {
    load();
  }, [load]);

  return { data, loading, refreshing, error, reload: load, setData };
}

// ---------------------------------------------------------------------------------------------
// Small pieces

const STATUS_STYLE: Record<SetupStatus, { icon: typeof Circle; className: string }> = {
  done: { icon: CheckCircle2, className: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  "in-progress": { icon: CircleDashed, className: "bg-amber-50 text-amber-800 ring-amber-200" },
  "not-started": { icon: Circle, className: "bg-slate-100 text-slate-700 ring-slate-200" },
  "not-applicable": { icon: MinusCircle, className: "bg-white text-slate-500 ring-slate-200" },
  unknown: { icon: AlertTriangle, className: "bg-rose-50 text-rose-700 ring-rose-200" },
};

/** Status as text and icon, never colour alone. */
export function StatusBadge({ status }: { status: SetupStatus }) {
  const s = STATUS_STYLE[status];
  const Icon = s.icon;
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${s.className}`}>
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {STATUS_LABEL[status]}
    </span>
  );
}

export function ProgressBar({ label, done, total, tone = "navy" }: { label: string; done: number; total: number; tone?: "navy" | "leaf" }) {
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
        <span className="font-semibold text-kc-ink">{label}</span>
        <span className="whitespace-nowrap text-slate-600">
          {total > 0 ? `${done} of ${total} done` : "Nothing to count yet"}
        </span>
      </div>
      <div className="h-2.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={total || 1} aria-valuenow={done} aria-valuetext={total > 0 ? `${done} of ${total} done` : "Nothing to count yet"}>
        <div className={`h-full rounded-full transition-[width] duration-500 ${tone === "leaf" ? "bg-emerald-500" : "bg-kc-navy"}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

// ---------------------------------------------------------------------------------------------
// One item, with the list of what's missing

type Row = { id: string; name: string; detail: string; email?: string; sentAt?: string | null };

/** What's missing for one item, a page at a time, with the quick fixes where there are any. */
function MissingList({ schoolId, item, onChanged }: { schoolId: string; item: SetupItemResult; onChanged: () => void }) {
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const [state, setState] = useState<{ loading: boolean; error: string; rows: Row[]; total: number; pageSize: number }>({ loading: true, error: "", rows: [], total: 0, pageSize: 20 });
  const [assigned, setAssigned] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [outcome, setOutcome] = useState<ResendOutcome | null>(null);
  const top = useRef<HTMLDivElement>(null);

  const assigning = item.canFix && item.key === "class-teachers";
  const inviteRole = item.key === "teacher-invites" ? "teacher" : item.key === "parent-invites" ? "parent" : null;
  const resending = item.canFix && !!inviteRole;
  const staff = useStaff(schoolId, assigning);
  const resend = useResend(schoolId, inviteRole || "teacher", (o) => {
    setOutcome(o);
    setSelected(new Set());
    if (o.sent > 0) {
      setVersion((v) => v + 1);
      onChanged();
    }
  });

  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: true, error: "" }));
    fetch(`/api/school-setup/${item.key}?schoolId=${schoolId}&page=${page}`)
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.success) throw new Error(json.message || "The list couldn't be loaded.");
        if (live) setState({ loading: false, error: "", rows: json.rows, total: json.total, pageSize: json.pageSize });
      })
      .catch((e) => live && setState((s) => ({ ...s, loading: false, error: e.message })));
    return () => {
      live = false;
    };
  }, [schoolId, item.key, page, version]);

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div ref={top} className="mt-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3 sm:p-4">
      {outcome && <ResendResult outcome={outcome} onClose={() => setOutcome(null)} />}
      {resend.dialog}
      {state.loading && !state.rows.length ? (
        <p className="flex items-center gap-2 text-sm text-slate-500" aria-busy="true">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading the list…
        </p>
      ) : state.error ? (
        <p className="text-sm text-rose-700" role="alert">
          {state.error}
        </p>
      ) : state.total === 0 ? (
        <p className="text-sm text-slate-600">Nothing is missing any more. Press Refresh to update the checklist.</p>
      ) : (
        <>
          {resending && (
            <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
              <button type="button" onClick={() => resend.ask([...selected])} disabled={!selected.size || resend.working} className={`${btn.secondary} px-4 py-2`}>
                <Send className="h-4 w-4" aria-hidden="true" /> Resend selected ({selected.size})
              </button>
              <button type="button" onClick={() => resend.ask("all")} disabled={resend.working} className={`${btn.secondary} px-4 py-2`}>
                <Send className="h-4 w-4" aria-hidden="true" /> Resend to all pending ({state.total})
              </button>
              {resend.working && (
                <span className="flex items-center gap-1.5 text-sm text-slate-500" role="status">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Working…
                </span>
              )}
            </div>
          )}
          {assigning && staff.error && (
            <p className="mb-2 text-sm text-rose-700" role="alert">
              {staff.error}
            </p>
          )}
          {assigning && !staff.loading && !staff.error && !staff.staff.length && (
            <p className="mb-2 text-sm text-slate-600">There are no active teachers yet. Invite teachers first, then come back to assign them.</p>
          )}
          <ul className={`divide-y divide-slate-200 ${state.loading ? "opacity-60" : ""}`} aria-label={`What is missing: ${item.title}`}>
            {state.rows.map((r) => {
              const recent = resending && sentRecently(r.sentAt);
              return (
                <li key={r.id} className="flex flex-col gap-2 py-2.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-start gap-2.5">
                    {resending && (
                      <input
                        type="checkbox"
                        id={`pick-${r.id}`}
                        checked={selected.has(r.id)}
                        onChange={() => toggle(r.id)}
                        disabled={recent}
                        className="mt-1 h-4 w-4 shrink-0 rounded border-slate-300 text-kc-navy focus:ring-kc-navy/30"
                      />
                    )}
                    <div className="min-w-0">
                      {resending ? (
                        <label htmlFor={`pick-${r.id}`} className="block text-sm font-medium text-kc-ink">
                          {r.name}
                        </label>
                      ) : (
                        <p className="text-sm font-medium text-kc-ink">{r.name}</p>
                      )}
                      {r.email && <p className="break-all text-xs text-slate-500">{r.email}</p>}
                      {assigned[r.id] ? (
                        <p className="flex items-center gap-1 text-xs font-medium text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Class teacher: {assigned[r.id]}
                        </p>
                      ) : (
                        r.detail && <p className="text-xs text-slate-500">{r.detail}{recent ? " · Sent in the last 3 days" : ""}</p>
                      )}
                    </div>
                  </div>
                  {assigning && !assigned[r.id] && staff.staff.length > 0 && (
                    <AssignTeacher
                      schoolId={schoolId}
                      classId={r.id}
                      className={r.name}
                      staff={staff.staff}
                      onAssigned={(name) => {
                        setAssigned((a) => ({ ...a, [r.id]: name }));
                        onChanged();
                      }}
                    />
                  )}
                  {resending && <ResendButton onClick={() => resend.ask([r.id])} disabled={recent || resend.working} label={recent ? "Sent recently" : "Resend"} />}
                </li>
              );
            })}
          </ul>
          {state.total > state.pageSize && (
            <Pager
              page={page}
              pageSize={state.pageSize}
              total={state.total}
              noun="records"
              onPage={(p) => {
                setPage(p);
                top.current?.scrollIntoView({ block: "nearest" });
              }}
            />
          )}
        </>
      )}
    </div>
  );
}

function SetupItem({ item, schoolId, onChanged }: { item: SetupItemResult; schoolId: string; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const listId = useId();
  const canExpand = item.hasList && (item.status === "in-progress" || item.status === "not-started") && item.total > item.done;
  const quiet = item.status === "not-applicable";

  const markReviewed = async () => {
    if (reviewing) return;
    setReviewing(true);
    try {
      const res = await fetch("/api/school-setup/review", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ schoolId, key: item.key }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.message || "Couldn't mark it as reviewed");
      toast.success(`${item.title}: marked as reviewed`);
      onChanged();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setReviewing(false);
    }
  };

  return (
    <li className={`rounded-2xl border bg-white p-4 shadow-sm sm:p-5 ${quiet ? "border-slate-200/60" : "border-slate-200/80"}`}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={item.status} />
            {item.featureLevel === "read-only" && (
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
                <Eye className="h-3.5 w-3.5" aria-hidden="true" /> View only
              </span>
            )}
          </div>
          <h3 className={`mt-2 font-semibold ${quiet ? "text-slate-500" : "text-kc-ink"}`}>{item.title}</h3>
          <p className={`mt-0.5 text-sm ${item.status === "done" ? "text-emerald-700" : quiet ? "text-slate-500" : "text-slate-700"}`}>{item.progress}</p>
          <p className="mt-1 text-sm text-slate-500">{item.why}</p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2 sm:justify-end">
          {item.canFix && (
            <Link href={item.fix.href} className={`${btn.primary} px-4 py-2`}>
              {item.fix.label} <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          )}
          {item.canReview && (
            <button type="button" onClick={markReviewed} disabled={reviewing} className={`${btn.secondary} px-4 py-2`}>
              {reviewing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="h-4 w-4" aria-hidden="true" />} Mark as reviewed
            </button>
          )}
        </div>
      </div>
      {canExpand && (
        <>
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-controls={listId}
            className="mt-3 inline-flex items-center gap-1.5 rounded-lg px-1 py-1 text-sm font-semibold text-kc-navy hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-kc-navy/30"
          >
            <ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
            {open ? "Hide the list" : `Show what's missing (${item.total - item.done})`}
          </button>
          <div id={listId}>{open && <MissingList schoolId={schoolId} item={item} onChanged={onChanged} />}</div>
        </>
      )}
    </li>
  );
}

// ---------------------------------------------------------------------------------------------
// The full checklist

export function SetupSummaryPanel({ data }: { data: SetupData }) {
  const { summary } = data;
  return (
    <Panel className="space-y-4">
      {summary.setupComplete && (
        <p className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800">
          <PartyPopper className="h-4 w-4 shrink-0" aria-hidden="true" /> Setup complete: every essential step is done.
        </p>
      )}
      <ProgressBar label="Essential steps" done={summary.essential.done} total={summary.essential.applicable} tone={summary.setupComplete ? "leaf" : "navy"} />
      <ProgressBar label="All steps" done={summary.overall.done} total={summary.overall.applicable} />
      {summary.unchecked > 0 && (
        <p className="flex items-start gap-2 text-sm text-rose-700" role="status">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          {summary.unchecked === 1 ? "1 item couldn't be checked, so it isn't counted above." : `${summary.unchecked} items couldn't be checked, so they aren't counted above.`} Try Refresh in a moment.
        </p>
      )}
    </Panel>
  );
}

export function SetupChecklist({ data, onChanged }: { data: SetupData; onChanged: () => void }) {
  return (
    <div className="space-y-8">
      {SETUP_GROUPS.map((g) => {
        const items = data.items.filter((i) => i.group === g.key);
        const counted = items.filter((i) => i.status !== "not-applicable" && i.status !== "unknown");
        return (
          <section key={g.key} aria-labelledby={`setup-group-${g.key}`}>
            <SectionHeader
              title={<span id={`setup-group-${g.key}`}>{g.title}</span>}
              subtitle={counted.length ? `${counted.filter((i) => i.status === "done").length} of ${counted.length} done` : "Nothing to check here right now"}
            />
            <ul className="space-y-3">
              {items.map((item) => (
                <SetupItem key={item.key} item={item} schoolId={data.school.id} onChanged={onChanged} />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

export function RefreshButton({ data, refreshing, onRefresh }: { data: SetupData | null; refreshing: boolean; onRefresh: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      {data && <span className="text-sm text-slate-500">Last checked {timeOf(data.checkedAt)}</span>}
      <button type="button" onClick={onRefresh} disabled={refreshing} className={btn.secondary}>
        <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} aria-hidden="true" /> {refreshing ? "Checking…" : "Refresh"}
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// The dashboard card (school leaders and learning specialists)

export function SchoolSetupCard() {
  const [schoolId, setSchoolId] = useState("");
  useEffect(() => setSchoolId(headerSchoolId()), []);
  const { data, loading, error, reload, setData } = useSchoolSetup(schoolId);
  const [hiding, setHiding] = useState(false);

  if (!schoolId) return null;
  if (loading && !data) {
    return (
      <div className="mt-6 h-36 animate-pulse rounded-2xl border border-slate-200/70 bg-white" aria-busy="true" aria-label="Loading the setup checklist" />
    );
  }
  if (error && !data) {
    return (
      <Panel className="mt-6">
        <p className="flex flex-wrap items-center gap-3 text-sm text-slate-600">
          <AlertTriangle className="h-4 w-4 text-rose-600" aria-hidden="true" />
          {"The setup checklist couldn't be loaded."}
          <button type="button" onClick={() => reload()} className="font-semibold text-kc-navy hover:underline">
            Try again
          </button>
        </p>
      </Panel>
    );
  }
  if (!data) return null;
  const { summary } = data;

  // Essential steps done: a small success line instead of the card (it comes back if one reopens)
  if (summary.setupComplete) {
    return (
      <p className="mt-6 flex flex-wrap items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
        <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="font-semibold">School setup complete.</span>
        <Link href="/dashboard/school-setup" className="font-semibold underline-offset-2 hover:underline">
          View checklist
        </Link>
      </p>
    );
  }
  if (data.cardHiddenUntil) return null;

  const next = summary.next.map((k) => data.items.find((i) => i.key === k)).filter(Boolean) as SetupItemResult[];
  const hide = async () => {
    if (hiding) return;
    setHiding(true);
    try {
      const res = await fetch("/api/school-setup/card", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ schoolId, hide: true }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.message || "Couldn't hide the card");
      setData({ ...data, cardHiddenUntil: json.cardHiddenUntil });
      toast.success("Hidden for 7 days. The full checklist is still under School Setup.");
    } catch (e) {
      toast.error((e as Error).message);
      setHiding(false);
    }
  };

  return (
    <section aria-labelledby="setup-card-title" className="mt-6 rounded-2xl border border-slate-200/70 bg-white p-5 shadow-sm sm:p-6">
      <div>
        <div className="min-w-0">
          <h2 id="setup-card-title" className="flex items-center gap-2 font-display text-xl font-semibold text-kc-ink">
            <ListChecks className="h-5 w-5 text-kc-navy" aria-hidden="true" /> Finish setting up {data.school.name || "your school"}
          </h2>
          <p className="mt-0.5 text-sm text-slate-500">A few things still need doing before everything works for teachers and parents.</p>
        </div>
      </div>
      <div className="mt-4">
        <ProgressBar label="Essential steps" done={summary.essential.done} total={summary.essential.applicable} />
      </div>
      {next.length > 0 && (
        <ul className="mt-4 divide-y divide-slate-100" aria-label="Next steps">
          {next.map((i) => (
            <li key={i.key} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={i.status} />
                  {i.group === "essential" && <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">Essential</span>}
                </div>
                <p className="mt-1 text-sm font-semibold text-kc-ink">{i.todo || i.title}</p>
              </div>
              {i.canFix && (
                <Link href={i.fix.href} className="inline-flex items-center gap-1 text-sm font-semibold text-kc-navy hover:underline">
                  {i.fix.label} <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
      {summary.unchecked > 0 && <p className="mt-2 text-xs text-rose-700">{"Some items couldn't be checked just now."}</p>}
      <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <Link href="/dashboard/school-setup" className={`${btn.secondary} w-full sm:w-auto`}>
          View full checklist <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
        <button type="button" onClick={hide} disabled={hiding} className={`${btn.ghost} w-full sm:w-auto`}>
          Hide for 7 days
        </button>
      </div>
    </section>
  );
}
