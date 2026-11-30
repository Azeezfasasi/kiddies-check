'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  BarChart3,
  Users,
  MousePointerClick,
  MailWarning,
  ThumbsDown,
  UserMinus,
  Send,
  Clock,
  AlertCircle,
} from 'lucide-react';
import { campaignAPI } from '@/utils/newsletter-api';
import { useToast } from '../../../components/Toast';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { withFeature } from '@/utils/roles';
import type { ComponentType, ReactNode } from "react";

const STATUS_COLORS = {
  sent: 'bg-green-100 text-green-800',
  scheduled: 'bg-blue-100 text-blue-800',
  draft: 'bg-gray-100 text-gray-800',
  paused: 'bg-yellow-100 text-yellow-800',
  archived: 'bg-red-100 text-red-800',
};

function StatTile({ icon: Icon, label, value, sublabel }: { icon: ComponentType<{ className?: string }>; label: ReactNode; value: ReactNode; sublabel?: ReactNode }) {
  return (
    <div className="bg-white rounded-lg border border-gray-200 p-5">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-xs text-gray-600">{label}</p>
          <p className="text-2xl font-bold text-gray-900 mt-1">{value}</p>
          {sublabel && <p className="text-xs text-gray-500 mt-1">{sublabel}</p>}
        </div>
        <div className="p-2 bg-blue-50 rounded-lg">
          <Icon className="w-5 h-5 text-blue-600" />
        </div>
      </div>
    </div>
  );
}

type Engagement = {
  opened?: boolean;
  opens?: number;
  firstOpenedAt?: string | null;
  lastOpenedAt?: string | null;
  clicked?: boolean;
  bounced?: boolean;
  complained?: boolean;
  unsubscribed?: boolean;
  deliveredAt?: string | null;
};

type RecipientStatus = 'clicked' | 'opened' | 'not-opened' | 'bounced' | 'spam' | 'unsubscribed' | 'pending';

const STATUS_META: Record<RecipientStatus, { label: string; className: string }> = {
  clicked: { label: 'Clicked', className: 'bg-indigo-100 text-indigo-800' },
  opened: { label: 'Opened', className: 'bg-green-100 text-green-800' },
  'not-opened': { label: 'Not opened yet', className: 'bg-gray-100 text-gray-700' },
  bounced: { label: 'Bounced', className: 'bg-red-100 text-red-800' },
  spam: { label: 'Marked as spam', className: 'bg-red-100 text-red-800' },
  unsubscribed: { label: 'Unsubscribed', className: 'bg-amber-100 text-amber-800' },
  pending: { label: 'Sent', className: 'bg-blue-50 text-blue-800' },
};

function recipientStatus(e: Engagement | undefined): RecipientStatus {
  if (!e) return 'pending';
  if (e.bounced) return 'bounced';
  if (e.complained) return 'spam';
  if (e.unsubscribed) return 'unsubscribed';
  if (e.clicked) return 'clicked';
  if (e.opened) return 'opened';
  return 'not-opened';
}

const FILTERS: { key: string; label: string; match: (s: RecipientStatus) => boolean }[] = [
  { key: 'all', label: 'All', match: () => true },
  { key: 'opened', label: 'Opened', match: (s) => s === 'opened' || s === 'clicked' },
  { key: 'clicked', label: 'Clicked', match: (s) => s === 'clicked' },
  { key: 'not-opened', label: 'Not opened', match: (s) => s === 'not-opened' || s === 'pending' },
  { key: 'problems', label: 'Bounced / spam / unsubscribed', match: (s) => s === 'bounced' || s === 'spam' || s === 'unsubscribed' },
];

type ActivityLogRow = {
  _id: string;
  eventType: string;
  createdAt?: string;
  subscriberId?: { email?: string; firstName?: string; lastName?: string } | null;
  metadata?: { engagement?: Engagement };
};

