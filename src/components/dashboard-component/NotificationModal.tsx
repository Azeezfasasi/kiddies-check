'use client';

import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { Bell, ChevronRight, Clock, X } from 'lucide-react';

/**
 * Rendered into <body> through a portal: the dashboard header uses backdrop-blur, which makes
 * it the containing block for `position: fixed` children, so an in-place modal was trapped
 * inside the 64px header (no visible close button, and the backdrop didn't cover the page).
 */
export default function NotificationModal({ isOpen, onClose, notifications, unreadCount }) {
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKey);
    };
  }, [isOpen, onClose]);

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-start justify-center bg-kc-ink/50 p-4 pt-[10vh] backdrop-blur-sm sm:items-center sm:pt-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="notifications-title"
        className="kc-anim-drop flex max-h-[80vh] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white shadow-2xl shadow-kc-navy/20"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 bg-kc-navy px-5 py-4 text-white">
          <div className="min-w-0">
            <h2 id="notifications-title" className="font-display text-xl font-semibold">Notifications</h2>
            <p className="mt-0.5 text-sm text-white/70">
              {unreadCount > 0 ? `${unreadCount} pending ${unreadCount === 1 ? 'item' : 'items'}` : 'Nothing waiting on you'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            autoFocus
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white transition hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-kc-sun"
            aria-label="Close notifications"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">
          {notifications.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-14 text-center text-slate-500">
              <span className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-kc-cream text-kc-navy">
                <Bell className="h-6 w-6" aria-hidden="true" />
              </span>
              <p className="font-semibold text-kc-ink">No pending notifications</p>
              <p className="mt-1 text-sm">You&apos;re all caught up.</p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {notifications.map((n) => (
                <li key={n.id}>
                  <Link href={n.link} onClick={onClose} className="flex items-start gap-3 px-5 py-4 transition hover:bg-kc-cream/60">
                    <span className="shrink-0 text-2xl" aria-hidden="true">{n.icon}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-kc-ink">{n.title}</span>
                      <span className="mt-0.5 line-clamp-2 block text-sm text-slate-600">{n.message}</span>
                      <span className="mt-1.5 flex items-center gap-1 text-xs text-slate-400">
                        <Clock className="h-3 w-3" aria-hidden="true" /> {n.time}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>

        {notifications.length > 0 && (
          <div className="border-t border-slate-100 bg-slate-50 px-5 py-3">
            <Link href="/dashboard/quote-requests" onClick={onClose} className="inline-flex items-center gap-1 text-sm font-semibold text-kc-navy hover:underline">
              View all pending items <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
