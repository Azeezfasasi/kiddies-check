"use client";

import { Share, PlusSquare, Smartphone } from "lucide-react";
import { isIos } from "@/utils/pushClient";

/** iPhone and iPad: notifications only work in the app opened from the Home Screen (iOS 16.4 or later). */
export function HomeScreenSteps() {
  return (
    <ol className="mt-2 space-y-1.5 text-sm text-slate-700">
      <li className="flex items-start gap-2">
        <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-kc-sky text-xs font-semibold text-kc-navy">1</span>
        <span>
          In Safari, tap <strong>Share</strong> <Share className="inline h-4 w-4 align-text-bottom" aria-label="(the Share icon)" />.
        </span>
      </li>
      <li className="flex items-start gap-2">
        <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-kc-sky text-xs font-semibold text-kc-navy">2</span>
        <span>
          Tap <strong>Add to Home Screen</strong> <PlusSquare className="inline h-4 w-4 align-text-bottom" aria-hidden="true" />.
        </span>
      </li>
      <li className="flex items-start gap-2">
        <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-kc-sky text-xs font-semibold text-kc-navy">3</span>
        <span>
          Open <strong>Kiddies Check</strong> from your Home Screen <Smartphone className="inline h-4 w-4 align-text-bottom" aria-hidden="true" /> and turn notifications on there.
        </span>
      </li>
      <li className="pl-7 text-xs text-slate-500">Needs iOS 16.4 or later.</li>
    </ol>
  );
}

/** Notifications were blocked: how to allow them again on this kind of device. */
export function BlockedHelp() {
  const ios = isIos();
  const android = typeof navigator !== "undefined" && /Android/.test(navigator.userAgent);
  return (
    <div className="mt-2 text-sm text-slate-700">
      <p>Notifications are blocked for Kiddies Check on this device. To allow them:</p>
      {ios ? (
        <p className="mt-1">
          Open the iPhone <strong>Settings</strong> app, tap <strong>Notifications</strong>, then <strong>Kiddies Check</strong>, and turn on <strong>Allow Notifications</strong>.
        </p>
      ) : android ? (
        <p className="mt-1">
          In Chrome, tap the icon to the left of the web address, then <strong>Permissions</strong> (or <strong>Site settings</strong>) and set <strong>Notifications</strong> to Allow. If you installed the app, press and hold its icon, tap <strong>App info</strong>, then <strong>Notifications</strong>.
        </p>
      ) : (
        <p className="mt-1">
          Click the icon to the left of the web address, find <strong>Notifications</strong> and choose <strong>Allow</strong>, then reload the page.
        </p>
      )}
      <p className="mt-1 text-xs text-slate-500">You&rsquo;ll still get emails either way.</p>
    </div>
  );
}

/** What phone notifications bring, in the person's own terms. */
export function pushBenefit(role: string | null | undefined) {
  switch (role) {
    case "parent":
      return "Get absence alerts, report cards, results, fee reminders and new messages on your phone, even when the app is closed.";
    case "teacher":
    case "learning-specialist":
      return "Get new messages, feedback replies and gentle reminders to sign in and mark attendance, even when the app is closed.";
    case "school-leader":
      return "Get new messages, a heads-up when teachers haven't signed in or marked attendance, and the stars of the week.";
    case "admin":
      return "Get new registrations, demo requests and the school of the week on your phone as they happen.";
    default:
      return "Get new messages on your phone, even when the app is closed.";
  }
}
