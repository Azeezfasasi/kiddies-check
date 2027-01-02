/**
 * Push notifications: the rules shared by the server, the pages and the tests. No database here.
 *
 * Lock screen privacy: anyone near the phone can read a notification, so its words never carry
 * scores, fee amounts, message text, medical details or a child's full name (first names only).
 */

export const PUSH_ALERTS = [
  // Parents
  { key: "absence", label: "Absence alerts", help: "When your child is marked absent", roles: ["parent"] },
  { key: "report-cards", label: "Report cards", help: "When a report card is ready", roles: ["parent"] },
  { key: "cbt", label: "CBT results", help: "When a CBT result is ready", roles: ["parent"] },
  { key: "report-card-reviews", label: "Report card reviews", help: "When a report card you sent for approval is approved or sent back", roles: ["teacher", "learning-specialist", "school-leader"] },
  { key: "fees", label: "Fee reminders", help: "When a school fee is due", roles: ["parent"] },
  // Everyone who has an inbox
  { key: "messages", label: "New messages", help: "When a message arrives in your inbox", roles: ["*"] },
  // Teachers
  { key: "feedback", label: "Feedback replies", help: "When someone replies to feedback on your pupils", roles: ["teacher", "learning-specialist"] },
  { key: "sign-in-reminder", label: "Sign-in reminder", help: "If you haven't signed in by the school's start time", roles: ["teacher", "learning-specialist"] },
  { key: "attendance-reminder", label: "Attendance reminder", help: "If your class's attendance isn't marked yet", roles: ["teacher"] },
  // School leaders
  { key: "staff-summary", label: "Sign-in and attendance summary", help: "When teachers haven't signed in or marked attendance yet", roles: ["school-leader"] },
  // Teachers and leaders
  { key: "stars", label: "Stars of the week", help: "When the teacher and student of the week are announced", roles: ["teacher", "learning-specialist", "school-leader"] },
  // Everyone paid through payroll
  { key: "payslips", label: "Payslips", help: "When your payslip is ready", roles: ["teacher", "learning-specialist", "school-leader", "bursar", "staff"] },
  // Parents and the staff who can see a pupil's health record
  { key: "health-updates", label: "Health record changes", help: "When a child's health record changes", roles: ["parent", "teacher", "learning-specialist", "school-leader"] },
  // Parents, and class teachers when a pupil leaves school unwell
  { key: "sick-bay", label: "Sick bay and medicine", help: "When a child visits the sick bay or is given medicine at school", roles: ["parent", "teacher", "learning-specialist"] },
  // Parents: meeting days, bookings and reminders; teachers: the evening-before summary
  { key: "meetings", label: "Parent–teacher meetings", help: "Meeting days opening for booking, changes to bookings, and reminders the day before and an hour before", roles: ["parent", "teacher"] },
  // School leaders and learning specialists: applications from the online admissions form
  { key: "admissions", label: "New applications", help: "When a family sends an application for a place", roles: ["school-leader", "learning-specialist"] },
  // Admins
  { key: "registrations", label: "New registrations", help: "When someone signs up and needs approval", roles: ["admin"] },
  { key: "demo-requests", label: "Demo requests", help: "When a school asks for a demo", roles: ["admin"] },
  { key: "school-of-week", label: "School of the week", help: "When the school of the week is announced", roles: ["admin"] },
] as const;

export type PushAlertKey = (typeof PUSH_ALERTS)[number]["key"];
/** "test" is the "Send me a test" notification: it always goes to the user's own devices. */
export type PushKind = PushAlertKey | "test";
export const PUSH_ALERT_KEYS = PUSH_ALERTS.map((a) => a.key) as PushAlertKey[];
export const isPushAlert = (v: unknown): v is PushAlertKey => typeof v === "string" && (PUSH_ALERT_KEYS as string[]).includes(v);

/** The alert types a role can choose (and receive). */
export function alertsForRole(role: string | null | undefined) {
  const r = String(role || "");
  return PUSH_ALERTS.filter((a) => (a.roles as readonly string[]).includes("*") || (a.roles as readonly string[]).includes(r));
}

export type PushPrefs = { enabled?: boolean | null; alerts?: Partial<Record<string, boolean>> | null } | null | undefined;

