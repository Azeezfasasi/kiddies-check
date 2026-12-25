"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Loader2, MessageCircle, X } from "lucide-react";
import toast from "react-hot-toast";
import { btn, inputClass } from "@/components/dashboard-ui";
import { STAFF_CONSENT_METHODS } from "@/utils/whatsapp";

type View = {
  phone: string;
  phoneStatus: "valid" | "invalid" | "missing";
  phoneIssue: string;
  consent: { status: "none" | "granted" | "withdrawn"; active: boolean; reason: string; at: string | null; source: string | null; method: string | null; optedOutByParent: boolean };
};

const SOURCE: Record<string, string> = { registration: "at registration", profile: "in their profile", staff: "recorded by school staff", "stop-reply": "by replying STOP", "start-reply": "by replying START" };
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/**
 * Staff record WhatsApp consent a parent gave them directly (or a request to stop), with how
 * it was given. The parent's number is masked. A parent who turned alerts off themselves can
 * only turn them back on themselves.
 */
export default function WhatsAppConsentModal({ schoolId, parent, onClose }: { schoolId: string; parent: { _id: string; firstName?: string; lastName?: string; email?: string }; onClose: () => void }) {
  const [view, setView] = useState<View | null>(null);
  const [wording, setWording] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState<"granted" | "withdrawn">("granted");
  const [method, setMethod] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const name = [parent.firstName, parent.lastName].filter(Boolean).join(" ") || parent.email || "this parent";

  useEffect(() => {
    fetch(`/api/whatsapp/consent?schoolId=${schoolId}&parentId=${parent._id}`)
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.success) throw new Error(json.message || "The parent's WhatsApp details couldn't be loaded.");
        setView(json.whatsapp);
        setWording(json.wording);
        setStatus(json.whatsapp.consent.active ? "withdrawn" : "granted");
      })
      .catch((e) => setError(e.message));
  }, [schoolId, parent._id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !saving && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [saving, onClose]);

  const blocked = status === "granted" && (view?.consent.optedOutByParent || view?.phoneStatus !== "valid");
  const save = async () => {
    if (saving || blocked) return;
    setSaving(true);
    try {
      const res = await fetch("/api/whatsapp/consent", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ schoolId, parentId: parent._id, status, method, note }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.message || "The consent couldn't be saved.");
      toast.success(status === "granted" ? `WhatsApp alerts turned on for ${name}` : `WhatsApp alerts turned off for ${name}`);
      onClose();
    } catch (e) {
      toast.error((e as Error).message);
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="wa-consent-title">
      <div className="absolute inset-0 bg-kc-ink/50" onClick={() => !saving && onClose()} />
      <div className="relative max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-5 shadow-2xl sm:rounded-2xl sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <h2 id="wa-consent-title" className="flex items-center gap-2 font-display text-xl font-semibold text-kc-ink">
            <MessageCircle className="h-5 w-5 text-emerald-600" aria-hidden="true" /> WhatsApp consent
          </h2>
          <button type="button" onClick={onClose} disabled={saving} className={btn.icon} aria-label="Close">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <p className="mt-1 text-sm text-slate-600">{name}</p>

        {error ? (
          <p className="mt-4 text-sm text-rose-700" role="alert">{error}</p>
        ) : !view ? (
          <p className="mt-4 flex items-center gap-2 text-sm text-slate-500" aria-busy="true">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading…
          </p>
        ) : (
          <div className="mt-4 space-y-4">
            <div className="rounded-xl bg-slate-50 p-3 text-sm">
              <p>
                <span className="font-medium text-kc-ink">Number:</span> {view.phoneStatus === "valid" ? view.phone : view.phoneStatus === "missing" ? "None on file" : `Can't be used (${view.phoneIssue})`}
              </p>
              <p className="mt-1">
                <span className="font-medium text-kc-ink">Status:</span>{" "}
                {view.consent.active ? (
                  <span className="inline-flex items-center gap-1 text-emerald-700">
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> On{view.consent.at ? ` since ${fmtDate(view.consent.at)}` : ""}{view.consent.source ? `, ${SOURCE[view.consent.source] || view.consent.source}` : ""}
                  </span>
                ) : view.consent.status === "withdrawn" ? (
                  `Off${view.consent.source ? `, ${SOURCE[view.consent.source] || view.consent.source}` : ""}`
                ) : view.consent.status === "granted" ? (
                  `Paused: ${view.consent.reason}`
                ) : (
                  "No consent recorded"
                )}
              </p>
            </div>

            <fieldset>
              <legend className="text-sm font-medium text-kc-ink">What did the parent tell you?</legend>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {(["granted", "withdrawn"] as const).map((s) => (
                  <label key={s} className={`flex cursor-pointer items-center gap-2 rounded-xl border p-3 text-sm ${status === s ? "border-kc-navy bg-kc-sky/40" : "border-slate-200"}`}>
                    <input type="radio" name="wa-status" checked={status === s} onChange={() => setStatus(s)} className="accent-[#1e3a8a]" />
                    {s === "granted" ? "They want WhatsApp alerts" : "They want them stopped"}
                  </label>
                ))}
              </div>
            </fieldset>

            {status === "granted" && (
              <div className="rounded-xl border border-slate-200 p-3 text-sm text-slate-700">
                <p className="font-medium text-kc-ink">Only record this if the parent agreed to:</p>
                <p className="mt-1 italic">&ldquo;{wording}&rdquo;</p>
              </div>
            )}
            {status === "granted" && view.consent.optedOutByParent && (
              <p className="text-sm text-amber-800" role="alert">This parent turned WhatsApp alerts off themselves, so only they can turn them back on, from their profile.</p>
            )}
            {status === "granted" && !view.consent.optedOutByParent && view.phoneStatus !== "valid" && (
              <p className="text-sm text-amber-800" role="alert">The parent needs a valid mobile number in their profile first.</p>
            )}

            <div>
              <label htmlFor="wa-method" className="text-sm font-medium text-kc-ink">How did they tell you?</label>
              <select id="wa-method" value={method} onChange={(e) => setMethod(e.target.value)} className={`${inputClass} mt-1`}>
                <option value="">Choose…</option>
                {STAFF_CONSENT_METHODS.map((m) => (
                  <option key={m.key} value={m.key}>{m.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="wa-note" className="text-sm font-medium text-kc-ink">Note {method === "other" ? "(required)" : "(optional)"}</label>
              <textarea id="wa-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} rows={2} className={`${inputClass} mt-1`} placeholder="e.g. Signed form kept in the office file" />
            </div>

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" onClick={onClose} disabled={saving} className={btn.secondary}>Cancel</button>
              <button type="button" onClick={save} disabled={saving || blocked || !method || (method === "other" && !note.trim())} className={btn.primary}>
                {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Save
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
