"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, MessageCircle, OctagonX, PlayCircle, PlugZap, Send, XCircle } from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "@/context/AuthContext";
import { EmptyState, LoadingBlock, PageHeader, Panel, btn, inputClass } from "@/components/dashboard-ui";
import DeliveryLog from "@/components/whatsapp/DeliveryLog";

type Status = {
  config: {
    graphVersion: string;
    phoneNumberId: string;
    businessAccountId: string;
    hasAccessToken: boolean;
    hasAppSecret: boolean;
    hasVerifyToken: boolean;
    hasCronSecret: boolean;
    provider: "cloud" | "mock";
    mode: "test" | "live";
    liveRequestedOutsideProduction: boolean;
    testNumbers: string[];
    testTemplate: { name: string; language: string };
    dailyRecipientLimit: number;
    costPerMessage: number;
    defaultMonthlyLimit: number;
    costMode: "free" | "paid";
    publicNumber: string;
  };
  state: { emergencyStopAt?: string | null; emergencyStop: boolean; authError: { message: string; at: string } | null; lastRunAt: string | null; lastRun: Record<string, number | string> | null };
  counts: Record<string, number>;
  templates: { _id: string; name: string; language: string; status?: string; category?: string; paused?: boolean; pausedReason?: string }[];
  required: { name: string; language: string; status: string | null; paused: boolean; pausedReason: string | null }[];
  cost: { month: string; totals: { used: number; estimatedCost: number }; schools: SchoolCost[] };
  failures: { id: string; school: string; kind: string; phone: string; status: string; error: string; code: number | null; emailed: boolean; at: string }[];
  replies: Replies;
};

type Replies = { month: string; used: number; freePerMonth: number; warnAt: number; stopAt: number; warn: boolean; stopped: boolean; byIntent: Record<string, number>; skipped: { reason: string; n: number }[] };

const INTENT_LABEL: Record<string, string> = {
  menu: "Menu",
  attendance: "Attendance",
  fees: "Fees",
  results: "Results",
  contact: "Contact",
  start: "Turned back on (START)",
  unmatched: "Number not matched",
  ambiguous: "Number on 2+ accounts",
  "opted-out": "Opted out",
  "not-enabled": "School not using WhatsApp",
};