/** Whether this person wants this alert on their phone: on unless they turned it off. */
export function wantsPush(prefs: PushPrefs, role: string | null | undefined, kind: PushKind) {
  if (kind === "test") return true;
  if (prefs?.enabled === false) return false;
  if (!alertsForRole(role).some((a) => a.key === kind)) return false;
  return prefs?.alerts?.[kind] !== false;
}

/**
 * Only links inside our own site: a path starting with one "/" (never "//", a scheme or a
 * backslash). Anything else becomes the dashboard.
 */
export function safeLink(raw: unknown, fallback = "/dashboard") {
  const s = String(raw ?? "").trim();
  if (!s.startsWith("/") || s.startsWith("//") || s.includes("\\") || /[\u0000-\u001f]/.test(s)) return fallback;
  try {
    const u = new URL(s, "https://kc.invalid");
    if (u.origin !== "https://kc.invalid") return fallback;
    return u.pathname + u.search + u.hash;
  } catch {
    return fallback;
  }
}

/** The page a notification tap opens, through /open (which sends signed-out users to log in first). */
export const openLink = (path: string) => `/open?to=${encodeURIComponent(safeLink(path))}`;

/** A first name only, trimmed and short, for lock-screen text. */
export function firstNameOnly(name: unknown) {
  const first = String(name ?? "").trim().split(/\s+/)[0] || "";
  return first.slice(0, 20);
}

/** Plain, short text for a notification (no markup, no line breaks). */
export const clip = (s: unknown, n: number) => {
  const t = String(s ?? "").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
};

export type PushPayload = { title: string; body: string; url: string; tag: string; kind: PushKind; id?: string; badge?: number };

/** The notification as sent: short, safe link, a tag so a newer one replaces an older one of the same kind. */
export function buildPayload(p: { title: string; body: string; url: string; kind: PushKind; tag?: string; id?: string; badge?: number }): PushPayload {
  return {
    title: clip(p.title, 60) || "Kiddies Check",
    body: clip(p.body, 140),
    url: safeLink(p.url),
    tag: clip(p.tag || p.kind, 60),
    kind: p.kind,
    ...(p.id ? { id: p.id } : {}),
    ...(typeof p.badge === "number" ? { badge: Math.max(0, Math.floor(p.badge)) } : {}),
  };
}

/** A friendly name for a device, from its browser's user agent. */
export function deviceLabel(ua: string | null | undefined) {
  const s = String(ua || "");
  const os = /iPad/.test(s) ? "iPad" : /iPhone/.test(s) ? "iPhone" : /Android/.test(s) ? "Android" : /Windows/.test(s) ? "Windows" : /Mac OS X|Macintosh/.test(s) ? "Mac" : /Linux/.test(s) ? "Linux" : "Device";
  const browser = /EdgA?\//.test(s) ? "Edge" : /SamsungBrowser/.test(s) ? "Samsung Internet" : /Firefox|FxiOS/.test(s) ? "Firefox" : /CriOS|Chrome\//.test(s) ? "Chrome" : /Safari/.test(s) ? "Safari" : "Browser";
  return `${browser} on ${os}`;
}

/** The test list: comma-separated emails, lower-cased. */
export const parseTestEmails = (raw: string | null | undefined) =>
  String(raw || "")
    .split(/[,;\s]+/)
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.includes("@"));

/**
 * Live only when asked for in the production deployment, and never on the demo database
 * (the demo always uses test mode, whatever the variables say).
 */
export function pushMode(o: { requested?: string | null; production: boolean; dbName?: string | null }) {
  if (o.dbName === "kiddies-demo") return "test" as const;
  return o.requested === "live" && o.production ? ("live" as const) : ("test" as const);
}

/** A push subscription as the browser gives it: an https endpoint and both keys. */
export function cleanSubscription(v: unknown): { endpoint: string; keys: { p256dh: string; auth: string } } | null {
  const s = v as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null;
  const endpoint = typeof s?.endpoint === "string" ? s.endpoint.trim() : "";
  const p256dh = typeof s?.keys?.p256dh === "string" ? s.keys.p256dh : "";
  const auth = typeof s?.keys?.auth === "string" ? s.keys.auth : "";
  if (!/^https:\/\/[^\s]+$/.test(endpoint) || endpoint.length > 1000) return null;
  if (!/^[A-Za-z0-9_-]{20,200}={0,2}$/.test(p256dh) || !/^[A-Za-z0-9_-]{8,100}={0,2}$/.test(auth)) return null;
  return { endpoint, keys: { p256dh, auth } };
}

