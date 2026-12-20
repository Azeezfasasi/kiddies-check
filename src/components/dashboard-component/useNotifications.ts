'use client';

import { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import { useAuth } from '@/context/AuthContext';

const useNotifications = () => {
  const { token, user } = useAuth();
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const fetchNotifications = useCallback(async () => {
      try {
        if (!token || !['admin'].includes(user?.role)) {
          setNotifications([]);
          setUnreadCount(0);
          setLoading(false);
          return;
        }

        setLoading(true);

        // Fetch pending registrations
        const registrationsRes = await axios.get('/api/admin/registrations', {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });
        const registrations = registrationsRes.data.registrations || [];
        const pendingRegistrations = registrations.filter(
          r => r.approvalStatus?.toLowerCase() === 'pending'
        );

        // Contact messages waiting for a reply: the count and the newest 10, not every message
        const contactsRes = await axios.get('/api/contact/pending');
        const pendingContacts = contactsRes.data.items || [];
        const contactCount = contactsRes.data.count || 0;

        // Demo requests waiting for a reply, the same way. Fetched on its own so one failing list
        // doesn't empty the whole bell.
        const quotesRes = await axios.get('/api/quote/pending', { headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
        const pendingDemos = quotesRes?.data?.items || [];
        const demoCount = quotesRes?.data?.count || 0;

        // Combine notifications
        const combinedNotifications = [
          ...pendingDemos.map(q => ({
            id: `demo-${q._id}`,
            type: 'demo',
            title: q.type === 'demo' ? 'New demo request' : 'New quote request',
            message: `${q.name || 'Someone'}${q.company ? ` from ${q.company}` : ''}${q.demo?.location ? ` (${q.demo.location})` : ''}`,
            time: new Date(q.createdAt).toLocaleDateString(),
            sortAt: new Date(q.createdAt).getTime(),
            link: '/dashboard/quote-requests',
            icon: '📅',
          })),
          ...pendingRegistrations.map(registration => ({
            id: `registration-${registration._id}`,
            type: 'registration',
            title: 'Pending Registration',
            message: `${registration.firstName} ${registration.lastName} (${registration.school || 'Unknown School'})`,
            time: new Date(registration.createdAt).toLocaleDateString(),
            sortAt: new Date(registration.createdAt).getTime(),
            link: '/dashboard/manage-registration',
            icon: '👤',
          })),
          ...pendingContacts.map(contact => ({
            id: `contact-${contact._id}`,
            type: 'contact',
            title: 'Pending Contact Response',
            message: `Message from ${contact.fullName || contact.name || 'Unknown'}`,
            time: new Date(contact.createdAt).toLocaleDateString(),
            sortAt: new Date(contact.createdAt).getTime(),
            link: '/dashboard/contact-form-responses',
            icon: '💬',
          })),
        ];

        // Sort by most recent
        combinedNotifications.sort((a, b) => (b.sortAt || 0) - (a.sortAt || 0));

        setNotifications(combinedNotifications.slice(0, 10)); // Show last 10
        // Every pending item counts, including those past the newest 10 that are listed
        setUnreadCount(pendingRegistrations.length + contactCount + demoCount);
        setError(null);
      } catch (err) {
        console.error('Error fetching notifications:', err);
        setError('Failed to load notifications');
      } finally {
        setLoading(false);
      }
  }, [token, user?.role]);

  useEffect(() => {
    fetchNotifications();
    // Background refresh; opening the bell also refreshes (see `refresh`)
    const interval = setInterval(() => document.visibilityState === "visible" && fetchNotifications(), 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, [fetchNotifications]);

  return {
    notifications,
    unreadCount,
    loading,
    error,
    refresh: fetchNotifications,
  };
};

export default useNotifications;
