"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { BellRing, Loader2, X } from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "@/context/AuthContext";
import { promptSnoozed } from "@/utils/push";
import { permissionState, pushSupport, refreshSubscription, SNOOZE_KEY, turnedOnHere, turnOn, turnOnProblem, type PushSupport } from "@/utils/pushClient";
import { BlockedHelp, HomeScreenSteps, pushBenefit } from "./PushHelp";

/**
 * Our own card that offers phone notifications. The browser's question is never asked when a page
 * loads: only after the person taps "Turn on notifications". "Not now" hides it for 14 days.
 * Also refreshes this device's subscription each time the app opens.
 */
export default function PushPrompt() {
  const { user } = useAuth();
  const pathname = usePathname();
  const userId = user?._id ? String(user._id) : "";
  const [state, setState] = useState<{ support: PushSupport; permission: string; on: boolean; snoozed: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    if (!userId) return;
    setState({
      support: pushSupport(),
      permission: permissionState(),
      on: turnedOnHere(userId),
      snoozed: promptSnoozed(Number(localStorage.getItem(SNOOZE_KEY)) || null),
    });
    refreshSubscription(userId);
  }, [userId]);

  if (!state || !userId || pathname?.startsWith("/dashboard/my-profile")) return null;
  const pushOff = (user as { push?: { enabled?: boolean } } | null)?.push?.enabled === false;
  const offer = state.support === "supported" && !state.on && state.permission !== "denied";
  const iosSteps = state.support === "ios-needs-home-screen";
  if (pushOff || state.snoozed || (!offer && !iosSteps && !blocked)) return null;

  const snooze = () => {
    localStorage.setItem(SNOOZE_KEY, String(Date.now()));
    setState((s) => (s ? { ...s, snoozed: true } : s));
  };
  const enable = async () => {
    setBusy(true);
    const r = await turnOn(userId);
    setBusy(false);
    if (r.ok) {
      toast.success("Notifications are on for this device");
      setState((s) => (s ? { ...s, on: true, permission: "granted" } : s));
      return;
    }
    if (r.reason === "denied") {
      setBlocked(true);
      setState((s) => (s ? { ...s, permission: "denied" } : s));
    } else if (r.reason === "dismissed") toast("No problem. You can turn notifications on any time in your profile.");
    else toast.error(turnOnProblem(r) || "Notifications couldn't be turned on here.", { duration: 8000 });
  };

  return (
    <section aria-labelledby="push-offer-title" className="mb-4 rounded-2xl border border-kc-sky bg-white p-4 shadow-sm sm:p-5">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-kc-sky text-kc-navy">
          <BellRing className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="push-offer-title" className="font-semibold text-kc-ink">
            {blocked ? "Notifications are blocked" : iosSteps ? "Get notifications on your iPhone" : "Turn on phone notifications?"}
          </h2>
          {blocked ? (
            <BlockedHelp />
          ) : iosSteps ? (
            <>
              <p className="mt-1 text-sm text-slate-600">{pushBenefit(user?.role)} On iPhone and iPad, first add Kiddies Check to your Home Screen:</p>
              <HomeScreenSteps />
            </>
          ) : (
            <p className="mt-1 text-sm text-slate-600">{pushBenefit(user?.role)} You choose which ones in your profile.</p>
          )}
          {offer && !blocked && (
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={enable} disabled={busy} className="inline-flex items-center gap-2 rounded-xl bg-kc-navy px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
                {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Turn on notifications
              </button>
              <button type="button" onClick={snooze} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                Not now
              </button>
            </div>
          )}
        </div>
        {(iosSteps || blocked) && (
          <button type="button" onClick={snooze} aria-label="Not now" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">
            <X className="h-5 w-5" />
          </button>
        )}
      </div>
    </section>
  );
}
