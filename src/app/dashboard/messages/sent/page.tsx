"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "react-hot-toast";
import { ArrowLeft, CheckCircle2, Circle, Clock, Loader, PenSquare, Send, XCircle, AlertTriangle } from "lucide-react";
import MessageView from "@/components/messages/MessageView";

const STATUS = {
  sent: { label: "Sent", className: "bg-green-100 text-green-800", Icon: CheckCircle2 },
  scheduled: { label: "Scheduled", className: "bg-blue-100 text-blue-800", Icon: Clock },
  queued: { label: "Sending", className: "bg-blue-100 text-blue-800", Icon: Send },
  sending: { label: "Sending", className: "bg-blue-100 text-blue-800", Icon: Send },
  failed: { label: "Failed", className: "bg-red-100 text-red-800", Icon: AlertTriangle },
  cancelled: { label: "Cancelled", className: "bg-gray-100 text-gray-700", Icon: XCircle },
};

const ROLE_LABELS = {
  teacher: "Teachers",
  "learning-specialist": "Learning specialists",
  "school-leader": "School leaders",
  parent: "Parents",
  staff: "Other staff",
};

const audienceText = (m) => {
  const roles = (m.audience?.roles || []).map((r) => ROLE_LABELS[r] || r).join(", ");
  const classes = (m.audience?.classIds || []).map((c) => [c.name, c.section].filter(Boolean).join(" ")).join(", ");
  return classes ? `${roles} · ${classes}` : `${roles} · whole school`;
};

