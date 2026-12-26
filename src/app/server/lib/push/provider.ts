import type { PushPayload } from "@/utils/push";
import type { PushConfig } from "./config";

/**
 * Hands one notification to the browser's push service (Google, Apple, Mozilla...).
 *   accepted: the push service took it (not "delivered": we can't know that)
 *   gone:     404/410, the subscription no longer exists and must be deleted
 *   retry:    429/5xx or no connection, try again later
 *   failed:   anything else (e.g. a bad request), don't retry
 */
export type PushTarget = { endpoint: string; keys: { p256dh: string; auth: string } };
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
    const webpush = (await import("web-push")).default;
    try {
      const res = await webpush.sendNotification(target, JSON.stringify(payload), {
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
 * For local testing: records instead of sending. The endpoint decides the answer, so tests can
 * act out each case: ".../gone" 410, ".../missing" 404, ".../busy" 503, ".../bad" 400, else accepted.
 */
export const mockSent: { endpoint: string; payload: PushPayload; ttlSeconds: number }[] = [];
export function createMockProvider(): PushProvider {
  return async (target, payload, opts) => {
    mockSent.push({ endpoint: target.endpoint, payload, ttlSeconds: opts.ttlSeconds });
    if (mockSent.length > 500) mockSent.shift();
    const e = target.endpoint;
    if (e.endsWith("/gone")) return classifyStatus(410, "");
    if (e.endsWith("/missing")) return classifyStatus(404, "");
    if (e.endsWith("/busy")) return classifyStatus(503, "Service unavailable");
    if (e.endsWith("/bad")) return classifyStatus(400, "Bad request");
    return classifyStatus(201, "");
  };
}
