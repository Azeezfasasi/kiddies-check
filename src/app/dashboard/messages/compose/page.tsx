"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "react-hot-toast";
import { CalendarDays, Eye, Loader, Paperclip, Send, Clock, Trash2, Users, X } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import RichTextEditor from "../../components/RichTextEditor";
import MessageView from "@/components/messages/MessageView";
import { ConfirmDialog } from "@/components/dashboard-ui";

interface Options {
  canSend: boolean;
  scope: "school" | "class" | null;
  roles: { value: string; label: string }[];
  classes: { _id: string; name: string }[];
}

interface Attachment {
  url: string;
  name: string;
  type: string;
  size: number;
  publicId: string;
}

const MAX_FILES = 10;
const MAX_FILE_BYTES = 3 * 1024 * 1024; // the upload goes through a 4.5MB request limit as base64
const ACCEPT = ".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.xls,.xlsx";

const readAsDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error("Couldn't read the file"));
    reader.readAsDataURL(file);
  });

// The earliest time a message can be scheduled for, as a datetime-local value
const minScheduleValue = () => {
  const d = new Date(Date.now() + 5 * 60 * 1000);
  d.setSeconds(0, 0);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

export default function ComposeMessagePage() {
  const router = useRouter();
  const { user, token } = useAuth();
  const [schoolId, setSchoolId] = useState("");
  const [schoolName, setSchoolName] = useState("");
  const [options, setOptions] = useState<Options | null>(null);
  const [loading, setLoading] = useState(true);

  const [subject, setSubject] = useState("");
  const [bodyHtml, setBodyHtml] = useState("");
  const [roles, setRoles] = useState<string[]>([]);
  const [wholeSchool, setWholeSchool] = useState(true);
  const [classIds, setClassIds] = useState<string[]>([]);
  const [showEvent, setShowEvent] = useState(false);
  const [event, setEvent] = useState({ date: "", time: "", venue: "" });
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [schedule, setSchedule] = useState(false);
  const [scheduledFor, setScheduledFor] = useState("");
  const [audience, setAudience] = useState<{ total: number; withoutEmail?: number; byRole: { label: string; count: number }[]; note?: string } | null>(null);
  const [counting, setCounting] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [confirmSend, setConfirmSend] = useState<{ count: number; when: string } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const id = localStorage.getItem("activeSchoolId") || localStorage.getItem("schoolId") || "";
    setSchoolId(id);
    setSchoolName(localStorage.getItem("schoolName") || "");
  }, []);

  useEffect(() => {
    if (!schoolId) return;
    const load = async () => {
      try {
        const res = await fetch(`/api/messages/options?schoolId=${schoolId}`);
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.message || "Failed to load");
        setOptions(data);
        if (data.scope === "class") setWholeSchool(false);
      } catch (error) {
        toast.error(error.message);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [schoolId]);

  const targetClasses = useMemo(() => (wholeSchool ? [] : classIds), [wholeSchool, classIds]);

  // Live recipient count
  useEffect(() => {
    if (!options?.canSend || roles.length === 0 || (!wholeSchool && classIds.length === 0)) {
      setAudience(null);
      return;
    }
    const timer = setTimeout(async () => {
      setCounting(true);
      try {
        const res = await fetch("/api/messages/audience", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ schoolId, roles, classIds: targetClasses }),
        });
        const data = await res.json();
        if (res.ok && data.success) setAudience(data);
      } finally {
        setCounting(false);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [options, roles, wholeSchool, classIds, targetClasses, schoolId]);

  const toggle = (list: string[], value: string) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

  const uploadFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const room = MAX_FILES - attachments.length;
    const chosen = [...files].slice(0, room);
    if (files.length > room) toast.error(`You can attach up to ${MAX_FILES} files`);
    setUploading(true);
    try {
      for (const file of chosen) {
        if (file.size > MAX_FILE_BYTES) {
          toast.error(`${file.name} is larger than 3MB`);
          continue;
        }
        const res = await fetch("/api/cloudinary", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ fileData: await readAsDataUrl(file), folderName: "rayob/school-messages" }),
        });
        const data = await res.json();
        if (!res.ok || !data.url) {
          toast.error(`Couldn't upload ${file.name}`);
          continue;
        }
        setAttachments((prev) => [...prev, { url: data.url, name: file.name, type: file.type, size: file.size, publicId: data.publicId }]);
      }
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  const removeAttachment = (a: Attachment) => {
    setAttachments((prev) => prev.filter((x) => x.url !== a.url));
    if (a.publicId) {
      fetch("/api/cloudinary", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ publicId: a.publicId }),
      }).catch(() => {});
    }
  };

  // First press checks the message and asks for confirmation; the dialog then sends it
  const send = async (confirmed = false) => {
    if (!subject.trim()) return toast.error("Add a subject");
    if (!bodyHtml.replace(/<[^>]*>/g, "").trim() && !/<img/i.test(bodyHtml)) return toast.error("Write a message");
    if (roles.length === 0) return toast.error("Choose who to send it to");
    if (!wholeSchool && classIds.length === 0) return toast.error("Choose at least one class");
    if (schedule && !scheduledFor) return toast.error("Choose when to send it");
    if (uploading) return toast.error("Wait for the attachments to finish uploading");

    const count = audience?.total ?? 0;
    if (count === 0) return toast.error("Nobody matches the groups and classes you chose");
    const when = schedule ? `on ${new Date(scheduledFor).toLocaleString()}` : "now";
    if (!confirmed) {
      setConfirmSend({ count, when });
      return;
    }
    setConfirmSend(null);

    setSending(true);
    try {
      const res = await fetch("/api/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          schoolId,
          subject,
          bodyHtml,
          audience: { roles, classIds: targetClasses },
          event: showEvent ? event : null,
          attachments,
          scheduledFor: schedule ? new Date(scheduledFor).toISOString() : null,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || "Failed to send");
      toast.success(schedule ? `Scheduled for ${new Date(scheduledFor).toLocaleString()}` : data.message);
      router.push("/dashboard/messages/sent");
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSending(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-24">
        <Loader className="h-8 w-8 animate-spin text-kc-navy" />
      </div>
    );
  }

  if (!options?.canSend) {
    return (
      <div className="px-4 py-6 sm:p-6">
        <div className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <p className="font-medium text-kc-ink">You can&apos;t send messages at this school</p>
          <p className="mt-1 text-sm text-slate-600">
            School leaders and learning specialists can message anyone at the school. Teachers can message the parents and teachers of the classes they teach.
          </p>
          <Link href="/dashboard/messages" className="mt-4 inline-block text-sm font-medium text-kc-navy hover:underline">
            Go to your inbox
          </Link>
        </div>
      </div>
    );
  }

  const senderName = user ? `${user.firstName || ""} ${user.lastName || ""}`.trim() : "";
  const labelClass = "mb-1.5 block text-sm font-medium text-slate-700";
  const inputClass = "w-full rounded-lg border border-slate-200 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-kc-navy/20";

  return (
    <div>
      <div className="mx-auto max-w-4xl space-y-5">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-kc-ink sm:text-3xl">New message</h1>
          <p className="text-sm text-slate-600">
            {options.scope === "school"
              ? "Send an announcement to groups in your school. Recipients see it in their Messages inbox and get it by email."
              : "Message the parents and teachers of the classes you teach. They see it in their Messages inbox and get it by email."}
          </p>
        </div>

        {/* Recipients */}
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <h2 className="mb-3 font-semibold text-kc-ink">To</h2>
          <div className="flex flex-wrap gap-2">
            {options.roles.map((r) => {
              const on = roles.includes(r.value);
              return (
                <button
                  key={r.value}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setRoles(toggle(roles, r.value))}
                  className={`rounded-full border px-3 py-1.5 text-sm font-medium transition ${
                    on ? "border-kc-navy bg-kc-navy text-white" : "border-slate-200 bg-white text-slate-700 hover:border-blue-400"
                  }`}
                >
                  {r.label}
                </button>
              );
            })}
          </div>

          <div className="mt-4">
            {options.scope === "school" && (
              <div className="mb-2 flex flex-wrap gap-4 text-sm">
                <label className="flex items-center gap-2">
                  <input type="radio" checked={wholeSchool} onChange={() => setWholeSchool(true)} /> Whole school
                </label>
                <label className="flex items-center gap-2">
                  <input type="radio" checked={!wholeSchool} onChange={() => setWholeSchool(false)} /> Selected classes
                </label>
              </div>
            )}
            {!wholeSchool && (
              <>
                <p className="mb-2 text-xs text-slate-500">
                  {options.scope === "class" ? "Your classes" : "Classes"}: parents and teachers of these classes get it.
                  {options.scope === "school" && " Learning specialists, school leaders and staff aren't limited by class."}
                </p>
                <div className="flex flex-wrap gap-2">
                  {options.classes.map((c) => {
                    const on = classIds.includes(c._id);
                    return (
                      <button
                        key={c._id}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setClassIds(toggle(classIds, c._id))}
                        className={`rounded-lg border px-3 py-1.5 text-sm transition ${
                          on ? "border-kc-navy bg-kc-sky/60 font-medium text-kc-navy" : "border-slate-200 bg-white text-slate-700 hover:border-blue-400"
                        }`}
                      >
                        {c.name}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          <div className="mt-4 flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700" aria-live="polite">
            <Users className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
            {counting ? (
              <span>Counting recipients…</span>
            ) : audience ? (
              <span>
                <strong>{audience.total}</strong> {audience.total === 1 ? "person" : "people"}
                {audience.byRole.length > 0 && ` (${audience.byRole.map((b) => `${b.count} ${b.label.toLowerCase()}`).join(", ")})`}
                {audience.withoutEmail ? ` · ${audience.withoutEmail} without an email address will only see it in their inbox` : ""}
              </span>
            ) : (
              <span>Choose who to send it to</span>
            )}
          </div>
        </section>

        {/* Message */}
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <div>
            <label htmlFor="subject" className={labelClass}>Subject</label>
            <input
              id="subject"
              value={subject}
              maxLength={200}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="e.g. Parent–Teacher Meeting this Saturday"
              className={inputClass}
            />
          </div>
          <div>
            <p className={labelClass}>Message</p>
            <RichTextEditor value={bodyHtml} onChange={setBodyHtml} placeholder="Write your message…" uploadToken={token} />
          </div>

          {/* Event */}
          <div className="rounded-lg border border-slate-200">
            <label className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3">
              <span className="flex items-center gap-2 text-sm font-medium text-kc-ink">
                <CalendarDays className="h-4 w-4 text-slate-500" aria-hidden="true" /> Add event details (date, time, venue)
              </span>
              <input type="checkbox" checked={showEvent} onChange={(e) => setShowEvent(e.target.checked)} className="h-4 w-4" />
            </label>
            {showEvent && (
              <div className="grid gap-3 border-t border-slate-100 p-4 sm:grid-cols-3">
                <div>
                  <label htmlFor="event-date" className={labelClass}>Date</label>
                  <input id="event-date" type="date" value={event.date} onChange={(e) => setEvent({ ...event, date: e.target.value })} className={inputClass} />
                </div>
                <div>
                  <label htmlFor="event-time" className={labelClass}>Time</label>
                  <input id="event-time" value={event.time} maxLength={60} onChange={(e) => setEvent({ ...event, time: e.target.value })} placeholder="e.g. 10:00 AM – 12:00 PM" className={inputClass} />
                </div>
                <div>
                  <label htmlFor="event-venue" className={labelClass}>Venue</label>
                  <input id="event-venue" value={event.venue} maxLength={200} onChange={(e) => setEvent({ ...event, venue: e.target.value })} placeholder="e.g. School hall" className={inputClass} />
                </div>
              </div>
            )}
          </div>

          {/* Attachments */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium text-slate-700">Attachments</p>
              <button
                type="button"
                onClick={() => fileInput.current?.click()}
                disabled={uploading || attachments.length >= MAX_FILES}
                className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {uploading ? <Loader className="h-4 w-4 animate-spin" /> : <Paperclip className="h-4 w-4" />}
                {uploading ? "Uploading…" : "Attach files"}
              </button>
              <input ref={fileInput} type="file" multiple accept={ACCEPT} className="hidden" onChange={(e) => uploadFiles(e.target.files)} />
            </div>
            <p className="mt-1 text-xs text-slate-500">PDF, images, Word or Excel · up to {MAX_FILES} files, 3MB each</p>
            {attachments.length > 0 && (
              <ul className="mt-2 space-y-2">
                {attachments.map((a) => (
                  <li key={a.url} className="flex items-center gap-3 rounded-lg border border-slate-200 px-3 py-2 text-sm">
                    <Paperclip className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">{a.name}</span>
                    <button type="button" onClick={() => removeAttachment(a)} className="text-red-600 hover:text-red-800" aria-label={`Remove ${a.name}`}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* Delivery */}
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <h2 className="mb-3 font-semibold text-kc-ink">When</h2>
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2">
              <input type="radio" checked={!schedule} onChange={() => setSchedule(false)} /> Send now
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" checked={schedule} onChange={() => setSchedule(true)} /> Schedule for later
            </label>
          </div>
          {schedule && (
            <div className="mt-3 max-w-xs">
              <label htmlFor="schedule-at" className={labelClass}>Send on</label>
              <input
                id="schedule-at"
                type="datetime-local"
                min={minScheduleValue()}
                value={scheduledFor}
                onChange={(e) => setScheduledFor(e.target.value)}
                className={inputClass}
              />
            </div>
          )}
        </section>

        <div className="flex flex-col-reverse gap-2 pb-8 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={() => setPreviewOpen(true)}
            className="flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <Eye className="h-4 w-4" aria-hidden="true" /> Preview
          </button>
          <button
            type="button"
            onClick={() => send()}
            disabled={sending || uploading}
            className="flex items-center justify-center gap-2 rounded-full bg-kc-navy px-5 py-2.5 text-sm font-semibold text-white hover:bg-kc-navy disabled:opacity-60"
          >
            {sending ? <Loader className="h-4 w-4 animate-spin" /> : schedule ? <Clock className="h-4 w-4" /> : <Send className="h-4 w-4" />}
            {sending ? "Sending…" : schedule ? "Schedule message" : `Send${audience?.total ? ` to ${audience.total}` : ""}`}
          </button>
        </div>
      </div>

      {previewOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-label="Message preview">
          <div className="flex max-h-full w-full max-w-2xl flex-col rounded-t-2xl bg-white shadow-xl sm:rounded-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
              <p className="font-semibold text-kc-ink">Preview</p>
              <button type="button" onClick={() => setPreviewOpen(false)} className="rounded-lg p-1 text-slate-500 hover:bg-slate-100" aria-label="Close preview">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="overflow-y-auto p-5">
              <MessageView
                subject={subject || "(No subject)"}
                senderName={senderName}
                schoolName={schoolName}
                sentAt={null}
                bodyHtml={bodyHtml || "<p><em>Your message will appear here.</em></p>"}
                event={showEvent ? event : null}
                attachments={attachments}
              />
            </div>
          </div>
        </div>
      )}
      {confirmSend && (
        <ConfirmDialog
          title={`Send to ${confirmSend.count} ${confirmSend.count === 1 ? "person" : "people"}?`}
          message={<>“{subject.trim()}” will be sent {confirmSend.when}, in their KiddiesCheck inbox and by email.</>}
          confirmLabel={schedule ? "Schedule message" : "Send now"}
          tone="primary"
          busy={sending}
          onConfirm={() => send(true)}
          onCancel={() => setConfirmSend(null)}
        />
      )}
    </div>
  );
}
