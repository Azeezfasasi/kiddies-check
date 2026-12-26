"use client";

import { useCallback, useEffect, useState } from "react";
import { BellRing, Loader2, Send, Smartphone, Trash2 } from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "@/context/AuthContext";
import { currentSubscription, permissionState, pushSupport, turnedOnHere, turnOffHere, turnOn, turnOnProblem, type PushSupport } from "@/utils/pushClient";
import { BlockedHelp, HomeScreenSteps, pushBenefit } from "./PushHelp";

type Settings = { enabled: boolean; alerts: { key: string; label: string; help: string; on: boolean }[]; ready: boolean; testMode: boolean; onTestList: boolean; schoolLevel?: "on" | "read-only" | "off" };
type Device = { id: string; label: string; lastSeenAt?: string; addedAt?: string; current: boolean };

/** The school the person has open (for that school's "Push notifications" switch). */
const activeSchool = () => {
  const id = typeof window === "undefined" ? "" : localStorage.getItem("activeSchoolId") || localStorage.getItem("schoolId") || "";
  return /^[a-f0-9]{24}$/i.test(id) ? id : "";
};

/** Profile: phone notifications on/off, a choice per alert type, devices with Remove, and "Send me a test". */
export default function PushSettings() {
  const { user } = useAuth();
  const userId = user?._id ? String(user._id) : "";
  const [settings, setSettings] = useState<Settings | null>(null);
  const [devices, setDevices] = useState<Device[]>([]);
  const [here, setHere] = useState<{ support: PushSupport; permission: string; on: boolean }>({ support: "unsupported", permission: "default", on: false });
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const sub = await currentSubscription().catch(() => null);
      const [s, d] = await Promise.all([
        fetch(`/api/push/settings${activeSchool() ? `?schoolId=${encodeURIComponent(activeSchool())}` : ""}`).then((r) => r.json()),
        fetch(`/api/push/devices${sub ? `?endpoint=${encodeURIComponent(sub.endpoint)}` : ""}`).then((r) => r.json()),
      ]);
      if (!s.success) throw new Error(s.message);
      setSettings(s);
      setDevices(d.devices || []);
      setHere({ support: pushSupport(), permission: permissionState(), on: turnedOnHere(userId) && !!sub });
    } catch {
      setError("Notification settings couldn't be loaded.");
    }
  }, [userId]);

  useEffect(() => {
    if (userId) load();
  }, [userId, load]);

  const save = async (patch: { enabled?: boolean; alerts?: Record<string, boolean> }) => {
    const before = settings;
    setSettings((s) => (s ? { ...s, ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}), alerts: s.alerts.map((a) => (patch.alerts && a.key in patch.alerts ? { ...a, on: patch.alerts[a.key] } : a)) } : s));
    const res = await fetch("/api/push/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) }).catch(() => null);
    if (!res?.ok) {
      setSettings(before);
      toast.error("That change couldn't be saved");
    }
  };

  const enableHere = async () => {
    setBusy("on");
    const r = await turnOn(userId);
    setBusy("");
    if (r.ok) toast.success("Notifications are on for this device");
    else if (r.reason === "dismissed") toast("Notifications weren't turned on.");
    else if (r.reason !== "denied") toast.error(turnOnProblem(r) || "Notifications couldn't be turned on here.", { duration: 8000 });
    load();
  };
  const disableHere = async () => {
    setBusy("off");
    await turnOffHere(userId);
    setBusy("");
    toast.success("This device won't get notifications any more");
    load();
  };
  const remove = async (d: Device) => {
    setBusy(`rm-${d.id}`);
    const res = await fetch(`/api/push/devices/${d.id}`, { method: "DELETE" }).catch(() => null);
    if (d.current) await turnOffHere(userId);
    setBusy("");
    if (res?.ok) toast.success(`${d.label} removed`);
    else toast.error("The device couldn't be removed");
    load();
  };
  const test = async () => {
    setBusy("test");
    const res = await fetch("/api/push/test", { method: "POST" }).catch(() => null);
    const body = await res?.json().catch(() => ({}));
    setBusy("");
    if (res?.ok) toast.success(body.accepted ? `Test sent to ${body.accepted} device${body.accepted === 1 ? "" : "s"}. It should arrive in a few seconds.` : "The test couldn't be sent to your devices.");
    else toast.error(body?.message || "The test couldn't be sent");
    load();
  };

  return (
    <section aria-labelledby="push-title" className="mt-8 rounded-lg bg-white p-5 shadow-md sm:p-8">
      <h2 id="push-title" className="flex items-center gap-2 text-lg font-semibold text-gray-900">
        <BellRing className="h-5 w-5 text-kc-navy" aria-hidden="true" /> Phone notifications
      </h2>
      <p className="mt-1 text-sm text-gray-600">{pushBenefit(user?.role)} Emails keep coming as before.</p>

      {error ? (
        <p className="mt-4 text-sm text-red-700" role="alert">
          {error}{" "}
          <button type="button" onClick={load} className="font-semibold underline">
            Try again
          </button>
        </p>
      ) : !settings ? (
        <p className="mt-4 flex items-center gap-2 text-sm text-gray-500" aria-busy="true">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading…
        </p>
      ) : (
        <div className="mt-5 space-y-6">
          {settings.schoolLevel === "off" && (
            <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Your school has turned phone notifications off for now. You&rsquo;ll still get emails and messages as usual.</p>
          )}
          {settings.schoolLevel === "read-only" && (
            <p className="rounded-lg bg-sky-50 p-3 text-sm text-sky-900">Your school shows notifications under the bell only for now, so none will come to your phone yet.</p>
          )}
          {settings.testMode && !settings.onTestList && (
            <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Phone notifications are being tested with a few accounts first, so yours won&rsquo;t arrive yet.</p>
          )}

          {/* This device */}
          <div className="rounded-lg border border-gray-200 p-4 text-sm">
            <p className="font-medium text-gray-900">This device</p>
            {here.support === "ios-needs-home-screen" ? (
              <>
                <p className="mt-1 text-gray-700">On iPhone and iPad, notifications work in the app opened from your Home Screen.</p>
                <HomeScreenSteps />
              </>
            ) : here.support === "ios-too-old" ? (
              <p className="mt-1 text-gray-700">This iPhone or iPad needs iOS 16.4 or later for notifications. You&rsquo;ll still get emails.</p>
            ) : here.support === "not-set-up" ? (
              <p className="mt-1 text-gray-700">Phone notifications aren&rsquo;t available on this site yet. You&rsquo;ll still get emails.</p>
            ) : here.support === "unsupported" ? (
              <p className="mt-1 text-gray-700">This browser can&rsquo;t show notifications. You&rsquo;ll still get emails.</p>
            ) : here.permission === "denied" ? (
              <BlockedHelp />
            ) : here.on ? (
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <span className="rounded-full bg-emerald-50 px-3 py-1 font-medium text-emerald-700">On for this device</span>
                <button type="button" onClick={disableHere} disabled={!!busy} className="font-semibold text-slate-700 underline disabled:opacity-60">
                  Turn off on this device
                </button>
              </div>
            ) : (
              <button type="button" onClick={enableHere} disabled={!!busy} className="mt-2 inline-flex items-center gap-2 rounded-xl bg-kc-navy px-4 py-2 font-semibold text-white disabled:opacity-60">
                {busy === "on" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Turn on notifications
              </button>
            )}
          </div>

          {/* What to get */}
          <div>
            <label className="flex items-center justify-between gap-4 rounded-lg border border-gray-200 p-4">
              <span>
                <span className="block font-medium text-gray-900">Phone notifications</span>
                <span className="block text-sm text-gray-500">Turn off to stop them on all your devices. They still show under the bell.</span>
              </span>
              <input type="checkbox" className="h-5 w-5 accent-kc-navy" checked={settings.enabled} onChange={(e) => save({ enabled: e.target.checked })} />
            </label>
            <fieldset className="mt-3 space-y-2" disabled={!settings.enabled}>
              <legend className="mb-1 text-sm font-medium text-gray-700">Send me</legend>
              {settings.alerts.map((a) => (
                <label key={a.key} className={`flex items-start gap-3 rounded-lg px-2 py-1.5 ${settings.enabled ? "" : "opacity-50"}`}>
                  <input type="checkbox" className="mt-0.5 h-4 w-4 accent-kc-navy" checked={a.on} onChange={(e) => save({ alerts: { [a.key]: e.target.checked } })} />
                  <span>
                    <span className="block text-sm font-medium text-gray-900">{a.label}</span>
                    <span className="block text-xs text-gray-500">{a.help}</span>
                  </span>
                </label>
              ))}
            </fieldset>
          </div>

          {/* Devices */}
          <div>
            <h3 className="text-sm font-medium text-gray-700">Your devices</h3>
            {devices.length === 0 ? (
              <p className="mt-1 text-sm text-gray-500">No devices yet. Turn notifications on above, on each phone or computer you use.</p>
            ) : (
              <ul className="mt-2 divide-y divide-gray-100 rounded-lg border border-gray-200">
                {devices.map((d) => (
                  <li key={d.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                    <Smartphone className="h-4 w-4 shrink-0 text-gray-400" aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-gray-900">
                        {d.label}
                        {d.current && <span className="ml-2 rounded-full bg-kc-sky px-2 py-0.5 text-xs font-medium text-kc-navy">This device</span>}
                      </span>
                      {d.lastSeenAt && <span className="block text-xs text-gray-500">Last used {new Date(d.lastSeenAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</span>}
                    </span>
                    <button type="button" onClick={() => remove(d)} disabled={!!busy} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60">
                      {busy === `rm-${d.id}` ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Trash2 className="h-4 w-4" aria-hidden="true" />} Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {devices.length > 0 && (
              <button type="button" onClick={test} disabled={!!busy} className="mt-3 inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">
                {busy === "test" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Send className="h-4 w-4" aria-hidden="true" />} Send me a test
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
