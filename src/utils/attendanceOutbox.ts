/**
 * Offline attendance: marks saved on this device until the server confirms them, and the class
 * lists the attendance page needs when there's no signal.
 *
 * Kept in localStorage, per signed-in user, so:
 *  - marks survive closing the app, a reload or a restart, and are only forgotten once saved;
 *  - if someone else signs in on the same phone, the first teacher's marks are never sent as theirs
 *    (and they're sent when the first teacher signs in again).
 * Pure functions over a small storage interface, so they can be tested without a browser.
 */

export type MarkStatus = "present" | "late" | "absent";

export type OutboxMark = {
  /** Unique per mark, so the server's answer can be matched up */
  id: string;
  schoolId: string;
  classId: string;
  studentId: string;
  studentName: string;
  /** The attendance day, YYYY-MM-DD */
  date: string;
  status: MarkStatus;
  markedVia: "manual" | "qr-scan";
  /** When it was marked on this device (ISO) */
  markedAt: string;
  tries: number;
};

export type RejectedMark = OutboxMark & { message: string; at: string };

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export const OUTBOX_EVENT = "kc-attendance-outbox";
const outboxKey = (userId: string) => `kc_att_outbox:${userId}`;
const rejectedKey = (userId: string) => `kc_att_rejected:${userId}`;
const offlineKey = (userId: string, key: string) => `kc_offline:${userId}:${key}`;

const read = <T>(store: Pick<Storage, "getItem">, key: string, fallback: T): T => {
  try {
    const raw = store.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};
const write = (store: Store, key: string, value: unknown) => {
  try {
    store.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false; // storage full or blocked
  }
};
const announce = () => {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(OUTBOX_EVENT));
};

export const newMarkId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export function pendingMarks(store: Store, userId: string): OutboxMark[] {
  if (!userId) return [];
  const list = read<OutboxMark[]>(store, outboxKey(userId), []);
  return Array.isArray(list) ? list : [];
}

/**
 * Saves a mark on the device. A newer mark for the same child and day replaces the older one
 * still waiting (only the latest needs sending). Returns false if the device couldn't store it.
 */
export function addMark(store: Store, userId: string, mark: OutboxMark) {
  const list = pendingMarks(store, userId).filter((m) => !(m.schoolId === mark.schoolId && m.studentId === mark.studentId && m.date === mark.date));
  const ok = write(store, outboxKey(userId), [...list, mark]);
  announce();
  return ok;
}

/** Forgets marks the server has dealt with. */
export function removeMarks(store: Store, userId: string, ids: string[]) {
  if (!ids.length) return;
  const drop = new Set(ids);
  const list = pendingMarks(store, userId).filter((m) => !drop.has(m.id));
  if (list.length) write(store, outboxKey(userId), list);
  else store.removeItem(outboxKey(userId));
  announce();
}

export function bumpTries(store: Store, userId: string, ids: string[]) {
  const bump = new Set(ids);
  write(store, outboxKey(userId), pendingMarks(store, userId).map((m) => (bump.has(m.id) ? { ...m, tries: (m.tries || 0) + 1 } : m)));
}

/** Marks the server refused for good (for example the child left the school), to show the teacher. */
export function rejectedMarks(store: Store, userId: string): RejectedMark[] {
  if (!userId) return [];
  const list = read<RejectedMark[]>(store, rejectedKey(userId), []);
  return Array.isArray(list) ? list : [];
}
export function addRejected(store: Store, userId: string, marks: RejectedMark[]) {
  if (!marks.length) return;
  write(store, rejectedKey(userId), [...rejectedMarks(store, userId), ...marks].slice(-50));
  announce();
}
export function clearRejected(store: Store, userId: string) {
  store.removeItem(rejectedKey(userId));
  announce();
}

/** For each child: the status waiting to be sent for this school and day. */
export function waitingStatuses(marks: OutboxMark[], schoolId: string, date: string) {
  const map: Record<string, MarkStatus> = {};
  for (const m of marks) if (m.schoolId === schoolId && m.date === date) map[m.studentId] = m.status;
  return map;
}

// ---------- class lists for offline use ----------

const OFFLINE_DAYS = 14;

/** Saves a list the attendance page needs (classes, a class's students, a day's marks). */
export function saveOffline(store: Store, userId: string, key: string, data: unknown) {
  if (!userId) return;
  write(store, offlineKey(userId, key), { at: Date.now(), data });
}

/** A saved list, if there is one from the last 14 days. */
export function loadOffline<T>(store: Pick<Storage, "getItem">, userId: string, key: string): { at: number; data: T } | null {
  if (!userId) return null;
  const v = read<{ at: number; data: T } | null>(store, offlineKey(userId, key), null);
  if (!v || typeof v.at !== "number" || Date.now() - v.at > OFFLINE_DAYS * 86_400_000) return null;
  return v;
}

/** Only what the attendance page shows and the QR scan matches: no parent details on the phone. */
export function slimStudent(s: { _id: string; firstName?: string; lastName?: string; enrollmentNo?: string; qrCode?: string; class?: { _id?: string; name?: string } | string | null }) {
  const cls = s.class && typeof s.class === "object" ? { _id: s.class._id, name: s.class.name } : null;
  return { _id: s._id, firstName: s.firstName || "", lastName: s.lastName || "", enrollmentNo: s.enrollmentNo || "", qrCode: s.qrCode || "", class: cls };
}

/** The QR card's student among the saved class lists (same matching as the server). */
export function findByQr<T extends { _id: string; qrCode?: string }>(students: T[], raw: string): T | null {
  const code = String(raw || "").trim().toUpperCase();
  if (!code) return null;
  const exact = students.find((s) => (s.qrCode || "").toUpperCase() === code);
  if (exact) return exact;
  // KC-STU-{schoolId}-{studentId}-{random}
  const parts = code.split("-");
  if (parts.length >= 4) {
    const id = parts[3].toLowerCase();
    return students.find((s) => String(s._id).toLowerCase() === id) || null;
  }
  return null;
}

/** Every student in the class lists saved for this school (for the QR scan with no signal). */
export function savedStudents<T extends { _id: string }>(store: Pick<Storage, "getItem" | "key" | "length">, userId: string, schoolId: string): T[] {
  if (!userId || !schoolId) return [];
  const prefix = offlineKey(userId, `students:${schoolId}:`);
  const out = new Map<string, T>();
  try {
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i);
      if (!k?.startsWith(prefix)) continue;
      const v = loadOffline<T[]>(store, userId, k.slice(offlineKey(userId, "").length));
      if (Array.isArray(v?.data)) for (const st of v.data) if (st?._id) out.set(String(st._id), st);
    }
  } catch {
    /* storage blocked */
  }
  return [...out.values()];
}

/** Removes saved lists older than 14 days (called now and then). */
export function pruneOffline(store: Storage) {
  try {
    const now = Date.now();
    for (let i = store.length - 1; i >= 0; i--) {
      const k = store.key(i);
      if (!k?.startsWith("kc_offline:")) continue;
      const v = read<{ at?: number } | null>(store, k, null);
      if (!v?.at || now - v.at > OFFLINE_DAYS * 86_400_000) store.removeItem(k);
    }
  } catch {
    /* storage blocked */
  }
}
