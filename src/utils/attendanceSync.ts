"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { OUTBOX_EVENT, addRejected, bumpTries, pendingMarks, rejectedMarks, removeMarks, type OutboxMark, type RejectedMark } from "./attendanceOutbox";

/**
 * Sends attendance saved on this device to the server, in batches, whenever it can: straight
 * after a mark, when the signal comes back, every 20 seconds while marks are waiting, and when
 * the app is opened again. Only the signed-in teacher's own marks are sent, with their login.
 */

export type MarkResult = {
  id: string;
  result: "saved" | "unchanged" | "kept-newer" | "rejected";
  message?: string;
  /** The status the server now holds */
  status?: string;
  correctionAvailable?: boolean;
  /** The mark as it was saved on the phone */
  mark?: OutboxMark;
};
/** Fired on window after marks were sent (detail: MarkResult[]), whoever started the send. */
export const SENT_EVENT = "kc-attendance-sent";
export type SyncState = {
  syncing: boolean;
  /** The last try reached the server (false: no signal, or too weak) */
  reachable: boolean;
  /** The login has expired: marks wait until the teacher signs in again */
  needsSignIn: boolean;
  lastError: string;
  lastSent: { count: number; at: number } | null;
};

const BATCH = 100;
let state: SyncState = { syncing: false, reachable: true, needsSignIn: false, lastError: "", lastSent: null };
const listeners = new Set<() => void>();
const setState = (patch: Partial<SyncState>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

const currentUser = () => {
  try {
    return { userId: localStorage.getItem("userId") || "", token: localStorage.getItem("token") || "" };
  } catch {
    return { userId: "", token: "" };
  }
};

let running: Promise<MarkResult[]> | null = null;

type Round = "done" | "stop";

/** Sends one lot of marks, school by school, in batches. "stop": no point trying again right now. */
async function sendRound(userId: string, waiting: OutboxMark[], all: MarkResult[]): Promise<Round> {
  const bySchool = new Map<string, OutboxMark[]>();
  for (const m of waiting) bySchool.set(m.schoolId, [...(bySchool.get(m.schoolId) || []), m]);
  for (const [schoolId, marks] of bySchool) {
    for (let i = 0; i < marks.length; i += BATCH) {
      const chunk = marks.slice(i, i + BATCH);
      let res: Response;
      try {
        res = await fetch("/api/teacher/attendance/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ schoolId, marks: chunk.map(({ id, studentId, date, status, markedVia, markedAt }) => ({ id, studentId, date, status, markedVia, markedAt })) }),
        });
      } catch {
        // No signal (or it dropped mid-way): everything left stays on the phone
        setState({ reachable: false, lastError: "No signal" });
        return "stop";
      }
      const body = await res.json().catch(() => ({}));
      if (res.status === 401) {
        setState({ reachable: true, needsSignIn: true, lastError: "Please sign in again to send your marks" });
        return "stop";
      }
      if (res.status === 400 || res.status === 403 || res.status === 404) {
        // Will never be accepted as sent (for example attendance is switched off for the school)
        const message = body.error || body.message || "Not allowed";
        addRejected(localStorage, userId, chunk.map((m) => ({ ...m, message, at: new Date().toISOString() })));
        removeMarks(localStorage, userId, chunk.map((m) => m.id));
        all.push(...chunk.map((m) => ({ id: m.id, result: "rejected" as const, message, mark: m })));
        continue;
      }
      if (!res.ok || !Array.isArray(body.results)) {
        bumpTries(localStorage, userId, chunk.map((m) => m.id));
        setState({ reachable: true, lastError: body.error || "The server couldn't save them right now" });
        return "stop";
      }
      const byId = new Map(chunk.map((m) => [m.id, m]));
      const results = (body.results as MarkResult[]).filter((r) => byId.has(r.id)).map((r) => ({ ...r, mark: byId.get(r.id) }));
      const rejected: RejectedMark[] = results
        .filter((r) => r.result === "rejected")
        .map((r) => ({ ...r.mark!, message: r.message || "Not accepted", at: new Date().toISOString() }));
      addRejected(localStorage, userId, rejected);
      // Forget the ones the server dealt with; any it skipped (an error on its side) stay for the next try
      removeMarks(localStorage, userId, results.map((r) => r.id));
      all.push(...results);
    }
  }
  return "done";
}

/** Sends what's waiting. Safe to call often: calls made while it runs share the same run. */
export function flushAttendance(): Promise<MarkResult[]> {
  if (running) return running;
  running = (async () => {
    const { userId, token } = currentUser();
    if (!userId) return [];
    if (!token) {
      if (pendingMarks(localStorage, userId).length) setState({ needsSignIn: true });
      return [];
    }
    if (!pendingMarks(localStorage, userId).length) return [];
    setState({ syncing: true });
    const all: MarkResult[] = [];
    const tried = new Set<string>();
    let outcome: Round = "done";
    try {
      // Marks made while a send is under way go out in the next round of the same run
      for (let round = 0; round < 5; round++) {
        const waiting = pendingMarks(localStorage, userId).filter((m) => !tried.has(m.id));
        if (!waiting.length) break;
        waiting.forEach((m) => tried.add(m.id));
        outcome = await sendRound(userId, waiting, all);
        if (outcome === "stop") break;
      }
      const sent = all.filter((r) => r.result !== "rejected").length;
      if (outcome === "done") setState({ reachable: true, needsSignIn: false, lastError: "" });
      if (sent) setState({ lastSent: { count: sent, at: Date.now() } });
      return all;
    } finally {
      setState({ syncing: false });
      if (all.length) window.dispatchEvent(new CustomEvent(SENT_EVENT, { detail: all }));
    }
  })().finally(() => {
    running = null;
  });
  return running;
}

/** For pages: what's waiting on this device, what was refused, and the sync state. */
export function useAttendanceSync() {
  const sync = useSyncExternalStore(subscribe, () => state, () => state);
  const [pending, setPending] = useState<OutboxMark[]>([]);
  const [rejected, setRejected] = useState<RejectedMark[]>([]);
  const [online, setOnline] = useState(true);
  const refresh = useCallback(() => {
    const { userId } = currentUser();
    setPending(pendingMarks(localStorage, userId));
    setRejected(rejectedMarks(localStorage, userId));
  }, []);
  useEffect(() => {
    refresh();
    setOnline(navigator.onLine);
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener(OUTBOX_EVENT, refresh);
    window.addEventListener("storage", refresh); // other tabs
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener(OUTBOX_EVENT, refresh);
      window.removeEventListener("storage", refresh);
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, [refresh]);
  return { pending, rejected, sync, offline: !online || !sync.reachable, flush: flushAttendance, refresh };
}

/** Number of this user's marks still on the device (for the sign-out warning). */
export function unsentCount() {
  const { userId } = currentUser();
  return userId ? pendingMarks(localStorage, userId).length : 0;
}

/** Before signing out: warns when attendance marks haven't been sent yet. True to go ahead. */
export function confirmSignOut() {
  const unsent = unsentCount();
  return !unsent || window.confirm(`You have ${unsent} attendance mark${unsent === 1 ? "" : "s"} not sent yet. They stay on this phone and send when you sign in again. Sign out anyway?`);
}

/** Keeps sending in the background on every dashboard page. */
export function useBackgroundAttendanceSync() {
  useEffect(() => {
    const tryNow = () => {
      if (unsentCount()) flushAttendance();
    };
    tryNow();
    const timer = window.setInterval(tryNow, 20_000);
    const onVisible = () => document.visibilityState === "visible" && tryNow();
    window.addEventListener("online", tryNow);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("online", tryNow);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
}
