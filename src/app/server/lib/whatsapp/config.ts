import { parseTestNumbers } from "../../../../utils/whatsappDelivery";

/**
 * WhatsApp settings from server-only environment variables. The access token, app secret and
 * webhook verify token are read where they are used and never returned, logged or sent to a page:
 * this file only reports whether they are set.
 *
 *   WHATSAPP_ACCESS_TOKEN          secret: Meta token for the Cloud API
 *   META_APP_SECRET                secret: checks webhook signatures
 *   WHATSAPP_WEBHOOK_VERIFY_TOKEN  secret: Meta's webhook set-up check
 *   WHATSAPP_PHONE_NUMBER_ID       the sending number's id in Meta
 *   WHATSAPP_BUSINESS_ACCOUNT_ID   the WhatsApp Business Account id
 *   WHATSAPP_GRAPH_VERSION         Graph API version (default below)
 *   WHATSAPP_MODE                  "live" to message any consenting parent (production only); otherwise test mode
 *   WHATSAPP_TEST_NUMBERS          comma-separated approved test numbers, e.g. +2348012345678
 *   WHATSAPP_TEST_TEMPLATE         template for the admin test message (default hello_world, en_US)
 *   WHATSAPP_DAILY_RECIPIENT_LIMIT Meta's messaging limit: different people per 24 hours (default 250)
 *   WHATSAPP_PROVIDER              "mock" to record messages without calling Meta (local testing)
 *   WHATSAPP_COST_PER_MESSAGE      estimated cost of one Utility message, in naira (default below)
 *   WHATSAPP_MONTHLY_LIMIT         messages per school per month unless an admin sets another (default below)
 */

export const DEFAULT_COST_PER_MESSAGE = 12; // naira: an estimate for Nigeria; set the real rate in the env
export const DEFAULT_MONTHLY_LIMIT = 1000;

const positive = (v: unknown, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && String(v ?? "").trim() !== "" ? n : fallback;
};

export const DEFAULT_GRAPH_VERSION = "v25.0";

/** Live sending only in the production deployment, and only when switched on there. */
export function isProduction() {
  return process.env.VERCEL_ENV ? process.env.VERCEL_ENV === "production" : process.env.NODE_ENV === "production";
}

export function whatsappConfig() {
  const live = process.env.WHATSAPP_MODE === "live" && isProduction();
  const limit = Number(process.env.WHATSAPP_DAILY_RECIPIENT_LIMIT);
  return {
    graphVersion: process.env.WHATSAPP_GRAPH_VERSION || DEFAULT_GRAPH_VERSION,
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID || "",
    businessAccountId: process.env.WHATSAPP_BUSINESS_ACCOUNT_ID || "",
    hasAccessToken: !!process.env.WHATSAPP_ACCESS_TOKEN,
    hasAppSecret: !!process.env.META_APP_SECRET,
    hasVerifyToken: !!process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN,
    provider: process.env.WHATSAPP_PROVIDER === "mock" ? ("mock" as const) : ("cloud" as const),
    mode: live ? ("live" as const) : ("test" as const),
    liveRequestedOutsideProduction: process.env.WHATSAPP_MODE === "live" && !isProduction(),
    testNumbers: parseTestNumbers(process.env.WHATSAPP_TEST_NUMBERS),
    testTemplate: { name: process.env.WHATSAPP_TEST_TEMPLATE || "hello_world", language: process.env.WHATSAPP_TEST_TEMPLATE_LANGUAGE || "en_US" },
    dailyRecipientLimit: Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 250,
    costPerMessage: positive(process.env.WHATSAPP_COST_PER_MESSAGE, DEFAULT_COST_PER_MESSAGE),
    defaultMonthlyLimit: Math.floor(positive(process.env.WHATSAPP_MONTHLY_LIMIT, DEFAULT_MONTHLY_LIMIT)),
  };
}
export type WhatsAppConfig = ReturnType<typeof whatsappConfig>;
