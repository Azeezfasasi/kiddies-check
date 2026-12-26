"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CloudOff, Loader2, RefreshCw } from "lucide-react";
import { useAttendanceSync, useBackgroundAttendanceSync } from "@/utils/attendanceSync";

/**
 * Sends attendance marked offline from any dashboard page, and shows a small reminder while
 * marks are still on this phone. The attendance page shows its own, fuller banner.
 */
export default function AttendanceSyncAgent() {
  useBackgroundAttendanceSync();
  const pathname = usePathname();
  const { pending, sync, offline, flush } = useAttendanceSync();
  if (!pending.length || pathname?.startsWith("/dashboard/mark-attendance")) return null;
  const n = pending.length;
  const marks = `${n} attendance mark${n === 1 ? "" : "s"}`;
  return (
    <div className="fixed bottom-4 left-4 z-40 max-w-[calc(100vw-9rem)] rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 shadow-lg sm:text-sm" role="status">
      <p className="flex items-center gap-1.5 font-medium">
        {sync.syncing ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" /> : <CloudOff className="h-4 w-4 shrink-0" aria-hidden="true" />}
        {sync.needsSignIn ? `Sign in again to send ${marks}` : sync.syncing ? `Sending ${marks}…` : `${marks} waiting to send${offline ? " (no signal)" : ""}`}
      </p>
      <div className="mt-1 flex gap-3">
        {sync.needsSignIn ? (
          <Link href="/login" className="font-semibold underline">Sign in</Link>
        ) : (
          <button type="button" onClick={() => flush()} disabled={sync.syncing} className="inline-flex items-center gap-1 font-semibold underline disabled:opacity-60">
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Send now
          </button>
        )}
        <Link href="/dashboard/mark-attendance" className="font-semibold underline">Open attendance</Link>
      </div>
    </div>
  );
}
