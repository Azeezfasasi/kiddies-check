"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CalendarDays, Inbox, Loader, Paperclip, PenSquare } from "lucide-react";
import { toast } from "react-hot-toast";
import MessageView from "@/components/messages/MessageView";

interface InboxItem {
  _id: string;
  subject: string;
  preview: string;
  senderName: string;
  schoolName: string;
  event?: { date?: string | null; venue?: string } | null;
  attachmentCount: number;
  sentAt: string;
  readAt: string | null;
}

const shortDate = (d: string) => {
  const date = new Date(d);
  const today = new Date();
  return date.toDateString() === today.toDateString()
    ? date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
    : date.toLocaleDateString(undefined, { day: "numeric", month: "short" });
};

export default function InboxPage() {
  const [items, setItems] = useState<InboxItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId] = useState<string | null>(null);
  const [opened, setOpened] = useState(null);
  const [openLoading, setOpenLoading] = useState(false);
  const [canSend, setCanSend] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/messages/inbox");
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || "Failed to load messages");
      setItems(data.messages || []);
    } catch (error) {
      toast.error(error.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const schoolId = localStorage.getItem("activeSchoolId") || localStorage.getItem("schoolId");
    if (schoolId) {
      fetch(`/api/messages/options?schoolId=${schoolId}`)
        .then((r) => r.json())
        .then((d) => setCanSend(Boolean(d?.canSend)))
        .catch(() => {});
    }
  }, [load]);

  const openMessage = async (id: string) => {
    setOpenId(id);
    setOpened(null);
    setOpenLoading(true);
    try {
      const res = await fetch(`/api/messages/${id}`);
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || "Failed to open message");
      setOpened(data.message);
      setItems((prev) => prev.map((m) => (m._id === id && !m.readAt ? { ...m, readAt: new Date().toISOString() } : m)));
      // Let the menu badge refresh its unread count
      window.dispatchEvent(new Event("messages:read"));
    } catch (error) {
      toast.error(error.message);
    } finally {
      setOpenLoading(false);
    }
  };

  const unread = items.filter((m) => !m.readAt).length;

  return (
    <div className="min-h-screen bg-gray-50 px-4 py-4 sm:p-6">
      <div className="mx-auto max-w-6xl">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-gray-900 sm:text-2xl">Messages</h1>
            <p className="text-sm text-gray-600">
              Announcements from your school{unread > 0 ? ` · ${unread} unread` : ""}
            </p>
          </div>
          {canSend && (
            <Link
              href="/dashboard/messages/compose"
              className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
            >
              <PenSquare className="h-4 w-4" aria-hidden="true" /> New message
            </Link>
          )}
        </div>

        {loading ? (
          <div className="flex justify-center py-24">
            <Loader className="h-8 w-8 animate-spin text-blue-600" />
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-xl border border-gray-200 bg-white p-12 text-center shadow-sm">
            <Inbox className="mx-auto mb-3 h-12 w-12 text-gray-300" aria-hidden="true" />
            <p className="font-medium text-gray-800">No messages yet</p>
            <p className="mt-1 text-sm text-gray-500">Announcements from your school will appear here, and you&apos;ll get a copy by email.</p>
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-5">
            {/* List (hidden on phones while a message is open) */}
            <ul
              className={`min-w-0 divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm lg:col-span-2 ${
                openId ? "hidden lg:block" : ""
              }`}
            >
              {items.map((m) => {
                const isOpen = m._id === openId;
                const isUnread = !m.readAt;
                return (
                  <li key={m._id}>
                    <button
                      type="button"
                      onClick={() => openMessage(m._id)}
                      className={`flex w-full gap-3 px-4 py-3 text-left transition ${isOpen ? "bg-blue-50" : "hover:bg-gray-50"}`}
                    >
                      <span className={`mt-2 h-2 w-2 shrink-0 rounded-full ${isUnread ? "bg-blue-600" : "bg-transparent"}`} aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-2">
                          <span className={`truncate text-sm ${isUnread ? "font-semibold text-gray-900" : "text-gray-700"}`}>{m.senderName}</span>
                          <span className="shrink-0 text-xs text-gray-500">{shortDate(m.sentAt)}</span>
                        </span>
                        <span className={`block truncate text-sm ${isUnread ? "font-semibold text-gray-900" : "text-gray-800"}`}>
                          {isUnread && <span className="sr-only">Unread: </span>}
                          {m.subject}
                        </span>
                        <span className="block truncate text-xs text-gray-500">{m.preview}</span>
                        {(m.event?.date || m.attachmentCount > 0) && (
                          <span className="mt-1 flex items-center gap-3 text-xs text-gray-500">
                            {m.event?.date && (
                              <span className="flex items-center gap-1">
                                <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                                {new Date(m.event.date).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
                              </span>
                            )}
                            {m.attachmentCount > 0 && (
                              <span className="flex items-center gap-1">
                                <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
                                {m.attachmentCount}
                              </span>
                            )}
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>

            {/* Open message */}
            <div className={`min-w-0 lg:col-span-3 ${openId ? "" : "hidden lg:block"}`}>
              <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm sm:p-6">
                {openId && (
                  <button
                    type="button"
                    onClick={() => setOpenId(null)}
                    className="mb-4 flex items-center gap-1 text-sm font-medium text-gray-600 hover:text-gray-900 lg:hidden"
                  >
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" /> All messages
                  </button>
                )}
                {!openId ? (
                  <p className="py-16 text-center text-sm text-gray-500">Select a message to read it.</p>
                ) : openLoading || !opened ? (
                  <div className="flex justify-center py-16">
                    <Loader className="h-6 w-6 animate-spin text-blue-600" />
                  </div>
                ) : (
                  <MessageView
                    subject={opened.subject}
                    senderName={opened.sender ? `${opened.sender.firstName || ""} ${opened.sender.lastName || ""}`.trim() : ""}
                    schoolName={opened.school?.name}
                    sentAt={opened.sentAt || opened.createdAt}
                    bodyHtml={opened.bodyHtml}
                    event={opened.event}
                    attachments={opened.attachments}
                  />
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