/** "Not now" on the turn-on card hides it for 14 days. */
export const PROMPT_SNOOZE_DAYS = 14;
export const promptSnoozed = (snoozedAt: number | null | undefined, now = Date.now()) =>
  !!snoozedAt && now - snoozedAt < PROMPT_SNOOZE_DAYS * 86_400_000;

/** "ab…@example.com": enough for an admin to recognise an account, not to copy the address. */
export function maskEmail(email: unknown) {
  const s = String(email ?? "").trim().toLowerCase();
  const at = s.lastIndexOf("@");
  if (at < 1) return s ? "…" : "";
  return `${s.slice(0, Math.min(2, at))}…${s.slice(at)}`;
}

/** The number on the app icon: unread bell entries, at most 99 (0 clears it). */
export const appBadgeCount = (unread: unknown) => Math.max(0, Math.min(99, Math.floor(Number(unread) || 0)));

/* ---------- The KiddiesCheck phone app (Expo push) ---------- */

export type AppPlatform = "android" | "ios";

/** A push token from the phone app, as Expo gives it: "ExponentPushToken[…]" (or "ExpoPushToken[…]"). */
export function cleanExpoToken(v: unknown): string | null {
  const s = typeof v === "string" ? v.trim() : "";
  return /^Expo(nent)?PushToken\[[A-Za-z0-9_-]{8,200}\]$/.test(s) ? s : null;
}

export const cleanPlatform = (v: unknown): AppPlatform | null => (v === "android" || v === "ios" ? v : null);

/** The name shown in device lists. No phone name: people often put their own name in it. */
export const appDeviceLabel = (platform: AppPlatform) => `KiddiesCheck app on ${platform === "ios" ? "iPhone" : "Android"}`;

/** The message for Expo's push service. The app opens data.url (a website path) on the matching screen. */
export function expoMessage(token: string, p: PushPayload, opts: { ttlSeconds: number; urgency: "high" | "normal" | "low" }) {
  return {
    to: token,
    title: p.title,
    body: p.body,
    data: { url: p.url, kind: p.kind, tag: p.tag, ...(p.id ? { id: p.id } : {}) },
    ...(typeof p.badge === "number" ? { badge: p.badge } : {}),
    sound: "default",
    priority: opts.urgency === "high" ? "high" : "default",
    ttl: Math.max(0, Math.floor(opts.ttlSeconds)),
    channelId: "default",
  };
}

export type ExpoOutcome =
  | { outcome: "accepted"; statusCode: number }
  | { outcome: "gone" | "retry" | "failed" | "config"; statusCode?: number; message: string };

/**
 * What Expo's answer means for one message. "accepted" means Expo took it, not that the phone
 * showed it. DeviceNotRegistered: the app was removed or its notifications switched off.
 */
export function classifyExpoResult(statusCode: number | undefined, body: unknown): ExpoOutcome {
  if (!statusCode || statusCode === 429 || statusCode >= 500) return { outcome: "retry", statusCode, message: "Expo's push service couldn't take it right now" };
  if (statusCode === 401 || statusCode === 403) return { outcome: "config", statusCode, message: "Expo refused our access token (check EXPO_ACCESS_TOKEN)" };
  const b = (body || {}) as { data?: unknown; errors?: { code?: string; message?: string }[] };
  const ticket = (Array.isArray(b.data) ? b.data[0] : b.data) as { status?: string; message?: string; details?: { error?: string } } | undefined;
  if (statusCode >= 200 && statusCode < 300 && ticket?.status === "ok") return { outcome: "accepted", statusCode };
  const code = ticket?.details?.error || b.errors?.[0]?.code || "";
  const why = String(ticket?.message || b.errors?.[0]?.message || "").slice(0, 200);
  if (code === "DeviceNotRegistered") return { outcome: "gone", statusCode, message: "The app was removed from the phone or its notifications were switched off" };
  if (code === "MessageRateExceeded") return { outcome: "retry", statusCode, message: "Too many notifications to this phone at once" };
  if (code === "InvalidCredentials") return { outcome: "config", statusCode, message: "The app's push keys (FCM or APNs) aren't set up in Expo" };
  return { outcome: "failed", statusCode, message: [code, why].filter(Boolean).join(": ") || `Refused (${statusCode})` };
}