/** One row per recipient, with what they did with the email (read from Brevo). */
function RecipientActivity({ logs, formatDate }: { logs: ActivityLogRow[]; formatDate: (d: string | null | undefined) => string }) {
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');

  const rows = logs
    .filter((l) => l.eventType === 'sent')
    .map((l) => {
      const e = l.metadata?.engagement;
      return {
        id: l._id,
        email: l.subscriberId?.email || 'Unknown',
        name: [l.subscriberId?.firstName, l.subscriberId?.lastName].filter(Boolean).join(' '),
        status: recipientStatus(e),
        opens: e?.opens || 0,
        firstOpenedAt: e?.firstOpenedAt || null,
        lastOpenedAt: e?.lastOpenedAt || null,
      };
    })
    // Most recently engaged first, then everyone else alphabetically
    .sort((a, b) => (b.lastOpenedAt || '').localeCompare(a.lastOpenedAt || '') || a.email.localeCompare(b.email));

  const synced = rows.some((r) => r.status !== 'pending');
  const counts = Object.fromEntries(FILTERS.map((f) => [f.key, rows.filter((r) => f.match(r.status)).length]));
  const active = FILTERS.find((f) => f.key === filter) || FILTERS[0];
  const q = query.trim().toLowerCase();
  const shown = rows.filter((r) => active.match(r.status) && (!q || r.email.toLowerCase().includes(q) || r.name.toLowerCase().includes(q)));

  return (
    <div className="bg-white rounded-lg border border-gray-200 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
        <div>
          <h2 className="text-sm font-semibold text-gray-900">Recipient activity</h2>
          <p className="text-xs text-gray-500 mt-0.5">
            {synced
              ? 'Who opened and clicked, from Brevo. Updated at most every 10 minutes when this page is opened.'
              : 'Opens and clicks appear here once they are read from Brevo.'}
          </p>
        </div>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search email or name"
          aria-label="Search recipients"
          className="w-full sm:w-64 rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
        />
      </div>

      <div className="flex flex-wrap gap-2 mb-4" role="tablist" aria-label="Filter recipients">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            role="tab"
            aria-selected={filter === f.key}
            onClick={() => setFilter(f.key)}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
              filter === f.key ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
            }`}
          >
            {f.label} ({counts[f.key]})
          </button>
        ))}
      </div>

      {rows.length === 0 ? (
        <p className="text-sm text-gray-500 py-4 text-center">No recipients recorded for this campaign.</p>
      ) : shown.length === 0 ? (
        <p className="text-sm text-gray-500 py-4 text-center">No recipients match.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th className="px-4 py-2 text-left font-semibold text-gray-700">Recipient</th>
                <th className="px-4 py-2 text-left font-semibold text-gray-700">Status</th>
                <th className="px-4 py-2 text-left font-semibold text-gray-700">Opens</th>
                <th className="px-4 py-2 text-left font-semibold text-gray-700">First opened</th>
                <th className="px-4 py-2 text-left font-semibold text-gray-700">Last opened</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {shown.map((r) => (
                <tr key={r.id}>
                  <td className="px-4 py-2">
                    <span className="block text-gray-800">{r.email}</span>
                    {r.name && <span className="block text-xs text-gray-500">{r.name}</span>}
                  </td>
                  <td className="px-4 py-2">
                    <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_META[r.status].className}`}>
                      {STATUS_META[r.status].label}
                    </span>
                  </td>
                  <td className="px-4 py-2 text-gray-700 tabular-nums">{r.opens || '—'}</td>
                  <td className="px-4 py-2 whitespace-nowrap text-gray-500">{r.firstOpenedAt ? formatDate(r.firstOpenedAt) : '—'}</td>
                  <td className="px-4 py-2 whitespace-nowrap text-gray-500">{r.lastOpenedAt ? formatDate(r.lastOpenedAt) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {synced && (
        <p className="mt-3 text-xs text-gray-500">
          An open is counted when the email&apos;s pictures load, so people whose email app blocks pictures may show as &ldquo;Not opened yet&rdquo; even if they read it.
        </p>
      )}
    </div>
  );
}