function StatusChip({ status }: { status: string }) {
  const s = STATUS[status] || STATUS.sent;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${s.className}`}>
      <s.Icon className="h-3.5 w-3.5" aria-hidden="true" /> {s.label}
    </span>
  );
}

export default function SentMessagesPage() {
  const [schoolId, setSchoolId] = useState("");
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId] = useState<string | null>(null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    setSchoolId(localStorage.getItem("activeSchoolId") || localStorage.getItem("schoolId") || "");
  }, []);

  const load = useCallback(async () => {
    if (!schoolId) return;
    try {
      const res = await fetch(`/api/messages?schoolId=${schoolId}`);
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || "Failed to load sent messages");
      setMessages(data.messages || []);
    } catch (error) {
      toast.error(error.message);
    } finally {
      setLoading(false);
    }
  }, [schoolId]);

  useEffect(() => {
    load();
  }, [load]);

  const open = async (id: string) => {
    setOpenId(id);
    setDetail(null);
    setDetailLoading(true);
    try {
      const res = await fetch(`/api/messages/${id}`);
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || "Failed to open message");
      setDetail(data);
    } catch (error) {
      toast.error(error.message);
    } finally {
      setDetailLoading(false);
    }
  };

  const cancel = async (id: string) => {
    if (!window.confirm("Cancel this scheduled message? It won't be sent.")) return;
    setCancelling(true);
    try {
      const res = await fetch(`/api/messages/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancel" }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || "Failed to cancel");
      toast.success("Scheduled message cancelled");
      await load();
      await open(id);
    } catch (error) {
      toast.error(error.message);
    } finally {
      setCancelling(false);
    }
  };

  const message = detail?.message;
  const stats = detail?.stats;

  return (
    <div className="min-h-screen bg-gray-50 px-4 py-4 sm:p-6">
      <div className="mx-auto max-w-6xl">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-gray-900 sm:text-2xl">Sent messages</h1>
            <p className="text-sm text-gray-600">Messages sent from your school, with who has read them</p>
          </div>
          <Link
            href="/dashboard/messages/compose"
            className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
            <PenSquare className="h-4 w-4" aria-hidden="true" /> New message
          </Link>
        </div>

        {loading ? (
          <div className="flex justify-center py-24">
            <Loader className="h-8 w-8 animate-spin text-blue-600" />
          </div>
        ) : messages.length === 0 ? (
          <div className="rounded-xl border border-gray-200 bg-white p-12 text-center shadow-sm">
            <p className="font-medium text-gray-800">No messages sent yet</p>
            <Link href="/dashboard/messages/compose" className="mt-2 inline-block text-sm font-medium text-blue-700 hover:underline">
              Write your first message
            </Link>
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-5">
            <ul className={`min-w-0 divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm lg:col-span-2 ${openId ? "hidden lg:block" : ""}`}>
              {messages.map((m) => (
                <li key={m._id}>
                  <button
                    type="button"
                    onClick={() => open(m._id)}
                    className={`w-full px-4 py-3 text-left transition ${m._id === openId ? "bg-blue-50" : "hover:bg-gray-50"}`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-semibold text-gray-900">{m.subject}</span>
                      <StatusChip status={m.status} />
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-gray-500">{audienceText(m)}</span>
                    <span className="mt-1 block text-xs text-gray-500">
                      {m.status === "scheduled"
                        ? `Sends ${new Date(m.scheduledFor).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}`
                        : m.status === "sent"
                          ? `${new Date(m.sentAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })} · read by ${m.readCount} of ${m.recipientCount}`
                          : new Date(m.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
                      {m.sender && ` · ${[m.sender.firstName, m.sender.lastName].filter(Boolean).join(" ")}`}
                    </span>
                  </button>
                </li>
              ))}
            </ul>

            <div className={`min-w-0 lg:col-span-3 ${openId ? "" : "hidden lg:block"}`}>
              <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm sm:p-6">
                {openId && (
                  <button type="button" onClick={() => setOpenId(null)} className="mb-4 flex items-center gap-1 text-sm font-medium text-gray-600 hover:text-gray-900 lg:hidden">
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" /> All sent messages
                  </button>
                )}
                {!openId ? (
                  <p className="py-16 text-center text-sm text-gray-500">Select a message to see it and who has read it.</p>
                ) : detailLoading || !message ? (
                  <div className="flex justify-center py-16">
                    <Loader className="h-6 w-6 animate-spin text-blue-600" />
                  </div>
                ) : (
                  <div className="space-y-6">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusChip status={message.status} />
                      <span className="text-xs text-gray-500">{audienceText(message)}</span>
                      {message.status === "scheduled" && (
                        <button
                          type="button"
                          onClick={() => cancel(message._id)}
                          disabled={cancelling}
                          className="ml-auto rounded-lg border border-red-200 px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                        >
                          {cancelling ? "Cancelling…" : "Cancel scheduled message"}
                        </button>
                      )}
                    </div>
                    {message.status === "failed" && message.error && (
                      <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800">This message couldn&apos;t be sent: {message.error}</p>
                    )}

                    {stats && message.status === "sent" && (
                      <div className="rounded-xl border border-gray-200 p-4">
                        <p className="text-sm text-gray-700">
                          Read by <strong>{stats.read}</strong> of <strong>{stats.total}</strong>
                          {message.emailedCount ? ` · emailed to ${message.emailedCount}` : ""}
                        </p>
                        <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-gray-100" role="img" aria-label={`${stats.read} of ${stats.total} read`}>
                          <div className="h-full rounded-full bg-blue-600" style={{ width: `${stats.total ? (stats.read / stats.total) * 100 : 0}%` }} />
                        </div>
                        {stats.byRole.length > 1 && (
                          <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-gray-600">
                            {stats.byRole.map((r) => (
                              <li key={r.label}>
                                {r.label}: <span className="font-medium text-gray-900">{r.read}/{r.total}</span> read
                              </li>
                            ))}
                          </ul>
                        )}
                        {stats.recipients.length > 0 && (
                          <details className="mt-3">
                            <summary className="cursor-pointer text-sm font-medium text-blue-700">Show recipients</summary>
                            <ul className="mt-2 max-h-72 divide-y divide-gray-100 overflow-y-auto text-sm">
                              {stats.recipients.map((r, i) => (
                                <li key={`${r.name}-${i}`} className="flex items-center justify-between gap-3 py-1.5">
                                  <span className="min-w-0 truncate">
                                    {r.name} <span className="text-xs text-gray-500">· {ROLE_LABELS[r.role] || r.role}</span>
                                  </span>
                                  {r.readAt ? (
                                    <span className="flex shrink-0 items-center gap-1 text-xs text-green-700">
                                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Read
                                    </span>
                                  ) : (
                                    <span className="flex shrink-0 items-center gap-1 text-xs text-gray-500">
                                      <Circle className="h-3.5 w-3.5" aria-hidden="true" /> Not yet
                                    </span>
                                  )}
                                </li>
                              ))}
                            </ul>
                          </details>
                        )}
                      </div>
                    )}

                    <MessageView
                      subject={message.subject}
                      senderName={message.sender ? `${message.sender.firstName || ""} ${message.sender.lastName || ""}`.trim() : ""}
                      schoolName={message.school?.name}
                      sentAt={message.sentAt || message.scheduledFor || message.createdAt}
                      bodyHtml={message.bodyHtml}
                      event={message.event}
                      attachments={message.attachments}
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