/** Free replies this month against Meta's 1,000 free replies, with our 800 warning and 950 stop marked. */
function FreeReplies({ r, cost }: { r: Replies; cost: { mode: "free" | "paid"; publicNumber: string } }) {
  const pct = (n: number) => Math.min(100, Math.round((n / r.freePerMonth) * 100));
  const bar = r.stopped ? "bg-red-500" : r.warn ? "bg-amber-500" : "bg-emerald-500";
  const intents = Object.entries(r.byIntent).sort((a, b) => b[1] - a[1]);
  return (
    <Panel>
      <h2 className="font-semibold text-kc-ink">{cost.mode === "free" ? "Free plan: parent replies" : "Parent replies (free)"}</h2>
      <p className="mt-1 text-sm text-slate-600">
        {cost.mode === "free"
          ? "No paid WhatsApp messages are sent. Alerts go to parents by email and inbox. Parents who message Kiddies Check on WhatsApp get free answers (attendance, fees, results, contact)."
          : "Answers to parents who message Kiddies Check on WhatsApp. These are free within Meta's monthly allowance."}
      </p>
      <p className="mt-1 text-sm text-slate-600">
        Parents&rsquo; WhatsApp number: {cost.publicNumber ? <span className="font-semibold text-kc-ink">{cost.publicNumber}</span> : <span className="font-semibold text-amber-800">not set (WHATSAPP_PUBLIC_NUMBER), so the parent &ldquo;Chat on WhatsApp&rdquo; button is hidden</span>}
      </p>
      <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm text-slate-700">
          <strong className="text-2xl font-semibold text-kc-ink">{r.used}</strong> of {r.freePerMonth.toLocaleString("en-NG")} free replies this month
        </p>
        <p className="text-xs text-slate-500">Warning at {r.warnAt} · stops at {r.stopAt}</p>
      </div>
      <div className="relative mt-1.5 h-2.5 rounded-full bg-slate-100" role="progressbar" aria-valuenow={r.used} aria-valuemin={0} aria-valuemax={r.freePerMonth} aria-label="Free replies used this month">
        <div className={`h-full rounded-full ${bar}`} style={{ width: `${pct(r.used)}%` }} />
        <span className="absolute -top-0.5 h-3.5 w-0.5 bg-amber-600" style={{ left: `${pct(r.warnAt)}%` }} aria-hidden="true" />
        <span className="absolute -top-0.5 h-3.5 w-0.5 bg-red-600" style={{ left: `${pct(r.stopAt)}%` }} aria-hidden="true" />
      </div>
      {r.stopped ? (
        <p role="alert" className="mt-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          Replies have stopped for this month, to stay inside Meta&rsquo;s free allowance. They start again next month. Parents still get everything by email and inbox.
        </p>
      ) : r.warn ? (
        <p className="mt-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          {r.used} free replies used. Replies stop at {r.stopAt} until next month.
        </p>
      ) : null}
      {intents.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-2 text-xs text-slate-600" aria-label="Replies by what parents asked">
          {intents.map(([k, n]) => (
            <li key={k} className="rounded-full bg-slate-100 px-2.5 py-1">
              {INTENT_LABEL[k] || k}: {n}
            </li>
          ))}
        </ul>
      )}
      {r.skipped.length > 0 && (
        <div className="mt-3">
          <p className="text-xs font-medium text-slate-600">No reply sent</p>
          <ul className="mt-1 space-y-0.5 text-xs text-slate-600">
            {r.skipped.map((s) => (
              <li key={s.reason}>
                {s.reason}: {s.n}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  );
}

type SchoolCost = { schoolId: string; name: string; enabled: boolean; customLimit: boolean; used: number; limit: number; pct: number; warn: boolean; reached: boolean; estimatedCost: number };

const naira = (n: number) => `₦${(Number(n) || 0).toLocaleString("en-NG", { maximumFractionDigits: n < 100 ? 2 : 0 })}`;
const KIND_LABEL: Record<string, string> = { absence: "Absence", fees: "Fees", results: "Report card", cbt: "CBT results", test: "Test" };

/** One school's month: messages against its limit, estimated cost, and the limit to change. */
function SchoolCostRow({ s, defaultLimit, onSave, free }: { s: SchoolCost; defaultLimit: number; onSave: (schoolId: string, limit: number | null) => Promise<void>; free: boolean }) {
  const [value, setValue] = useState(String(s.limit));
  const [saving, setSaving] = useState(false);
  const bar = s.reached ? "bg-red-500" : s.warn ? "bg-amber-500" : "bg-emerald-500";
  const save = async (limit: number | null) => {
    setSaving(true);
    try {
      await onSave(s.schoolId, limit);
    } finally {
      setSaving(false);
    }
  };
  const changed = value.trim() !== String(s.limit);
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="min-w-0 font-medium text-kc-ink">
          {s.name}
          {!s.enabled && <span className="ml-2 text-xs font-normal text-slate-500">alerts off</span>}
        </p>
        <p className="text-sm text-slate-600">
          {s.used} of {s.limit}
          {free ? "" : ` · ${naira(s.estimatedCost)}`}
        </p>
      </div>
      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={s.pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${s.name}: share of monthly limit used`}>
        <div className={`h-full rounded-full ${bar}`} style={{ width: `${s.pct}%` }} />
      </div>
      {s.reached && <p className="mt-1 text-xs font-medium text-red-700">Limit reached: alerts are going by email</p>}
      <form
        className="mt-2 flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (changed) save(Number(value));
        }}
      >
        <label htmlFor={`limit-${s.schoolId}`} className="text-xs text-slate-600">
          Monthly limit
        </label>
        <div className="w-28">
          <input id={`limit-${s.schoolId}`} type="number" inputMode="numeric" min={0} step={1} value={value} onChange={(e) => setValue(e.target.value)} className={`${inputClass} py-1.5`} />
        </div>
        <button type="submit" disabled={saving || !changed || value.trim() === ""} className={btn.secondary}>
          {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null} Save
        </button>
        {s.customLimit && (
          <button type="button" disabled={saving} onClick={() => save(null)} className="text-xs font-semibold text-kc-navy underline-offset-2 hover:underline">
            Use the default ({defaultLimit})
          </button>
        )}
      </form>
    </li>
  );
}

type Connection = { ok: true; displayNumber: string; verifiedName: string; quality: string; throughput: string } | { ok: false; kind: string; message: string };

const fmt = (d: string | null) => (d ? new Date(d).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "never");

function Check({ ok, label, hint }: { ok: boolean; label: string; hint?: string }) {
  const Icon = ok ? CheckCircle2 : XCircle;
  return (
    <li className="flex items-start gap-2 py-1.5">
      <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${ok ? "text-emerald-600" : "text-red-600"}`} aria-hidden="true" />
      <span className="text-sm text-slate-700">
        <span className="font-medium text-kc-ink">{label}</span>: {ok ? "set" : "missing"}
        {hint && !ok ? <span className="block text-xs text-slate-500">{hint}</span> : null}
      </span>
    </li>
  );
}

/** Platform admins: is WhatsApp connected, send a test message, and every school's delivery log. */
export default function WhatsAppAdminPage() {
  const { user, loading: authLoading } = useAuth();
  const [data, setData] = useState<Status | null>(null);
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  const [connection, setConnection] = useState<Connection | null>(null);
  const [phone, setPhone] = useState("");
  const [sending, setSending] = useState(false);
  const [testResult, setTestResult] = useState<{ sent: boolean; status: string; reason: string } | null>(null);
  const [logKey, setLogKey] = useState(0);
  const [confirmStop, setConfirmStop] = useState(false);
  const [stopping, setStopping] = useState(false);
  const isAdmin = user?.role === "admin";

  const load = useCallback(async () => {
    setError("");
    try {
      const res = await fetch("/api/whatsapp/admin");
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.message || "The WhatsApp status couldn't be loaded.");
      setData(json);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    if (isAdmin) load();
  }, [isAdmin, load]);

  const post = async (body: Record<string, unknown>) => {
    const res = await fetch("/api/whatsapp/admin", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success) throw new Error(json.message || "That didn't work. Please try again.");
    return json;
  };

  const check = async () => {
    setChecking(true);
    try {
      const json = await post({ action: "check" });
      setConnection(json.connection);
      load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setChecking(false);
    }
  };

  const sendTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending) return;
    setSending(true);
    setTestResult(null);
    try {
      const json = await post({ action: "test", phone });
      setTestResult(json);
      setLogKey((k) => k + 1);
      load();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSending(false);
    }
  };

  const setStop = async (on: boolean) => {
    setStopping(true);
    try {
      await post({ action: "emergency-stop", on });
      toast.success(on ? "Emergency stop on: nothing will be sent" : "Sending resumed");
      setConfirmStop(false);
      load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setStopping(false);
    }
  };

  const saveLimit = async (schoolId: string, limit: number | null) => {
    try {
      await post({ action: "set-limit", schoolId, limit });
      toast.success(limit === null ? "Back to the default limit" : "Limit saved");
      load();
    } catch (e) {
      toast.error((e as Error).message);
      throw e;
    }
  };

  if (authLoading) return <LoadingBlock label="Loading…" />;
  if (!isAdmin) return <EmptyState icon={MessageCircle} title="Not available" text="WhatsApp set-up is for platform admins." />;

  const c = data?.config;
  const authError = data?.state.authError;

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader eyebrow="Platform" title="WhatsApp admin" subtitle="The Kiddies Check WhatsApp connection, emergency stop, cost by school, failures and every school's delivery log." />

      {error && !data ? (
        <EmptyState icon={MessageCircle} title="The status couldn't be loaded" text={error} action={<button type="button" onClick={load} className={btn.primary}>Try again</button>} />
      ) : !data || !c ? (
        <LoadingBlock label="Loading the WhatsApp status…" />
      ) : (
        <div className="space-y-5">
          {data.replies && <FreeReplies r={data.replies} cost={{ mode: c.costMode, publicNumber: c.publicNumber }} />}
          {authError && (
            <div role="alert" className="flex items-start gap-2 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-semibold">WhatsApp messages are on hold</p>
                <p className="mt-1">{authError.message}</p>
                <p className="mt-1 text-xs text-red-800">Since {fmt(authError.at)}. Waiting messages stay queued and go once this is fixed.</p>
              </div>
            </div>
          )}
          <Panel>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h2 className="flex items-center gap-2 font-semibold text-kc-ink">
                  <OctagonX className={`h-5 w-5 ${data.state.emergencyStop ? "text-red-600" : "text-slate-400"}`} aria-hidden="true" /> Emergency stop
                </h2>
                {data.state.emergencyStop ? (
                  <p role="alert" className="mt-1 text-sm font-medium text-red-800">
                    On since {fmt(data.state.emergencyStopAt || null)}: nothing is being sent. Waiting alerts stay queued; absence alerts expire at 8pm.
                  </p>
                ) : (
                  <p className="mt-1 text-sm text-slate-600">Stops all WhatsApp sending for every school at once. Inbox and email carry on as normal.</p>
                )}
              </div>
              {data.state.emergencyStop ? (
                <button type="button" onClick={() => setStop(false)} disabled={stopping} className={btn.primary}>
                  {stopping ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <PlayCircle className="h-4 w-4" aria-hidden="true" />} Restart sending
                </button>
              ) : !confirmStop ? (
                <button type="button" onClick={() => setConfirmStop(true)} className={btn.secondary}>
                  Stop all sending
                </button>
              ) : null}
            </div>
            {confirmStop && !data.state.emergencyStop && (
              <div className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900" role="alertdialog" aria-label="Confirm emergency stop">
                <p>Stop all WhatsApp messages for every school now?</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" onClick={() => setStop(true)} disabled={stopping} className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60">
                    {stopping ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <OctagonX className="h-4 w-4" aria-hidden="true" />} Yes, stop sending
                  </button>
                  <button type="button" onClick={() => setConfirmStop(false)} disabled={stopping} className={btn.secondary}>
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </Panel>

          <Panel>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-semibold text-kc-ink">Connection</h2>
                <p className="mt-1 text-sm text-slate-600">
                  Mode: <span className="font-semibold">{c.mode === "live" ? "Live (any parent who agreed)" : "Test (approved numbers only)"}</span>
                  {c.provider === "mock" && <span className="font-semibold"> · Mock (nothing is really sent)</span>}
                </p>
                {c.liveRequestedOutsideProduction && <p className="mt-1 text-xs text-amber-800">WHATSAPP_MODE is set to live, but this isn&rsquo;t the production site, so test mode stays on.</p>}
              </div>
              <button type="button" onClick={check} disabled={checking} className={btn.secondary}>
                {checking ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <PlugZap className="h-4 w-4" aria-hidden="true" />} Check connection
              </button>
            </div>

            {connection && (
              <div className={`mt-3 rounded-xl p-3 text-sm ${connection.ok ? "bg-emerald-50 text-emerald-900" : "bg-red-50 text-red-900"}`} role="status">
                {connection.ok ? (
                  <p className="flex items-start gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />Connected: {connection.verifiedName || "WhatsApp number"} {connection.displayNumber}{connection.quality ? ` · quality ${connection.quality}` : ""}</p>
                ) : (
                  <p className="flex items-start gap-2"><XCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{"message" in connection ? connection.message : ""}</p>
                )}
              </div>
            )}

            <ul className="mt-3 grid gap-x-6 sm:grid-cols-2">
              <Check ok={c.hasAccessToken} label="Access token" hint="Add WHATSAPP_ACCESS_TOKEN in Vercel." />
              <Check ok={c.hasAppSecret} label="App secret (webhook check)" hint="Add META_APP_SECRET in Vercel." />
              <Check ok={c.hasVerifyToken} label="Webhook verify token" hint="Add WHATSAPP_WEBHOOK_VERIFY_TOKEN in Vercel." />
              <Check ok={!!c.phoneNumberId} label="Phone number ID" hint="Add WHATSAPP_PHONE_NUMBER_ID in Vercel." />
              <Check ok={c.hasCronSecret} label="Cron secret (queue runs)" hint="Add CRON_SECRET in Vercel." />
            </ul>
            <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
              <div><dt className="text-xs text-slate-500">Graph API version</dt><dd className="text-kc-ink">{c.graphVersion}</dd></div>
              <div><dt className="text-xs text-slate-500">Different people per 24 hours (Meta limit)</dt><dd className="text-kc-ink">{c.dailyRecipientLimit}</dd></div>
              <div><dt className="text-xs text-slate-500">Last queue run</dt><dd className="text-kc-ink">{fmt(data.state.lastRunAt)}{data.state.lastRun ? ` · ${data.state.lastRun.sent ?? 0} sent` : ""}</dd></div>
              <div><dt className="text-xs text-slate-500">Last 30 days</dt><dd className="text-kc-ink">{["sent", "delivered", "read"].reduce((n, k) => n + (data.counts[k] || 0), 0)} sent · {data.counts.failed || 0} failed · {data.counts.unknown || 0} unclear · {data.counts.queued || 0} waiting</dd></div>
            </dl>
          </Panel>

          <Panel>
            <h2 className="font-semibold text-kc-ink">Send a test message</h2>
            <p className="mt-1 text-sm text-slate-600">
              Sends the &ldquo;{c.testTemplate.name}&rdquo; template. Only numbers on the approved test list work (WHATSAPP_TEST_NUMBERS, and also verified in Meta while using the test number).
            </p>
            <p className="mt-1 text-sm text-slate-600">Approved: {c.testNumbers.length ? c.testNumbers.join(", ") : <span className="font-semibold text-amber-800">none yet</span>}</p>
            <form onSubmit={sendTest} className="mt-3 flex flex-col gap-2 sm:flex-row">
              <label htmlFor="wa-test-phone" className="sr-only">Phone number</label>
              <input id="wa-test-phone" type="tel" inputMode="tel" autoComplete="off" placeholder="+234 801 234 5678" value={phone} onChange={(e) => setPhone(e.target.value)} className={`${inputClass} sm:flex-1`} />
              <button type="submit" disabled={sending || !phone.trim()} className={btn.primary}>
                {sending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Send className="h-4 w-4" aria-hidden="true" />} Send test
              </button>
            </form>
            {testResult && (
              <p role="status" className={`mt-3 flex items-start gap-2 rounded-xl p-3 text-sm ${testResult.sent ? "bg-emerald-50 text-emerald-900" : "bg-amber-50 text-amber-900"}`}>
                {testResult.sent ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
                {testResult.sent ? "Sent to Meta. Delivery and read ticks appear in the log below as Meta reports them." : `Not sent (${testResult.status}). ${testResult.reason}`}
              </p>
            )}
          </Panel>

          <Panel>
            <h2 className="font-semibold text-kc-ink">This month by school</h2>
            {c.costMode === "free" ? (
              <p className="mt-1 text-sm text-slate-600">
                Free plan: alerts go to parents by email, so no school is charged. These limits apply if paid alerts are turned on later (WHATSAPP_COST_MODE=paid). Default limit: {c.defaultMonthlyLimit}.
              </p>
            ) : (
              <p className="mt-1 text-sm text-slate-600">
                {data.cost.totals.used} messages · estimated {naira(data.cost.totals.estimatedCost)} ({naira(c.costPerMessage)} each). Schools are warned at 80% of their limit; at 100% their alerts go by email until next month. Default limit: {c.defaultMonthlyLimit}.
              </p>
            )}
            {data.cost.schools.length ? (
              <ul className="mt-2 divide-y divide-slate-100">
                {data.cost.schools.map((s) => (
                  <SchoolCostRow key={`${s.schoolId}:${s.limit}`} s={s} defaultLimit={c.defaultMonthlyLimit} onSave={saveLimit} free={c.costMode === "free"} />
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-slate-500">No school has WhatsApp alerts on yet.</p>
            )}
          </Panel>

          <Panel>
            <h2 className="font-semibold text-kc-ink">Recent failures</h2>
            <p className="mt-1 text-sm text-slate-600">Failed or unclear in the last 14 days. Unclear messages are never resent automatically.</p>
            {data.failures.length ? (
              <ul className="mt-2 divide-y divide-slate-100">
                {data.failures.map((m) => (
                  <li key={m.id} className="py-2.5 text-sm">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <p className="font-medium text-kc-ink">
                        {KIND_LABEL[m.kind] || m.kind} · {m.school}
                      </p>
                      <p className="text-xs text-slate-500">{fmt(m.at)}</p>
                    </div>
                    <p className="text-xs text-slate-600">
                      {m.phone} · <span className={m.status === "failed" ? "text-red-700" : "text-amber-700"}>{m.status === "failed" ? "Failed" : "Unclear"}</span>
                      {m.code ? ` (${m.code})` : ""}
                      {m.emailed ? " · emailed instead" : ""}
                    </p>
                    {m.error && <p className="mt-0.5 text-xs text-slate-500">{m.error}</p>}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-slate-500">No failures in the last 14 days.</p>
            )}
          </Panel>

          <Panel>
            <h2 className="font-semibold text-kc-ink">Templates</h2>
            <p className="mt-1 text-sm text-slate-600">The templates the alerts use and what Meta last told us. Create them in WhatsApp Manager as Utility, English.</p>
            <ul className="mt-2 divide-y divide-slate-100">
              {data.required.map((t) => (
                <li key={t.name} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <span className="text-kc-ink">{t.name}</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${t.paused ? "bg-red-50 text-red-800" : t.status ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-600"}`}>
                    {t.paused ? `Paused: ${t.pausedReason || t.status}` : t.status || "No update from Meta yet"}
                  </span>
                </li>
              ))}
              {data.templates
                .filter((t) => !data.required.some((r) => r.name === t.name))
                .map((t) => (
                  <li key={t._id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <span className="text-slate-600">{t.name} <span className="text-slate-400">({t.language || "?"}{t.category ? ` · ${t.category}` : ""})</span></span>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${t.paused ? "bg-red-50 text-red-800" : "bg-slate-100 text-slate-600"}`}>{t.paused ? `Paused: ${t.pausedReason || t.status}` : t.status || "OK"}</span>
                  </li>
                ))}
            </ul>
          </Panel>

          <Panel>
            <h2 className="font-semibold text-kc-ink">Delivery log (all schools)</h2>
            <p className="mt-1 mb-3 text-sm text-slate-600">Numbers are masked.</p>
            <DeliveryLog all refreshKey={logKey} />
          </Panel>
        </div>
      )}
    </div>
  );
}
