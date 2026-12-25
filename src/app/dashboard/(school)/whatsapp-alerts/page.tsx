"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Eye, Loader2, MessageCircle, School } from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "@/context/AuthContext";
import { EmptyState, LoadingBlock, PageHeader, Panel, btn } from "@/components/dashboard-ui";
import { headerSchoolId } from "@/components/school-setup/SchoolSetup";
import DeliveryLog from "@/components/whatsapp/DeliveryLog";
import { hasAllSchoolAccess } from "@/utils/roles";
import { WHATSAPP_ALERTS, feeOffsetLabel, type SchoolAlertSettings, type WhatsAppAlertKey } from "@/utils/whatsapp";

const CAN_SEE = ["school-leader", "learning-specialist"];
const OFFSET_CHOICES = [-14, -7, -3, -1, 0, 1, 3, 7, 14];

type Usage = { month: string; used: number; limit: number; left: number; pct: number; reached: boolean; warn: boolean; estimatedCost: number; costPerMessage: number; byKind: Record<string, number> };
type Data = { schoolName: string; settings: SchoolAlertSettings; canEdit: boolean; featureLevel: string; updatedAt: string | null; usage: Usage | null; freeMode?: boolean };

const naira = (n: number) => `₦${(Number(n) || 0).toLocaleString("en-NG", { maximumFractionDigits: n < 100 ? 2 : 0 })}`;
const monthName = (key: string) => new Date(`${key}-15T12:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

/** This month's WhatsApp messages against the school's limit. */
function MonthUsage({ usage }: { usage: Usage }) {
  const bar = usage.reached ? "bg-red-500" : usage.warn ? "bg-amber-500" : "bg-emerald-500";
  const kinds = WHATSAPP_ALERTS.filter((a) => usage.byKind[a.key]);
  return (
    <div className="mt-3 space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm text-slate-700">
          <strong className="text-2xl font-semibold text-kc-ink">{usage.used}</strong> of {usage.limit} messages
        </p>
        <p className="text-sm text-slate-600">
          Estimated cost <strong className="text-kc-ink">{naira(usage.estimatedCost)}</strong>
        </p>
      </div>
      <div className="h-2.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={usage.pct} aria-valuemin={0} aria-valuemax={100} aria-label="Share of this month's limit used">
        <div className={`h-full rounded-full ${bar}`} style={{ width: `${usage.pct}%` }} />
      </div>
      {usage.reached ? (
        <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          This month&rsquo;s limit is reached. Until next month, alerts go to parents by email instead. A platform admin can raise the limit.
        </p>
      ) : usage.warn ? (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          {usage.pct}% of this month&rsquo;s limit is used. When it&rsquo;s reached, alerts go by email until next month.
        </p>
      ) : null}
      {kinds.length > 0 && (
        <ul className="flex flex-wrap gap-2 text-xs text-slate-600" aria-label="Messages by alert">
          {kinds.map((a) => (
            <li key={a.key} className="rounded-full bg-slate-100 px-2.5 py-1">
              {a.label}: {usage.byKind[a.key]}
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-slate-500">
        {monthName(usage.month)}. Estimates use {naira(usage.costPerMessage)} per message; Meta&rsquo;s bill is the final figure.
      </p>
    </div>
  );
}

function preview(key: WhatsAppAlertKey, school: string) {
  const text = WHATSAPP_ALERTS.find((a) => a.key === key)!.preview;
  const today = new Date().toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  return text
    .replace("{child}", "Ada")
    .replace("{school}", school || "your school")
    .replace("{date}", today)
    .replace("{term}", "Second Term 2026/2027")
    .replace("{balance}", "₦45,000")
    .replace("{due date}", "15 Jan")
    .replace("{exam}", "Mathematics CBT")
    .replace("{link}", "kiddiescheck.com/…");
}

/** A switch with text, so its state is never shown by colour alone. */
function Switch({ checked, onChange, disabled, label }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`inline-flex shrink-0 items-center gap-2 rounded-full border px-1 py-1 pr-3 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${checked ? "border-emerald-300 bg-emerald-50 text-emerald-800" : "border-slate-200 bg-slate-50 text-slate-600"}`}
    >
      <span className={`h-6 w-6 rounded-full shadow transition ${checked ? "translate-x-0 bg-emerald-500" : "bg-white"}`} aria-hidden="true" />
      {checked ? "On" : "Off"}
    </button>
  );
}

/** School leaders: which WhatsApp alerts go to parents, and when. Everything starts off. */
export default function WhatsAppAlertsPage() {
  const { user, loading: authLoading } = useAuth();
  const [schoolId, setSchoolId] = useState("");
  const [ready, setReady] = useState(false);
  const [data, setData] = useState<Data | null>(null);
  const [draft, setDraft] = useState<SchoolAlertSettings | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const allowed = !!user && (CAN_SEE.includes(user.role) || hasAllSchoolAccess(user.role));

  useEffect(() => {
    setSchoolId(headerSchoolId());
    setReady(true);
  }, []);

  const load = useCallback(async () => {
    if (!schoolId) return;
    setError("");
    try {
      const res = await fetch(`/api/whatsapp/settings?schoolId=${schoolId}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.message || "The WhatsApp settings couldn't be loaded.");
      setData(json);
      setDraft(json.settings);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [schoolId]);
  useEffect(() => {
    if (allowed) load();
  }, [allowed, load]);

  const dirty = useMemo(() => !!data && !!draft && JSON.stringify(data.settings) !== JSON.stringify(draft), [data, draft]);
  const edit = !!data?.canEdit && !saving;

  const save = async () => {
    if (!draft || saving) return;
    setSaving(true);
    try {
      const res = await fetch("/api/whatsapp/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ schoolId, ...draft }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.message || "The WhatsApp settings couldn't be saved.");
      setData((d) => (d ? { ...d, settings: json.settings } : d));
      setDraft(json.settings);
      toast.success("WhatsApp settings saved");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const setAlert = (key: WhatsAppAlertKey, on: boolean) => setDraft((d) => (d ? { ...d, alerts: { ...d.alerts, [key]: { on } } } : d));
  const toggleOffset = (n: number) =>
    setDraft((d) => {
      if (!d) return d;
      const has = d.feeOffsets.includes(n);
      if (has && d.feeOffsets.length === 1) return d; // at least one day
      if (!has && d.feeOffsets.length >= 5) return d;
      return { ...d, feeOffsets: has ? d.feeOffsets.filter((x) => x !== n) : [...d.feeOffsets, n].sort((a, b) => a - b) };
    });

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader eyebrow="School" title="WhatsApp alerts" subtitle="Short alerts to parents on WhatsApp, sent by Kiddies Check with your school's name. Email and the inbox carry on as before." />

      {authLoading || !ready ? (
        <LoadingBlock label="Loading…" />
      ) : !allowed ? (
        <EmptyState icon={MessageCircle} title="Not available" text="WhatsApp alert settings are for school leaders." />
      ) : !schoolId ? (
        <EmptyState icon={School} title="Choose a school first" text="Pick a school in the header to see its WhatsApp settings." />
      ) : error && !data ? (
        <EmptyState icon={MessageCircle} title="The settings couldn't be loaded" text={error} action={<button type="button" onClick={load} className={btn.primary}>Try again</button>} />
      ) : !data || !draft ? (
        <LoadingBlock label="Loading the WhatsApp settings…" />
      ) : (
        <div className="space-y-5 pb-24">
          {!data.canEdit && (
            <p className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
              <Eye className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              {data.featureLevel === "read-only" ? "WhatsApp alerts are view only for your school right now." : "Only school leaders can change these settings."}
            </p>
          )}

          {data.freeMode && (
            <p className="flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900" role="status">
              <MessageCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Kiddies Check is on WhatsApp&rsquo;s free plan for now. The alerts you turn on here reach parents by email and in their inbox, at no cost. Parents who agreed to WhatsApp can also message Kiddies Check on WhatsApp to check attendance, fees and results.
              </span>
            </p>
          )}

          <Panel>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-semibold text-kc-ink">WhatsApp alerts for {data.schoolName || "your school"}</h2>
                <p className="mt-0.5 text-sm text-slate-600">Only parents who agreed to WhatsApp alerts get them, and they can turn them off at any time. Alerts are held between 8pm and 7am. Parent invitations are still sent by email.</p>
              </div>
              <Switch checked={draft.enabled} onChange={(v) => setDraft({ ...draft, enabled: v })} disabled={!edit} label="WhatsApp alerts for this school" />
            </div>
          </Panel>

          <ul className="space-y-3" aria-label="Alerts">
            {WHATSAPP_ALERTS.map((a) => {
              const on = draft.alerts[a.key].on;
              return (
                <li key={a.key} className={`rounded-2xl border bg-white p-4 shadow-sm sm:p-5 ${draft.enabled ? "border-slate-200/80" : "border-slate-200/60 opacity-75"}`}>
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <h3 className="font-semibold text-kc-ink">{a.label}</h3>
                      <p className="mt-0.5 text-sm text-slate-600">{a.description}</p>
                    </div>
                    <Switch checked={on} onChange={(v) => setAlert(a.key, v)} disabled={!edit} label={a.label} />
                  </div>
                  {a.key === "fees" && (
                    <fieldset className="mt-4">
                      <legend className="text-sm font-medium text-kc-ink">When to remind (up to 5 days)</legend>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {OFFSET_CHOICES.map((n) => {
                          const picked = draft.feeOffsets.includes(n);
                          return (
                            <button
                              key={n}
                              type="button"
                              aria-pressed={picked}
                              disabled={!edit}
                              onClick={() => toggleOffset(n)}
                              className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed ${picked ? "border-kc-navy bg-kc-navy text-white" : "border-slate-200 bg-white text-slate-600 hover:border-kc-navy/40"}`}
                            >
                              {picked ? "✓ " : ""}
                              {feeOffsetLabel(n)}
                            </button>
                          );
                        })}
                      </div>
                      <p className="mt-2 text-xs text-slate-500">Reminders go out from 7am on these days, only for bills that still have a balance. At most one per child per week, and the balance is checked again just before sending.</p>
                    </fieldset>
                  )}
                  <div className="mt-4 rounded-xl bg-emerald-50/60 p-3">
                    <p className="text-xs font-semibold uppercase tracking-wide text-emerald-800">Preview</p>
                    <p className="mt-1 text-sm text-slate-800">{preview(a.key, data.schoolName)}</p>
                  </div>
                </li>
              );
            })}
          </ul>

          <Panel>
            <h2 className="font-semibold text-kc-ink">Delivery log</h2>
            <p className="mt-1 mb-3 text-sm text-slate-600">Every WhatsApp alert for your school and what happened to it. Numbers are masked.</p>
            <DeliveryLog schoolId={schoolId} />
          </Panel>

          <Panel>
            <h2 className="font-semibold text-kc-ink">This month</h2>
            {data.freeMode ? (
              <p className="mt-1 text-sm text-slate-600">Free plan: no WhatsApp alerts are charged to your school. Alerts go to parents by email.</p>
            ) : data.usage ? (
              <MonthUsage usage={data.usage} />
            ) : (
              <p className="mt-1 text-sm text-slate-600">Messages sent and their cost will show here once alerts start going out.</p>
            )}
          </Panel>

          {data.canEdit && (
            <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 p-3 backdrop-blur sm:static sm:border-0 sm:bg-transparent sm:p-0">
              {/* On phones the buttons sit on the left, clear of the floating Ask AI button */}
              <div className="mx-auto flex max-w-3xl items-center justify-start gap-3 pr-32 sm:justify-end sm:pr-0">
                {dirty && <span className="hidden text-sm text-slate-500 sm:inline">Unsaved changes</span>}
                <button type="button" onClick={() => setDraft(data.settings)} disabled={!dirty || saving} className={btn.secondary}>Undo</button>
                <button type="button" onClick={save} disabled={!dirty || saving} className={btn.primary}>
                  {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Save
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
