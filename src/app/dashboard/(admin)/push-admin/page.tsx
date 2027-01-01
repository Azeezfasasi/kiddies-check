"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, BellRing, CheckCircle2, Loader2, OctagonX, PlayCircle, RefreshCw, Smartphone, Users, XCircle } from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "@/context/AuthContext";
import { EmptyState, LoadingBlock, PageHeader, Panel, StatTile, btn } from "@/components/dashboard-ui";
import { PUSH_ALERTS } from "@/utils/push";
import { roleLabel } from "@/utils/roles";

type Counts = Record<string, number>;
type Status = {
  config: { ready: boolean; hasPublicKey: boolean; hasPrivateKey: boolean; hasExpoAccessToken: boolean; subject: string; mode: "test" | "live"; liveRequestedOutsideProduction: boolean; testEmails: string[]; provider: "web-push" | "mock"; hasCronSecret: boolean };
  state: { emergencyStop: boolean; emergencyStopAt: string | null; lastRunAt: string | null; lastRun: Record<string, unknown> | null; waiting: number };
  counts: { day: Counts; week: Counts; month: Counts };
  kinds: ({ kind: string } & Counts)[];
  schools: ({ schoolId: string; name: string; level: string } & Counts)[];
  devices: { total: number; app: number; seen30: number; people: number; byLabel: { label: string; n: number }[]; byRole: { role: string; n: number }[] };
  problems: { id: string; kind: string; status: string; device: string; person: string; school: string; code: number | null; error: string; at: string }[];
};

/** "Accepted": the push service took it. Browsers never tell us whether the phone showed it. */
const OUTCOMES: { key: string; label: string; help: string }[] = [
  { key: "accepted", label: "Accepted", help: "The push service took it (not proof it was seen)" },
  { key: "failed", label: "Failed", help: "Gave up after retries" },
  { key: "removed", label: "Removed", help: "The device's subscription had expired, so it was deleted" },
  { key: "skipped", label: "Skipped", help: "Not sent: test mode, read already, too late, turned off" },
  { key: "cancelled", label: "Cancelled", help: "The device was removed before it went" },
];

const KIND_LABEL: Record<string, string> = { ...Object.fromEntries(PUSH_ALERTS.map((a) => [a.key, a.label])), test: "Test notifications" };
const LEVEL_LABEL: Record<string, string> = { on: "On", "read-only": "View only (bell)", off: "Off" };
const fmt = (d: string | null) => (d ? new Date(d).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "never");
const n = (v: unknown) => (typeof v === "number" ? v.toLocaleString("en-GB") : "0");

