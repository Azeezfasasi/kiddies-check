"use client";

import { CalendarDays, Clock, MapPin, Paperclip, FileText, Image as ImageIcon } from "lucide-react";

export interface MessageAttachment {
  url: string;
  name?: string;
  type?: string;
  size?: number;
}

export interface MessageEvent {
  date?: string | null;
  time?: string;
  venue?: string;
}

// Rich text from the editor (already sanitised on the server)
export const messageBodyClass =
  "text-[15px] leading-relaxed text-kc-ink break-words " +
  "[&_p]:my-2 [&_h2]:mt-4 [&_h2]:mb-2 [&_h2]:text-xl [&_h2]:font-semibold [&_h3]:mt-3 [&_h3]:mb-1 [&_h3]:text-lg [&_h3]:font-semibold " +
  "[&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-6 [&_li]:my-0.5 " +
  "[&_blockquote]:my-3 [&_blockquote]:border-l-4 [&_blockquote]:border-slate-200 [&_blockquote]:pl-4 [&_blockquote]:text-slate-600 " +
  "[&_a]:text-kc-navy [&_a]:underline [&_img]:my-3 [&_img]:max-w-full [&_img]:rounded-lg [&_hr]:my-4";

const formatSize = (bytes?: number) => {
  if (!bytes) return "";
  return bytes > 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
};

export function EventBox({ event }: { event?: MessageEvent | null }) {
  if (!event?.date && !event?.venue && !event?.time) return null;
  return (
    <div className="my-4 rounded-2xl border border-kc-navy/20 bg-kc-sky/60 p-4 text-sm text-blue-950">
      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-kc-navy">Event details</p>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:gap-x-6">
        {event.date && (
          <span className="flex items-center gap-2">
            <CalendarDays className="h-4 w-4 shrink-0 text-kc-navy" aria-hidden="true" />
            {new Date(event.date).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
          </span>
        )}
        {event.time && (
          <span className="flex items-center gap-2">
            <Clock className="h-4 w-4 shrink-0 text-kc-navy" aria-hidden="true" />
            {event.time}
          </span>
        )}
        {event.venue && (
          <span className="flex items-center gap-2">
            <MapPin className="h-4 w-4 shrink-0 text-kc-navy" aria-hidden="true" />
            {event.venue}
          </span>
        )}
      </div>
    </div>
  );
}

export function AttachmentList({ attachments }: { attachments?: MessageAttachment[] }) {
  if (!attachments?.length) return null;
  return (
    <div className="mt-6 border-t border-slate-100 pt-4">
      <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-700">
        <Paperclip className="h-4 w-4" aria-hidden="true" /> Attachments ({attachments.length})
      </p>
      <ul className="grid gap-2 sm:grid-cols-2">
        {attachments.map((a, i) => {
          const isImage = (a.type || "").startsWith("image/") || /\.(png|jpe?g|gif|webp)$/i.test(a.url);
          return (
            <li key={`${a.url}-${i}`}>
              <a
                href={a.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white p-3 text-sm hover:border-kc-navy/20 hover:bg-kc-sky/60"
              >
                {isImage ? (
                  <ImageIcon className="h-5 w-5 shrink-0 text-slate-500" aria-hidden="true" />
                ) : (
                  <FileText className="h-5 w-5 shrink-0 text-slate-500" aria-hidden="true" />
                )}
                <span className="min-w-0 flex-1 truncate font-medium text-kc-ink">{a.name || "Attachment"}</span>
                {a.size ? <span className="shrink-0 text-xs text-slate-500">{formatSize(a.size)}</span> : null}
              </a>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** A full message: header, event box, body and attachments. */
export default function MessageView({
  subject,
  senderName,
  schoolName,
  sentAt,
  bodyHtml,
  event,
  attachments,
}: {
  subject: string;
  senderName?: string;
  schoolName?: string;
  sentAt?: string | null;
  bodyHtml: string;
  event?: MessageEvent | null;
  attachments?: MessageAttachment[];
}) {
  return (
    <article>
      <header className="border-b border-slate-100 pb-4">
        <h2 className="text-xl font-semibold text-kc-ink">{subject}</h2>
        <p className="mt-1 text-sm text-slate-600">
          {senderName && <span className="font-medium text-kc-ink">{senderName}</span>}
          {schoolName && <span> · {schoolName}</span>}
          {sentAt && <span> · {new Date(sentAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</span>}
        </p>
      </header>
      <EventBox event={event} />
      <div className={messageBodyClass} dangerouslySetInnerHTML={{ __html: bodyHtml }} />
      <AttachmentList attachments={attachments} />
    </article>
  );
}
