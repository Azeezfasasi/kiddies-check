// Relative, so the tests (plain Node) can load this file too
import { classifyExpoResult, expoMessage, type PushPayload } from "../../../../utils/push";
import type { PushConfig } from "./config";

/**
 * Hands one notification to the browser's push service (Google, Apple, Mozilla...).
 *   accepted: the push service took it (not "delivered": we can't know that)
 *   gone:     404/410, the subscription no longer exists and must be deleted
 *   retry:    429/5xx or no connection, try again later
 *   failed:   anything else (e.g. a bad request), don't retry
 */
export type PushTarget = {
  endpoint: string;
  keys?: { p256dh: string; auth: string };
  /** "app": the KiddiesCheck phone app, and the endpoint is its Expo push token. Missing means a browser. */
  type?: "web" | "app";
};
export type PushResult =
  | { outcome: "accepted"; statusCode: number }
  | { outcome: "gone" | "retry" | "failed" | "config"; statusCode?: number; message: string };

export type PushProvider = (target: PushTarget, payload: PushPayload, opts: { ttlSeconds: number; urgency: "high" | "normal" | "low" }) => Promise<PushResult>;

export function classifyStatus(statusCode: number | undefined, message: string): PushResult {
  if (statusCode && statusCode >= 200 && statusCode < 300) return { outcome: "accepted", statusCode };
  if (statusCode === 404 || statusCode === 410) return { outcome: "gone", statusCode, message: "The device's subscription has expired or been removed" };
  if (!statusCode || statusCode === 429 || statusCode >= 500) return { outcome: "retry", statusCode, message: message || "The push service couldn't take it right now" };
  if (statusCode === 401 || statusCode === 403) return { outcome: "config", statusCode, message: "The push service refused our keys (check the VAPID keys)" };
  return { outcome: "failed", statusCode, message: message || `Refused (${statusCode})` };
}

/** The real thing: standard Web Push with our VAPID keys. */
export function createWebPushProvider(cfg: PushConfig): PushProvider {
  return async (target, payload, opts) => {
    if (!cfg.ready) return { outcome: "config", message: "Phone notifications aren't set up yet (VAPID keys missing)" };
    if (!target.keys) return { outcome: "failed", message: "This browser device has no keys" };
    const webpush = (await import("web-push")).default;
    try {
      const res = await webpush.sendNotification({ endpoint: target.endpoint, keys: target.keys }, JSON.stringify(payload), {
        TTL: Math.max(0, Math.floor(opts.ttlSeconds)),
        urgency: opts.urgency,
        vapidDetails: { subject: cfg.subject, publicKey: cfg.publicKey, privateKey: process.env.VAPID_PRIVATE_KEY || "" },
        timeout: 10_000,
      });
      return classifyStatus(res.statusCode, "");
    } catch (error) {
      const e = error as { statusCode?: number; body?: string; message?: string };
      // Never log the request: it carries the device's keys. The status and a short reason are enough.
      return classifyStatus(e.statusCode, String(e.body || e.message || "").slice(0, 200));
    }
  };
}

/**
 * The phone app: Expo's push service passes it on to Google (FCM) or Apple (APNs), using the keys
 * uploaded to Expo. EXPO_ACCESS_TOKEN (secret, optional) is needed only if "enhanced push security"
 * is switched on in Expo. Doesn't need the VAPID keys.
 */
export const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
export function createExpoProvider(fetchImpl: typeof fetch = fetch): PushProvider {
  return async (target, payload, opts) => {
    const headers: Record<string, string> = { Accept: "application/json", "Content-Type": "application/json" };
    if (process.env.EXPO_ACCESS_TOKEN) headers.Authorization = `Bearer ${process.env.EXPO_ACCESS_TOKEN}`;
    try {
      const res = await fetchImpl(EXPO_PUSH_URL, { method: "POST", headers, body: JSON.stringify(expoMessage(target.endpoint, payload, opts)), signal: AbortSignal.timeout(10_000) });
      const body = await res.json().catch(() => null);
      return classifyExpoResult(res.status, body);
    } catch (error) {
      // No connection or timed out. Never log the token: it works like a password for that phone.
      return classifyExpoResult(undefined, { errors: [{ message: String((error as Error)?.message || "").slice(0, 200) }] });
    }
  };
}

/** Browsers go to web push, the phone app to Expo. */
export function createRoutingProvider(web: PushProvider, app: PushProvider): PushProvider {
  return (target, payload, opts) => (target.type === "app" ? app : web)(target, payload, opts);
}

/**
 * For local testing: records instead of sending. The endpoint decides the answer, so tests can
 * act out each case: ".../gone" 410, ".../missing" 404, ".../busy" 503, ".../bad" 400, else accepted.
 * App tokens do the same with a dash: "ExponentPushToken[qa-gone]".
 */
export const mockSent: { endpoint: string; payload: PushPayload; ttlSeconds: number; type: "web" | "app" }[] = [];
export function createMockProvider(): PushProvider {
  return async (target, payload, opts) => {
    const type = target.type === "app" ? "app" : "web";
    mockSent.push({ endpoint: target.endpoint, payload, ttlSeconds: opts.ttlSeconds, type });
    if (mockSent.length > 500) mockSent.shift();
    // "ExponentPushToken[qa-gone]" acts like ".../gone"
    const e = type === "app" ? target.endpoint.replace(/\]$/, "").replace(/-(\w+)$/, "/$1") : target.endpoint;
    if (e.endsWith("/gone")) return type === "app" ? classifyExpoResult(200, { data: { status: "error", details: { error: "DeviceNotRegistered" } } }) : classifyStatus(410, "");
    if (e.endsWith("/missing")) return classifyStatus(404, "");
    if (e.endsWith("/busy")) return classifyStatus(503, "Service unavailable");
    if (e.endsWith("/bad")) return classifyStatus(400, "Bad request");
    return classifyStatus(201, "");
  };
}
