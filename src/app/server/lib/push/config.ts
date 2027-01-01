import mongoose from "mongoose";
import { parseTestEmails, pushMode } from "@/utils/push";

/**
 * Phone notification (web push) settings, from environment variables. The private key is read
 * only where it's used and is never returned, logged or sent to a page: this file only reports
 * whether it's set.
 *
 *   NEXT_PUBLIC_VAPID_PUBLIC_KEY  public: the browser needs it to subscribe
 *   VAPID_PRIVATE_KEY             secret: signs each push (use different keys for demo and live)
 *   VAPID_SUBJECT                 contact for the push services, e.g. mailto:info@kiddiescheck.org
 *   PUSH_MODE                     "live" to notify anyone (production only); otherwise test mode
 *   PUSH_TEST_EMAILS              comma-separated accounts that get notifications in test mode
 *   PUSH_PROVIDER                 "mock" to record pushes without sending (local testing only)
 *   EXPO_ACCESS_TOKEN             secret, optional: for the phone app, only if Expo's "enhanced push
 *                                 security" is on. Only whether it's set is reported here.
 */

export function isProduction() {
  return process.env.VERCEL_ENV ? process.env.VERCEL_ENV === "production" : process.env.NODE_ENV === "production";
}

export function pushConfig() {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "";
  const subject = process.env.VAPID_SUBJECT || "";
  return {
    publicKey,
    subject,
    hasPrivateKey: !!process.env.VAPID_PRIVATE_KEY,
    hasExpoAccessToken: !!process.env.EXPO_ACCESS_TOKEN,
    ready: !!publicKey && !!process.env.VAPID_PRIVATE_KEY && /^(mailto:|https:\/\/)/.test(subject),
    // The demo database always uses test mode, whatever PUSH_MODE says
    mode: pushMode({ requested: process.env.PUSH_MODE, production: isProduction(), dbName: mongoose.connection?.name || null }),
    liveRequestedOutsideProduction: process.env.PUSH_MODE === "live" && !isProduction(),
    testEmails: parseTestEmails(process.env.PUSH_TEST_EMAILS),
    // Never in the live deployment
    provider: process.env.PUSH_PROVIDER === "mock" && process.env.VERCEL_ENV !== "production" ? ("mock" as const) : ("web-push" as const),
  };
}
export type PushConfig = ReturnType<typeof pushConfig>;
