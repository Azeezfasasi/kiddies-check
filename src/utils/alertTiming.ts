/**
 * When alerts may go. Shared by WhatsApp and phone notifications, so both follow the same rules.
 * Pure module (no database), so the tests use it directly.
 */
import { QUIET_START_HOUR, inQuietHours, lagosTime, quietHoursEnd } from "./whatsappDelivery";

/** An absence alert waits this long, so a wrong mark can be corrected before a parent is told. */
export const ABSENCE_WAIT_MS = 15 * 60_000;

/** Absence alerts are for today only: never after 8pm (a stale one is dropped, not sent tomorrow). */
export const absenceExpiresAt = (ymd: string) => lagosTime(ymd, QUIET_START_HOUR);

/**
 * When an absence alert marked now should go: 15 minutes later, moved to 7am if that falls in
 * quiet hours. null when that would be after 8pm (too late for today).
 */
export function absenceSendAt(now: Date, ymd: string): Date | null {
  const expires = absenceExpiresAt(ymd);
  let at = new Date(now.getTime() + ABSENCE_WAIT_MS);
  if (inQuietHours(at)) {
    if (at >= expires) return null;
    at = quietHoursEnd(at);
  }
  return at < expires ? at : null;
}

/** Between 8pm and 7am: when the phone notification should go instead (null: now is fine). */
export const pushHeldUntil = (now: Date = new Date()) => (inQuietHours(now) ? quietHoursEnd(now) : null);
