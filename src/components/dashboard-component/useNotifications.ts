'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import axios from 'axios';
import { useAuth } from '@/context/AuthContext';
import type { BellItem } from '@/utils/notifications';
import { syncAppBadge } from '@/utils/pushClient';

export type PendingItem = { id: string; type: string; title: string; message: string; time: string; sortAt: number; link: string; icon: string };

/** Admins: registrations, contact messages and demo requests waiting on them (worked out live, as before). */
async function loadPending(token: string): Promise<{ items: PendingItem[]; count: number }> {
  const auth = { headers: { Authorization: `Bearer ${token}` } };
  const [registrationsRes, contactsRes, quotesRes] = await Promise.all([
    axios.get('/api/admin/registrations', auth).catch(() => null),
    axios.get('/api/contact/pending').catch(() => null),
    // Each list on its own, so one failing doesn't empty the whole bell
    axios.get('/api/quote/pending', auth).catch(() => null),
  ]);
  const pendingRegistrations = (registrationsRes?.data?.registrations || []).filter((r) => r.approvalStatus?.toLowerCase() === 'pending');
  const pendingContacts = contactsRes?.data?.items || [];
  const pendingDemos = quotesRes?.data?.items || [];
  const items: PendingItem[] = [
    ...pendingDemos.map((q) => ({
      id: `demo-${q._id}`,
      type: 'demo',
      title: q.type === 'demo' ? 'New demo request' : 'New quote request',
      message: `${q.name || 'Someone'}${q.company ? ` from ${q.company}` : ''}${q.demo?.location ? ` (${q.demo.location})` : ''}`,
      time: new Date(q.createdAt).toLocaleDateString(),
      sortAt: new Date(q.createdAt).getTime(),
      link: '/dashboard/quote-requests',
      icon: '📅',
    })),
    ...pendingRegistrations.map((registration) => ({
      id: `registration-${registration._id}`,
      type: 'registration',
      title: 'Pending Registration',
      message: `${registration.firstName} ${registration.lastName} (${registration.school || 'Unknown School'})`,
      time: new Date(registration.createdAt).toLocaleDateString(),
      sortAt: new Date(registration.createdAt).getTime(),
      link: '/dashboard/manage-registration',
      icon: '👤',
    })),
    ...pendingContacts.map((contact) => ({
      id: `contact-${contact._id}`,
      type: 'contact',
      title: 'Pending Contact Response',
      message: `Message from ${contact.fullName || contact.name || 'Unknown'}`,
      time: new Date(contact.createdAt).toLocaleDateString(),
      sortAt: new Date(contact.createdAt).getTime(),
      link: '/dashboard/contact-form-responses',
      icon: '💬',
    })),
  ].sort((a, b) => (b.sortAt || 0) - (a.sortAt || 0));
  // Every pending item counts, including those past the newest 10 that are listed
  const count = pendingRegistrations.length + (contactsRes?.data?.count || 0) + (quotesRes?.data?.count || 0);
  return { items: items.slice(0, 10), count };
}

/**
 * The bell, for every role: the person's own notifications (read and unread) and, for admins,
 * the items waiting on them. The header keeps the unread count fresh; opening the bell loads the list.
 */
const useNotifications = () => {
  const { token, user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [items, setItems] = useState<BellItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [pending, setPending] = useState<PendingItem[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tokenRef = useRef(token);
  tokenRef.current = token;

  const auth = useCallback(() => ({ headers: { Authorization: `Bearer ${tokenRef.current}` } }), []);

  /** The unread number on the bell (cheap; checked often in the background). */
  const refreshCount = useCallback(async () => {
    if (!token) return;
    const mine = await axios.get('/api/notifications?count=1', auth()).catch(() => null);
    if (mine?.data?.success) setUnread(mine.data.unread || 0);
  }, [token, auth]);

  /** Admins: what's waiting on them (three lists, so checked less often). */
  const refreshPending = useCallback(async () => {
    if (!token || !isAdmin) return;
    const waiting = await loadPending(token).catch(() => null);
    if (waiting) {
      setPending(waiting.items);
      setPendingCount(waiting.count);
    }
  }, [token, isAdmin]);

  /** The list itself (when the bell opens). */
  const refresh = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const [mine, waiting] = await Promise.all([
        axios.get('/api/notifications', auth()),
        isAdmin ? loadPending(token).catch(() => null) : Promise.resolve(null),
      ]);
      setItems(mine.data.items || []);
      setUnread(mine.data.unread || 0);
      setHasMore(!!mine.data.hasMore);
      if (waiting) {
        setPending(waiting.items);
        setPendingCount(waiting.count);
      }
      setError(null);
    } catch {
      setError("Notifications couldn't be loaded. Please try again.");
    } finally {
      setLoading(false);
    }
  }, [token, isAdmin, auth]);

  const loadMore = useCallback(async () => {
    const last = items[items.length - 1];
    if (!last) return;
    const res = await axios.get(`/api/notifications?before=${encodeURIComponent(last.at)}`, auth()).catch(() => null);
    if (!res?.data?.success) return;
    setItems((prev) => {
      const seen = new Set(prev.map((i) => i.id));
      return [...prev, ...(res.data.items as BellItem[]).filter((i) => !seen.has(i.id))];
    });
    setHasMore(!!res.data.hasMore);
  }, [items, auth]);

  const markRead = useCallback(
    async (ids: string[] | 'all') => {
      // Shown as read straight away; the server's count follows
      setItems((prev) => prev.map((i) => (ids === 'all' || ids.includes(i.id) ? { ...i, read: true } : i)));
      if (ids === 'all') setUnread(0);
      const res = await axios.post('/api/notifications/read', ids === 'all' ? { all: true } : { ids }, auth()).catch(() => null);
      if (res?.data?.success) setUnread(res.data.unread || 0);
    },
    [auth]
  );

  useEffect(() => {
    if (!token) {
      setItems([]);
      setUnread(0);
      setPending([]);
      setPendingCount(0);
      return;
    }
    refreshCount();
    refreshPending();
    const tick = () => document.visibilityState === 'visible' && refreshCount();
    const interval = setInterval(tick, 2 * 60 * 1000);
    const pendingInterval = setInterval(() => document.visibilityState === 'visible' && refreshPending(), 5 * 60 * 1000);
    document.addEventListener('visibilitychange', tick);
    // A phone notification arrived while the app is open
    const onWorkerMessage = (e: MessageEvent) => e.data?.type === 'kc-push' && refreshCount();
    navigator.serviceWorker?.addEventListener('message', onWorkerMessage);
    return () => {
      clearInterval(interval);
      clearInterval(pendingInterval);
      document.removeEventListener('visibilitychange', tick);
      navigator.serviceWorker?.removeEventListener('message', onWorkerMessage);
    };
  }, [token, refreshCount, refreshPending]);

  // The app icon shows the same unread number (cleared when signed out)
  useEffect(() => {
    syncAppBadge(token ? unread : 0);
  }, [token, unread]);

  return { items, unread, hasMore, pending, pendingCount, loading, error, refresh, loadMore, markRead };
};

export default useNotifications;