export default function CampaignAnalyticsPage() {
  const params = useParams();
  const { addToast } = useToast();
  const campaignId = params?.id;

  const [campaign, setCampaign] = useState(null);
  const [analytics, setAnalytics] = useState(null);
  const [activityLogs, setActivityLogs] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  const formatDate = (date) => {
    if (!date) return '—';
    return new Date(date).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const fetchData = useCallback(async () => {
    if (!campaignId) return;
    setIsLoading(true);
    setNotFound(false);
    try {
      const token = localStorage.getItem('authToken');
      const [campaignRes, analyticsRes] = await Promise.all([
        campaignAPI.get(campaignId, token),
        campaignAPI.getAnalytics(campaignId, token),
      ]);

      if (campaignRes.success && campaignRes.campaign) {
        setCampaign(campaignRes.campaign);
      } else {
        setNotFound(true);
      }

      if (analyticsRes.success) {
        setAnalytics(analyticsRes.analytics);
        setActivityLogs(analyticsRes.activityLogs || []);
      }
    } catch (error) {
      addToast('Error loading campaign analytics: ' + error.message, 'error');
      setNotFound(true);
    } finally {
      setIsLoading(false);
    }
  }, [campaignId, addToast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  return (
    <ProtectedRoute allowedRoles={withFeature(['admin'], 'newsletter')}>
      <div className="space-y-6">
        <Link
          href="/dashboard/all-newsletters"
          className="inline-flex items-center gap-2 text-sm font-medium text-blue-600 hover:text-blue-700"
        >
          <ArrowLeft className="w-4 h-4" /> Back to All Newsletters
        </Link>

        {isLoading ? (
          <div className="flex items-center justify-center py-20">
            <div className="text-center">
              <div className="w-12 h-12 border-4 border-blue-200 border-t-blue-600 rounded-full animate-spin mx-auto mb-4"></div>
              <p className="text-gray-600">Loading analytics...</p>
            </div>
          </div>
        ) : notFound || !campaign ? (
          <div className="text-center py-20 bg-white rounded-lg border border-gray-200">
            <AlertCircle className="w-12 h-12 text-gray-400 mx-auto mb-4" />
            <p className="text-gray-600 font-medium">Campaign not found</p>
            <p className="text-sm text-gray-500 mt-1">
              It may have been deleted, or the link is incorrect.
            </p>
          </div>
        ) : (
          <>
            {/* Header */}
            <div className="bg-white rounded-lg border border-gray-200 p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h1 className="text-xl md:text-2xl font-bold text-gray-900 flex items-center gap-2">
                    <BarChart3 className="w-6 h-6 text-blue-600" />
                    {campaign.subject || campaign.title || 'Untitled Campaign'}
                  </h1>
                  <p className="text-sm text-gray-600 mt-2 capitalize">
                    {campaign.campaignType || 'standard'} campaign
                  </p>
                </div>
                <span
                  className={`px-3 py-1 rounded-full text-xs font-semibold capitalize ${
                    STATUS_COLORS[campaign.status] || 'bg-gray-100 text-gray-800'
                  }`}
                >
                  {campaign.status || 'unknown'}
                </span>
              </div>

              <div className="flex flex-wrap gap-6 mt-4 pt-4 border-t border-gray-100 text-sm text-gray-600">
                {campaign.sentAt ? (
                  <span className="flex items-center gap-2">
                    <Send className="w-4 h-4 text-green-600" /> Sent {formatDate(campaign.sentAt)}
                  </span>
                ) : campaign.scheduledFor ? (
                  <span className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-blue-600" /> Scheduled for{' '}
                    {formatDate(campaign.scheduledFor)}
                  </span>
                ) : (
                  <span className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-gray-400" /> Not sent yet
                  </span>
                )}
              </div>
            </div>

            {/* Stats */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <StatTile icon={Users} label="Recipients" value={analytics?.totalSent || 0} />
              <StatTile
                icon={BarChart3}
                label="Opens"
                value={analytics?.opens || 0}
                sublabel={`${analytics?.openRate || 0}% open rate`}
              />
              <StatTile
                icon={MousePointerClick}
                label="Clicks"
                value={analytics?.clicks || 0}
                sublabel={`${analytics?.clickRate || 0}% click rate`}
              />
              <StatTile
                icon={MailWarning}
                label="Bounces"
                value={analytics?.bounces || 0}
                sublabel={`${analytics?.bounceRate || 0}% bounce rate`}
              />
              <StatTile
                icon={ThumbsDown}
                label="Complaints"
                value={analytics?.complaints || 0}
                sublabel={`${analytics?.complaintRate || 0}% complaint rate`}
              />
              <StatTile
                icon={UserMinus}
                label="Unsubscribes"
                value={analytics?.unsubscribes || 0}
                sublabel={`${analytics?.unsubscribeRate || 0}% unsubscribe rate`}
              />
            </div>

            {/* Content preview */}
            <div className="bg-white rounded-lg border border-gray-200 p-6">
              <h2 className="text-sm font-semibold text-gray-900 mb-3">Content</h2>
              <div
                className="text-sm text-gray-700 border border-gray-100 rounded-lg p-4 bg-gray-50 max-h-96 overflow-y-auto"
                dangerouslySetInnerHTML={{ __html: campaign.htmlContent || campaign.content || '<p>No content</p>' }}
              />
            </div>

            {/* Recipient activity */}
            <RecipientActivity logs={activityLogs} formatDate={formatDate} />
          </>
        )}
      </div>
    </ProtectedRoute>
  );
}
