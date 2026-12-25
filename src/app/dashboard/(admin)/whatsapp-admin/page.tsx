"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, MessageCircle, PlugZap, Send, XCircle } from "lucide-react";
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
  };
  state: { emergencyStop: boolean; authError: { message: string; at: string } | null; lastRunAt: string | null; lastRun: Record<string, number | string> | null };
  counts: Record<string, number>;
  templates: { _id: string; name: string; language: string; status?: string; category?: string; paused?: boolean; pausedReason?: string }[];
};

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

  if (authLoading) return <LoadingBlock label="Loading…" />;
  if (!isAdmin) return <EmptyState icon={MessageCircle} title="Not available" text="WhatsApp set-up is for platform admins." />;

  const c = data?.config;
  const authError = data?.state.authError;

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader eyebrow="Platform" title="WhatsApp admin" subtitle="The Kiddies Check WhatsApp connection, test messages and every school's delivery log." />

      {error && !data ? (
        <EmptyState icon={MessageCircle} title="The status couldn't be loaded" text={error} action={<button type="button" onClick={load} className={btn.primary}>Try again</button>} />
      ) : !data || !c ? (
        <LoadingBlock label="Loading the WhatsApp status…" />
      ) : (
        <div className="space-y-5">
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
          {data.state.emergencyStop && (
            <p role="alert" className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" /> The emergency stop is on: nothing is being sent.
            </p>
          )}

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

          {data.templates.length > 0 && (
            <Panel>
              <h2 className="font-semibold text-kc-ink">Templates Meta told us about</h2>
              <ul className="mt-2 divide-y divide-slate-100">
                {data.templates.map((t) => (
                  <li key={t._id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <span className="text-kc-ink">{t.name} <span className="text-slate-500">({t.language || "?"}{t.category ? ` · ${t.category}` : ""})</span></span>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${t.paused ? "bg-red-50 text-red-800" : "bg-emerald-50 text-emerald-800"}`}>{t.paused ? `Paused: ${t.pausedReason || t.status}` : t.status || "OK"}</span>
                  </li>
                ))}
              </ul>
            </Panel>
          )}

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
