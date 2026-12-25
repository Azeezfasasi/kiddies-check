"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, ExternalLink, Loader2, MessageCircle } from "lucide-react";
import toast from "react-hot-toast";
import { btn } from "@/components/dashboard-ui";
import { WHATSAPP_ALERTS, type WhatsAppAlertKey } from "@/utils/whatsapp";

type View = {
  phone: string;
  phoneStatus: "valid" | "invalid" | "missing";
  phoneIssue: string;
  consent: { status: "none" | "granted" | "withdrawn"; active: boolean; reason: string; at: string | null; source: string | null };
  alerts: Record<WhatsAppAlertKey, boolean>;
};

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/**
 * A parent's WhatsApp alerts in their profile: turn them on (an unticked box with the exact
 * wording), choose which alerts, or turn them off at any time. `refreshKey` reloads it after
 * the profile (and so perhaps the phone number) is saved.
 */
export default function WhatsAppPreferences({ refreshKey = 0 }: { refreshKey?: number }) {
  const [view, setView] = useState<View | null>(null);
  const [wording, setWording] = useState("");
  const [error, setError] = useState("");
  const [agree, setAgree] = useState(false);
  const [saving, setSaving] = useState<string>("");
  const [chat, setChat] = useState<{ number: string; link: string } | null>(null);
  const [freeMode, setFreeMode] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try {
      const res = await fetch("/api/whatsapp/me");
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.message || "Your WhatsApp settings couldn't be loaded.");
      setView(json.whatsapp);
      setWording(json.wording);
      setChat(json.chat || null);
      setFreeMode(!!json.freeMode);
      setAgree(false);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const save = async (what: string, body: object, done: string) => {
    if (saving) return;
    setSaving(what);
    try {
      const res = await fetch("/api/whatsapp/me", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.message || "Your WhatsApp settings couldn't be saved.");
      setView(json.whatsapp);
      setAgree(false);
      toast.success(done);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving("");
    }
  };

  return (
    <section aria-labelledby="wa-title" className="mt-8 rounded-lg bg-white p-5 shadow-md sm:p-8">
      <h2 id="wa-title" className="flex items-center gap-2 text-lg font-semibold text-gray-900">
        <MessageCircle className="h-5 w-5 text-emerald-600" aria-hidden="true" /> WhatsApp alerts
      </h2>
      <p className="mt-1 text-sm text-gray-600">
        {freeMode
          ? "Message Kiddies Check on WhatsApp any time to check your child's attendance today, school fees, new results and the school's contact details. Alerts still come by email and in your inbox."
          : "Absence alerts, fee reminders and results on WhatsApp, from Kiddies Check on behalf of your child's school. Email and your inbox carry on as before."}
      </p>

      {error ? (
        <p className="mt-4 text-sm text-red-700" role="alert">
          {error}{" "}
          <button type="button" onClick={load} className="font-semibold underline">
            Try again
          </button>
        </p>
      ) : !view ? (
        <p className="mt-4 flex items-center gap-2 text-sm text-gray-500" aria-busy="true">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading…
        </p>
      ) : (
        <div className="mt-5 space-y-5">
          <div className="rounded-lg border border-gray-200 p-4 text-sm">
            <p className="font-medium text-gray-900">WhatsApp number</p>
            {view.phoneStatus === "valid" ? (
              <p className="mt-0.5 text-gray-700">{view.phone}</p>
            ) : (
              <p className="mt-1 flex items-start gap-1.5 text-amber-800">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                {view.phoneStatus === "missing" ? "Add your mobile number in Profile Details above." : `Your phone number can't be used for WhatsApp: ${view.phoneIssue}. Correct it in Profile Details above.`}
              </p>
            )}
            <p className="mt-1 text-xs text-gray-500">This is the phone number in your profile. Change it there.</p>
          </div>

          {view.consent.active ? (
            <div className="space-y-4">
              <p className="flex items-start gap-2 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800" role="status">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  WhatsApp is on{view.consent.at ? ` (since ${fmtDate(view.consent.at)})` : ""}. Reply STOP to any message, or use the button below, to turn it off.
                </span>
              </p>
              {chat && (
                <div className="rounded-lg border border-emerald-200 p-4 text-sm">
                  <a href={chat.link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-xl bg-[#128C4A] px-4 py-2.5 font-semibold text-white hover:bg-[#0f7a40]">
                    <MessageCircle className="h-4 w-4" aria-hidden="true" /> Get updates on WhatsApp <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="sr-only">(opens WhatsApp)</span>
                  </a>
                  <p className="mt-2 text-gray-600">
                    Opens a chat with Kiddies Check ({chat.number}) with &ldquo;Hi&rdquo; typed for you. Send it from {view.phone || "your profile number"} to get a menu: attendance, fees, results and contact.
                  </p>
                </div>
              )}
              <fieldset>
                <legend className="text-sm font-medium text-gray-900">Which alerts do you want?</legend>
                {freeMode && <p className="mt-0.5 text-xs text-gray-500">For now these come by email and in your inbox. Your choices are kept for when alerts are sent on WhatsApp.</p>}
                <div className="mt-2 space-y-2">
                  {WHATSAPP_ALERTS.map((a) => (
                    <label key={a.key} className="flex cursor-pointer items-start gap-3 rounded-lg border border-gray-200 p-3">
                      <input
                        type="checkbox"
                        checked={view.alerts[a.key]}
                        disabled={!!saving}
                        onChange={(e) => save(`alert-${a.key}`, { alerts: { [a.key]: e.target.checked } }, `${a.label} ${e.target.checked ? "on" : "off"}`)}
                        className="mt-0.5 h-5 w-5 shrink-0 rounded accent-[#1e3a8a]"
                      />
                      <span className="text-sm">
                        <span className="font-medium text-gray-900">{a.label}</span>
                        <span className="block text-gray-600">{a.description}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <button type="button" onClick={() => save("off", { consent: false }, "WhatsApp turned off")} disabled={!!saving} className={btn.secondary}>
                {saving === "off" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Turn off WhatsApp
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {view.consent.status === "granted" && view.consent.reason && <p className="text-sm text-amber-800">{view.consent.reason}, so alerts are paused. Agree again to use your current number.</p>}
              {view.consent.status === "withdrawn" && <p className="text-sm text-gray-600">WhatsApp alerts are off.</p>}
              <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-gray-200 p-4">
                <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} disabled={view.phoneStatus !== "valid"} className="mt-0.5 h-5 w-5 shrink-0 rounded accent-[#1e3a8a]" />
                <span className="text-sm text-gray-700">{wording}</span>
              </label>
              {chat && <p className="text-sm text-gray-600">Turn WhatsApp on to message Kiddies Check about your child&apos;s attendance, fees and results.</p>}
              <button type="button" onClick={() => save("on", { consent: true }, "WhatsApp turned on")} disabled={!agree || !!saving || view.phoneStatus !== "valid"} className={btn.primary}>
                {saving === "on" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Turn on WhatsApp
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