export default function PushAdminPage() {
  const { user, loading: authLoading } = useAuth();
  const [data, setData] = useState<Status | null>(null);
  const [error, setError] = useState("");
  const [confirmStop, setConfirmStop] = useState(false);
  const [busy, setBusy] = useState("");
  const isAdmin = user?.role === "admin";

  const load = useCallback(async () => {
    setError("");
    try {
      const res = await fetch("/api/push/admin");
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.message || "The push notification status couldn't be loaded.");
      setData(json);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    if (isAdmin) load();
  }, [isAdmin, load]);

  const post = async (body: Record<string, unknown>) => {
    const res = await fetch("/api/push/admin", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success) throw new Error(json.message || "That didn't work. Please try again.");
    return json;
  };

  const setStop = async (on: boolean) => {
    setBusy("stop");
    try {
      await post({ action: "emergency-stop", on });
      toast.success(on ? "Emergency stop on: no phone notifications will be sent" : "Phone notifications resumed");
      setConfirmStop(false);
      load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  };

  const runNow = async () => {
    setBusy("run");
    try {
      const json = await post({ action: "run" });
      const sent = (json.run?.queue as { sent?: number } | undefined)?.sent ?? 0;
      toast.success(`Queue ran: ${sent} phone notification${sent === 1 ? "" : "s"} accepted`);
      load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  };

  if (authLoading) return <LoadingBlock label="Loading…" />;
  if (!isAdmin) return <EmptyState icon={BellRing} title="Not available" text="Push notification settings are for platform admins." />;

  const c = data?.config;
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader eyebrow="Platform" title="Push notifications" subtitle="Phone notifications for every school: set-up, emergency stop, devices, and what happened to each notification." />

      {error && !data ? (
        <EmptyState icon={BellRing} title="The status couldn't be loaded" text={error} action={<button type="button" onClick={load} className={btn.primary}>Try again</button>} />
      ) : !data || !c ? (
        <LoadingBlock label="Loading the push notification status…" />
      ) : (
        <div className="space-y-5">
          {!c.ready && (
            <div role="alert" className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <p>Phone notifications to browsers aren&rsquo;t set up on this site yet: the keys or contact (VAPID_SUBJECT) are missing. The KiddiesCheck phone app doesn&rsquo;t need them. The bell still works.</p>
            </div>
          )}

          {/* Emergency stop */}
          <Panel>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h2 className="flex items-center gap-2 font-semibold text-kc-ink">
                  <OctagonX className={`h-5 w-5 ${data.state.emergencyStop ? "text-red-600" : "text-slate-400"}`} aria-hidden="true" /> Emergency stop
                </h2>
                {data.state.emergencyStop ? (
                  <p role="alert" className="mt-1 text-sm font-medium text-red-800">
                    On since {fmt(data.state.emergencyStopAt)}: no phone notifications are being sent. Everything still goes under the bell; waiting notifications stay queued until they expire.
                  </p>
                ) : (
                  <p className="mt-1 text-sm text-slate-600">Stops phone notifications for every school at once. The bell, inbox, email and WhatsApp carry on as normal.</p>
                )}
              </div>
              {data.state.emergencyStop ? (
                <button type="button" onClick={() => setStop(false)} disabled={busy === "stop"} className={btn.primary}>
                  {busy === "stop" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <PlayCircle className="h-4 w-4" aria-hidden="true" />} Restart sending
                </button>
              ) : !confirmStop ? (
                <button type="button" onClick={() => setConfirmStop(true)} className={btn.secondary}>
                  Stop all phone notifications
                </button>
              ) : null}
            </div>
            {confirmStop && !data.state.emergencyStop && (
              <div className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900" role="alertdialog" aria-label="Confirm emergency stop">
                <p>Stop all phone notifications for every school now?</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" onClick={() => setStop(true)} disabled={busy === "stop"} className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60">
                    {busy === "stop" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <OctagonX className="h-4 w-4" aria-hidden="true" />} Yes, stop sending
                  </button>
                  <button type="button" onClick={() => setConfirmStop(false)} disabled={busy === "stop"} className={btn.secondary}>
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </Panel>

          {/* Set-up */}
          <Panel>
            <h2 className="font-semibold text-kc-ink">Set-up</h2>
            <p className="mt-1 text-sm text-slate-600">
              Mode: <span className="font-semibold">{c.mode === "live" ? "Live (everyone who turned notifications on)" : "Test (approved accounts only)"}</span>
              {c.provider === "mock" && <span className="font-semibold"> · Mock (nothing is really sent)</span>}
            </p>
            {c.liveRequestedOutsideProduction && <p className="mt-1 text-xs text-amber-800">PUSH_MODE is set to live, but this isn&rsquo;t the production site, so test mode stays on.</p>}
            <ul className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
              <Check ok={c.hasPublicKey} label="Public key (NEXT_PUBLIC_VAPID_PUBLIC_KEY)" />
              <Check ok={c.hasPrivateKey} label="Private key (VAPID_PRIVATE_KEY)" />
              <Check ok={/^(mailto:|https:\/\/)/.test(c.subject)} label={`Contact (VAPID_SUBJECT)${c.subject ? `: ${c.subject}` : ""}`} />
              <Check ok={c.hasCronSecret} label="Scheduled runner secret (CRON_SECRET)" />
            </ul>
            <p className="mt-3 text-sm text-slate-600">
              Phone app: sent through Expo, using the Android and iPhone keys uploaded to Expo. Expo access token (EXPO_ACCESS_TOKEN):{" "}
              <span className="font-medium text-kc-ink">{c.hasExpoAccessToken ? "set" : "not set (needed only if enhanced push security is on in Expo)"}</span>
            </p>
            {c.mode === "test" && (
              <p className="mt-3 text-sm text-slate-600">
                Test list (PUSH_TEST_EMAILS): {c.testEmails.length ? <span className="font-medium text-kc-ink">{c.testEmails.join(", ")}</span> : <span className="font-medium text-amber-800">empty, so nobody gets phone notifications</span>}
              </p>
            )}
          </Panel>

          {/* Queue */}
          <Panel>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-semibold text-kc-ink">Queue</h2>
                <p className="mt-1 text-sm text-slate-600">
                  Last run: <span className="font-medium text-kc-ink">{fmt(data.state.lastRunAt)}</span> · Waiting to send: <span className="font-medium text-kc-ink">{n(data.state.waiting)}</span>
                </p>
                <p className="mt-1 text-xs text-slate-500">Runs every few minutes (scheduled), sending alerts that have waited their time, morning staff reminders, fee reminders and anything held overnight.</p>
              </div>
              <button type="button" onClick={runNow} disabled={busy === "run"} className={btn.secondary}>
                {busy === "run" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="h-4 w-4" aria-hidden="true" />} Run now
              </button>
            </div>
          </Panel>

          {/* Devices */}
          <div className="grid gap-4 sm:grid-cols-3">
            <StatTile icon={Smartphone} label="Devices" value={data.devices.total} note={`Browsers and phones that can get notifications, ${n(data.devices.app)} in the app`} />
            <StatTile icon={Users} label="People" value={data.devices.people} note="With at least one device" index={1} />
            <StatTile icon={CheckCircle2} label="Seen in 30 days" value={data.devices.seen30} note="Devices that opened the app" tone="leaf" index={2} />
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <Panel>
              <h2 className="font-semibold text-kc-ink">Devices by type</h2>
              <Breakdown rows={data.devices.byLabel.map((r) => ({ label: r.label, n: r.n }))} empty="No devices yet." />
            </Panel>
            <Panel>
              <h2 className="font-semibold text-kc-ink">Devices by role</h2>
              <Breakdown rows={data.devices.byRole.map((r) => ({ label: roleLabel(r.role) || r.role, n: r.n }))} empty="No devices yet." />
            </Panel>
          </div>

          {/* What happened */}
          <Panel>
            <h2 className="font-semibold text-kc-ink">What happened to notifications</h2>
            <p className="mt-1 text-sm text-slate-600">One row per device. &ldquo;Accepted&rdquo; means the push service took it; phones don&rsquo;t report whether it was seen.</p>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[28rem] text-sm">
                <caption className="sr-only">Phone notifications by outcome over the last day, 7 days and 30 days</caption>
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                    <th scope="col" className="py-2 pr-3">Outcome</th>
                    <th scope="col" className="py-2 px-3 text-right">24 hours</th>
                    <th scope="col" className="py-2 px-3 text-right">7 days</th>
                    <th scope="col" className="py-2 pl-3 text-right">30 days</th>
                  </tr>
                </thead>
                <tbody>
                  {OUTCOMES.map((o) => (
                    <tr key={o.key} className="border-b border-slate-100 last:border-0">
                      <th scope="row" className="py-2 pr-3 text-left font-medium text-kc-ink">
                        {o.label}
                        <span className="block text-xs font-normal text-slate-500">{o.help}</span>
                      </th>
                      <td className="py-2 px-3 text-right tabular-nums">{n(data.counts.day[o.key])}</td>
                      <td className="py-2 px-3 text-right tabular-nums">{n(data.counts.week[o.key])}</td>
                      <td className="py-2 pl-3 text-right tabular-nums">{n(data.counts.month[o.key])}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>

          <Panel>
            <h2 className="font-semibold text-kc-ink">By alert type (7 days)</h2>
            <CountsTable
              caption="Phone notifications by alert type over the last 7 days"
              first="Alert"
              rows={data.kinds.map((k) => ({ key: k.kind, label: KIND_LABEL[k.kind] || k.kind, counts: k }))}
              empty="No phone notifications in the last 7 days."
            />
          </Panel>

          <Panel>
            <h2 className="font-semibold text-kc-ink">By school (30 days)</h2>
            <p className="mt-1 text-sm text-slate-600">Each school&rsquo;s &ldquo;Push notifications&rdquo; setting is changed in School Features.</p>
            <CountsTable
              caption="Phone notifications by school over the last 30 days"
              first="School"
              rows={data.schools.map((s) => ({ key: s.schoolId, label: s.name, sub: LEVEL_LABEL[s.level] || s.level, counts: s }))}
              empty="No school notifications in the last 30 days."
            />
          </Panel>

          <Panel>
            <h2 className="font-semibold text-kc-ink">Recent problems (14 days)</h2>
            {data.problems.length === 0 ? (
              <p className="mt-2 text-sm text-slate-600">No failed or removed notifications.</p>
            ) : (
              <ul className="mt-3 divide-y divide-slate-100 text-sm">
                {data.problems.map((p) => (
                  <li key={p.id} className="flex items-start gap-2 py-2">
                    <XCircle className={`mt-0.5 h-4 w-4 shrink-0 ${p.status === "failed" ? "text-red-600" : "text-slate-400"}`} aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="font-medium text-kc-ink">
                        {p.status === "failed" ? "Failed" : "Device removed"}: {KIND_LABEL[p.kind] || p.kind} · {p.device}
                      </p>
                      <p className="text-xs text-slate-600">
                        {p.person} · {p.school} · {fmt(p.at)}
                        {p.code ? ` · code ${p.code}` : ""}
                      </p>
                      {p.error && <p className="mt-0.5 break-words text-xs text-slate-500">{p.error}</p>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      )}
    </div>
  );
}

function Check({ ok, label }: { ok: boolean; label: string }) {
  return (
    <li className="flex items-start gap-2">
      {ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />}
      <span className="break-all text-slate-700">
        <span className="sr-only">{ok ? "Set: " : "Missing: "}</span>
        {label}
      </span>
    </li>
  );
}

function Breakdown({ rows, empty }: { rows: { label: string; n: number }[]; empty: string }) {
  if (!rows.length) return <p className="mt-2 text-sm text-slate-600">{empty}</p>;
  return (
    <ul className="mt-2 space-y-1 text-sm">
      {rows.map((r) => (
        <li key={r.label} className="flex justify-between gap-3 border-b border-slate-100 py-1 last:border-0">
          <span className="text-slate-700">{r.label}</span>
          <span className="font-medium tabular-nums text-kc-ink">{r.n.toLocaleString("en-GB")}</span>
        </li>
      ))}
    </ul>
  );
}

function CountsTable({ caption, first, rows, empty }: { caption: string; first: string; rows: { key: string; label: string; sub?: string; counts: Counts }[]; empty: string }) {
  if (!rows.length) return <p className="mt-2 text-sm text-slate-600">{empty}</p>;
  const cols = ["accepted", "failed", "removed", "skipped"];
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="w-full min-w-[30rem] text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-slate-200 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
            <th scope="col" className="py-2 pr-3">{first}</th>
            {cols.map((k) => (
              <th key={k} scope="col" className="py-2 px-3 text-right">
                {OUTCOMES.find((o) => o.key === k)?.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-b border-slate-100 last:border-0">
              <th scope="row" className="py-2 pr-3 text-left font-medium text-kc-ink">
                {r.label}
                {r.sub && <span className="block text-xs font-normal text-slate-500">{r.sub}</span>}
              </th>
              {cols.map((k) => (
                <td key={k} className="py-2 px-3 text-right tabular-nums">
                  {n(r.counts[k])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
