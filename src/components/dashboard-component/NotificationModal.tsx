'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { Bell, CheckCheck, ChevronRight, Clock, Loader2, X } from 'lucide-react';
import { timeAgo, type BellItem } from '@/utils/notifications';
import type { PendingItem } from './useNotifications';

type Props = {
  isOpen: boolean;
  onClose: () => void;
  items: BellItem[];
  unread: number;
  hasMore: boolean;
  loading: boolean;
  error: string | null;
  pending: PendingItem[];
  pendingCount: number;
  onMarkRead: (ids: string[] | 'all') => void;
  onLoadMore: () => Promise<void>;
  onRetry: () => void;
};

/**
 * The bell's panel. Rendered into <body> through a portal: the dashboard header uses backdrop-blur,
 * which makes it the containing block for `position: fixed` children, so an in-place modal was
 * trapped inside the 64px header.
 */
export default function NotificationModal({ isOpen, onClose, items, unread, hasMore, loading, error, pending, pendingCount, onMarkRead, onLoadMore, onRetry }: Props) {
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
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

  const summary = [unread > 0 ? `${unread} unread` : '', pendingCount > 0 ? `${pendingCount} waiting on you` : ''].filter(Boolean).join(' · ') || "You're all caught up";
  const empty = !loading && !error && items.length === 0 && pending.length === 0;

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
            <p className="mt-0.5 text-sm text-white/70" aria-live="polite">{summary}</p>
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
          {pending.length > 0 && (
            <section aria-labelledby="bell-waiting">
              <div className="flex items-center justify-between gap-2 bg-kc-cream/60 px-5 py-2">
                <h3 id="bell-waiting" className="text-xs font-bold uppercase tracking-wide text-kc-navy">Waiting on you</h3>
                <Link href="/dashboard/quote-requests" onClick={onClose} className="inline-flex items-center gap-0.5 text-xs font-semibold text-kc-navy hover:underline">
                  View all <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
              <ul className="divide-y divide-slate-100">
                {pending.map((n) => (
                  <li key={n.id}>
                    <Link href={n.link} onClick={onClose} className="flex items-start gap-3 px-5 py-3.5 transition hover:bg-kc-cream/60">
                      <span className="shrink-0 text-2xl" aria-hidden="true">{n.icon}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-kc-ink">{n.title}</span>
                        <span className="mt-0.5 line-clamp-2 block text-sm text-slate-600">{n.message}</span>
                        <span className="mt-1 flex items-center gap-1 text-xs text-slate-500">
                          <Clock className="h-3 w-3" aria-hidden="true" /> {n.time}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section aria-labelledby="bell-mine">
            {(pending.length > 0 || unread > 0) && (
              <div className="flex items-center justify-between gap-2 bg-slate-50 px-5 py-2">
                <h3 id="bell-mine" className="text-xs font-bold uppercase tracking-wide text-slate-600">{pending.length > 0 ? 'Your notifications' : 'Latest'}</h3>
                {unread > 0 && (
                  <button type="button" onClick={() => onMarkRead('all')} className="inline-flex items-center gap-1 rounded-md text-xs font-semibold text-kc-navy hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-kc-navy">
                    <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" /> Mark all as read
                  </button>
                )}
              </div>
            )}

            {loading && items.length === 0 ? (
              <div className="flex items-center justify-center gap-2 px-6 py-10 text-sm text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading…
              </div>
            ) : error ? (
              <div className="px-6 py-8 text-center text-sm text-slate-600">
                <p>{error}</p>
                <button type="button" onClick={onRetry} className="mt-3 rounded-lg border border-slate-200 px-3 py-1.5 font-semibold text-kc-navy hover:bg-slate-50">
                  Try again
                </button>
              </div>
            ) : empty ? (
              <div className="flex flex-col items-center justify-center px-6 py-14 text-center text-slate-500">
                <span className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-kc-cream text-kc-navy">
                  <Bell className="h-6 w-6" aria-hidden="true" />
                </span>
                <p className="font-semibold text-kc-ink">No notifications yet</p>
                <p className="mt-1 text-sm">Alerts for you will show here.</p>
              </div>
            ) : items.length === 0 ? (
              <p className="px-5 py-6 text-center text-sm text-slate-500">No notifications of your own yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {items.map((n) => (
                  <li key={n.id}>
                    <Link
                      href={n.url}
                      onClick={() => {
                        if (!n.read) onMarkRead([n.id]);
                        onClose();
                      }}
                      className={`flex items-start gap-3 px-5 py-3.5 transition hover:bg-kc-cream/60 ${n.read ? '' : 'bg-kc-sky/40'}`}
                    >
                      <span className="mt-1.5 flex h-2.5 w-2.5 shrink-0 items-center justify-center" aria-hidden="true">
                        {!n.read && <span className="h-2.5 w-2.5 rounded-full bg-kc-coral" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={`block text-sm text-kc-ink ${n.read ? 'font-medium' : 'font-bold'}`}>
                          {!n.read && <span className="sr-only">Unread: </span>}
                          {n.title}
                        </span>
                        {n.body && <span className="mt-0.5 line-clamp-2 block text-sm text-slate-600">{n.body}</span>}
                        <span className="mt-1 flex items-center gap-1 text-xs text-slate-500">
                          <Clock className="h-3 w-3" aria-hidden="true" /> {timeAgo(n.at)}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}

            {hasMore && !error && (
              <div className="px-5 py-3 text-center">
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={async () => {
                    setLoadingMore(true);
                    await onLoadMore();
                    setLoadingMore(false);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-semibold text-kc-navy hover:bg-slate-50 disabled:opacity-60"
                >
                  {loadingMore && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Show older
                </button>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>,
    document.body
  );
}
