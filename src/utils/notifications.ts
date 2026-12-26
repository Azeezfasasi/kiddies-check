/**
 * The bell: shared by the server and the browser (no database or browser code here).
 */
import { safeLink } from "./push";

export const NOTIFICATION_PAGE_SIZE = 20;
export const MAX_READ_IDS = 100;

const ID = /^[a-f0-9]{24}$/i;
export const isId = (v: unknown): v is string => typeof v === "string" && ID.test(v);

/** Ids sent by the browser: valid ones only, no repeats, at most 100. */
export function cleanIds(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.filter(isId).map((s) => s.toLowerCase()))].slice(0, MAX_READ_IDS);
}

/** "?before=" for paging: a real date, or none. */
export function cleanBefore(v: unknown): Date | null {
  if (typeof v !== "string" || !v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

export type BellItem = { id: string; kind: string; title: string; body: string; url: string; count: number; read: boolean; at: string };

/** What the browser gets for one entry (the link is checked again: same site only). */
export function bellItem(d: { _id: unknown; kind?: string; title?: string; body?: string; url?: string; count?: number; readAt?: Date | null; lastAt?: Date; createdAt?: Date }): BellItem {
  return {
    id: String(d._id),
    kind: String(d.kind || ""),
    title: String(d.title || "Notification"),
    body: String(d.body || ""),
    url: safeLink(d.url),
    count: Math.max(1, Number(d.count) || 1),
    read: !!d.readAt,
    at: new Date(d.lastAt || d.createdAt || Date.now()).toISOString(),
  };
}

/** Where a notification tap lands: the login check first, and which bell entry to mark read. */
export function openPath(url: unknown, id?: unknown) {
  return `/open?to=${encodeURIComponent(safeLink(url))}${isId(id) ? `&n=${id}` : ""}`;
}

/** "Just now", "5 min ago", "3 h ago", "Yesterday", or the date. */
export function timeAgo(at: string | Date, now = Date.now()) {
  const t = new Date(at).getTime();
  const mins = Math.floor((now - t) / 60_000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  if (hours < 48) return "Yesterday";
  return new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: new Date(t).getFullYear() === new Date(now).getFullYear() ? undefined : "numeric" });
}

/** The number on the bell: unread entries, plus (admins) items waiting on them. */
export const bellCount = (unread: number, pending = 0) => Math.max(0, unread) + Math.max(0, pending);
export const badgeText = (n: number) => (n > 9 ? "9+" : String(n));
