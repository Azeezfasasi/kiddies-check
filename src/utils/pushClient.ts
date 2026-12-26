"use client";

/**
 * Phone notifications in the browser: whether this device can get them, turning them on (only
 * after the person taps the button), keeping the subscription fresh, and removing it on logout.
 */

export type PushSupport =
  | "supported"
  | "ios-needs-home-screen" // iPhone/iPad in Safari: only works once added to the Home Screen
  | "ios-too-old" // before iOS 16.4
  | "not-set-up" // our keys aren't configured on this site
  | "unsupported";

const PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "";
const onKey = (userId: string) => `kc_push_on:${userId}`;
export const SNOOZE_KEY = "kc_push_prompt_snoozed";

export const isIos = () =>
  typeof navigator !== "undefined" && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

/** iOS version from the user agent, e.g. 16.4 (null if not iOS or unknown). */
export function iosVersion() {
  if (!isIos()) return null;
  const m = navigator.userAgent.match(/OS (\d+)[_.](\d+)/);
  return m ? Number(m[1]) + Number(m[2]) / 100 : null;
}

/** Opened from the Home Screen (installed app), not a browser tab. */
export const isStandalone = () =>
  typeof window !== "undefined" &&
  (window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);

export function pushSupport(): PushSupport {
  if (typeof window === "undefined") return "unsupported";
  const v = iosVersion();
  if (isIos()) {
    if (v !== null && v < 16.04) return "ios-too-old";
    if (!isStandalone()) return "ios-needs-home-screen";
  }
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
  if (!PUBLIC_KEY) return "not-set-up";
  return "supported";
}

export const permissionState = (): NotificationPermission | "unsupported" =>
  typeof window !== "undefined" && "Notification" in window ? Notification.permission : "unsupported";

function keyBytes(base64: string) {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/** The service worker, if it's running (it isn't in development, or before it first installs). */
async function worker(timeoutMs = 8000) {
  if (!("serviceWorker" in navigator)) return null;
  return Promise.race([navigator.serviceWorker.ready, new Promise<null>((r) => setTimeout(() => r(null), timeoutMs))]);
}

export async function currentSubscription() {
  const reg = await worker(3000);
  return reg ? reg.pushManager.getSubscription() : null;
}

async function save(sub: PushSubscription, oldEndpoint?: string) {
  const res = await fetch("/api/push/subscription", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ subscription: sub.toJSON(), ...(oldEndpoint ? { oldEndpoint } : {}) }),
  });
  return res.ok;
}

export type TurnOnResult = { ok: boolean; reason?: "denied" | "dismissed" | "unsupported" | "no-worker" | "failed" };

/**
 * Turns notifications on for this device. Call only from the person's tap: the browser's own
 * question is asked first, straight away (Safari only allows it during a tap).
 */
export async function turnOn(userId: string): Promise<TurnOnResult> {
  if (pushSupport() !== "supported") return { ok: false, reason: "unsupported" };
  let permission: NotificationPermission;
  try {
    permission = await Notification.requestPermission();
  } catch {
    return { ok: false, reason: "failed" };
  }
  if (permission === "denied") return { ok: false, reason: "denied" };
  if (permission !== "granted") return { ok: false, reason: "dismissed" };
  const reg = await worker();
  if (!reg) return { ok: false, reason: "no-worker" };
  try {
    const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(PUBLIC_KEY) }));
    if (!(await save(sub))) return { ok: false, reason: "failed" };
    localStorage.setItem(onKey(userId), "1");
    return { ok: true };
  } catch {
    return { ok: false, reason: "failed" };
  }
}

/** Turns notifications off for this device only. */
export async function turnOffHere(userId: string) {
  localStorage.removeItem(onKey(userId));
  const sub = await currentSubscription();
  if (!sub) return;
  await fetch("/api/push/subscription", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => {});
  await sub.unsubscribe().catch(() => {});
}

export const turnedOnHere = (userId: string) => !!userId && typeof localStorage !== "undefined" && localStorage.getItem(onKey(userId)) === "1";

/**
 * When the app opens: if this person turned notifications on here and permission is still granted,
 * make sure the server has this browser's current subscription (the browser can change it).
 */
export async function refreshSubscription(userId: string) {
  if (!turnedOnHere(userId) || pushSupport() !== "supported" || permissionState() !== "granted") return;
  const reg = await worker();
  if (!reg) return;
  try {
    const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(PUBLIC_KEY) }));
    await save(sub);
  } catch {
    /* tried again next time the app opens */
  }
}

/**
 * On logout: this browser stops getting the person's notifications. Uses the login token from
 * before it's cleared; the browser subscription is removed either way, so the push service
 * reports it gone and the server deletes it even if this request can't get through.
 */
export async function removeThisDevice(token: string | null, userId: string | null) {
  try {
    if (userId) localStorage.removeItem(onKey(userId));
    const sub = await currentSubscription();
    if (!sub) return;
    if (token) {
      await fetch("/api/push/subscription", {
        method: "DELETE",
        keepalive: true,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ endpoint: sub.endpoint }),
      }).catch(() => {});
    }
    await sub.unsubscribe().catch(() => {});
  } catch {
    /* nothing to remove */
  }
}
