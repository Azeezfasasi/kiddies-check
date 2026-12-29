"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, CalendarClock, Check, CircleDot, FileCheck2, Loader2, Mail, MapPin, Phone, PartyPopper, Upload, XCircle } from "lucide-react";
import { btn } from "@/components/dashboard-ui";
import { SchoolHeading } from "@/components/admissions/SchoolPageChrome";
import { ACCEPT, quickFileProblem, uploadDocument } from "@/components/admissions/documentUpload";
import type { AdmissionStatus, FileKey } from "@/utils/admissions";

type Track = {
  reference: string;
  childName: string;
  className: string;
  parentName: string;
  submittedAt: string | null;
  status: AdmissionStatus;
  statusLabel: string;
  statusAt: string | null;
  steps: { key: AdmissionStatus; label: string; state: "done" | "current" | "todo" }[];
  reason: string;
  interview: { label: string; minutes: number; place: string; note: string } | null;
  offer: { note: string; replyBy: string } | null;
  waitingNote: string;
  withdrawnByFamily: boolean;
  withdrawnNote: string;
  canWithdraw: boolean;
  documents: { kind: FileKey; label: string; added: boolean; uploadedAt: string | null }[];
  canUpload: boolean;
  school: { name: string; logo: string; email: string; phone: string };
  applyPath: string;
};

const fmt = (d: string | null) => (d ? new Date(d).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" }) : "");

/** What each step means for the family. */
const NEXT: Partial<Record<AdmissionStatus, string>> = {
  applied: "The school is looking at your application. You'll get an email when there's news.",
  interview: "The school has booked an interview. Check your email for the date and time.",
  interviewed: "Thank you for coming to the interview. The school will let you know its decision.",
  waiting: "Your child is on the school's waiting list. The school will contact you if a place comes up.",
  admitted: "The school has offered your child a place. Check your email for what to do next.",
  enrolled: "Your child is enrolled. Welcome to the school!",
  withdrawn: "This application was withdrawn.",
  "not-admitted": "",
};

function DocumentRow({ token, doc, canUpload, onDone }: { token: string; doc: Track["documents"][number]; canUpload: boolean; onDone: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    const p = quickFileProblem(doc.kind, file);
    if (p) {
      setMessage({ ok: false, text: p });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      await uploadDocument(token, doc.kind, file);
      setMessage({ ok: true, text: doc.added ? "Replaced" : "Added" });
      onDone();
    } catch (error) {
      setMessage({ ok: false, text: (error as Error).message });
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };
  return (
    <li className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        {doc.added ? <FileCheck2 className="h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" /> : <Upload className="h-5 w-5 shrink-0 text-slate-400" aria-hidden="true" />}
        <div className="min-w-0">
          <p className="text-sm font-medium text-kc-ink">{doc.label}</p>
          <p className="text-xs text-slate-500">{doc.added ? `Added ${fmt(doc.uploadedAt)}` : "Not added yet (optional)"}</p>
        </div>
      </div>
      {canUpload && (
        <div className="flex items-center gap-3">
          {message && (
            <span role="status" className={`text-xs ${message.ok ? "text-emerald-700" : "text-red-700"}`}>
              {message.text}
            </span>
          )}
          <input ref={input} type="file" accept={ACCEPT[doc.kind]} className="sr-only" id={`up-${doc.kind}`} onChange={(e) => pick(e.target.files?.[0])} disabled={busy} />
          <label htmlFor={`up-${doc.kind}`} className={`${btn.secondary} cursor-pointer !px-4 !py-2 ${busy ? "pointer-events-none opacity-60" : ""}`}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Upload className="h-4 w-4" aria-hidden="true" />}
            {busy ? "Uploading…" : doc.added ? "Replace" : "Add"}
          </label>
        </div>
      )}
    </li>
  );
}

/** The family no longer wants a place. Asks once more before doing it. */
function Withdraw({ token, childName, onDone }: { token: string; childName: string; onDone: () => void }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const go = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/admissions/track/${token}/withdraw`, { method: "POST" });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) setError(d.message || "Something went wrong. Please try again.");
      else onDone();
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="mt-6 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-7" aria-labelledby="withdraw-title">
      <h2 id="withdraw-title" className="font-display text-lg font-semibold text-kc-ink">
        No longer need a place?
      </h2>
      {!asking ? (
        <>
          <p className="mt-1 text-sm text-slate-600">If you&apos;ve found another school or changed your plans, let the school know by withdrawing the application.</p>
          <button type="button" className={`${btn.secondary} mt-4`} onClick={() => setAsking(true)}>
            Withdraw the application
          </button>
        </>
      ) : (
        <div className="mt-2 rounded-2xl bg-red-50 p-4" role="alertdialog" aria-labelledby="withdraw-confirm">
          <p id="withdraw-confirm" className="text-sm font-medium text-red-900">
            Withdraw {childName}&apos;s application? The school will stop considering it.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={go} disabled={busy} className="inline-flex items-center gap-2 rounded-full bg-red-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-red-700 disabled:opacity-60">
              {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Yes, withdraw it
            </button>
            <button type="button" className={btn.secondary} onClick={() => setAsking(false)} disabled={busy}>
              Keep the application
            </button>
          </div>
          {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
        </div>
      )}
    </section>
  );
}

export default function TrackPage() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<Track | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/admissions/track/${token}`, { cache: "no-store" });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) setError(d.message || "We couldn't load this application.");
      else setData(d);
    } catch {
      setError("We couldn't load this application. Check your internet connection and try again.");
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (data) document.title = `${data.childName}'s application`;
  }, [data]);

  if (error)
    return (
      <div className="rounded-3xl bg-white p-8 text-center shadow-sm ring-1 ring-slate-200">
        <AlertCircle className="mx-auto h-10 w-10 text-amber-500" aria-hidden="true" />
        <h1 className="mt-3 font-display text-xl font-semibold text-kc-ink">We couldn&apos;t open this application</h1>
        <p className="mt-2 text-sm text-slate-600">{error}</p>
      </div>
    );
  if (!data)
    return (
      <div className="flex items-center justify-center gap-2 py-24 text-sm text-slate-500" role="status">
        <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> Loading your application…
      </div>
    );

  const ended = data.status === "not-admitted" || data.status === "withdrawn";
  return (
    <>
      <SchoolHeading school={data.school} title={`${data.childName}'s application`} subtitle={`Reference ${data.reference}${data.className ? ` · ${data.className}` : ""}`} />

      <section className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-7" aria-labelledby="progress-title">
        <h2 id="progress-title" className="font-display text-lg font-semibold text-kc-ink">
          {ended ? data.statusLabel : "Progress"}
        </h2>
        {data.status === "not-admitted" ? (
          <div className="mt-3 flex gap-3 rounded-2xl bg-slate-50 p-4">
            <XCircle className="h-5 w-5 shrink-0 text-slate-500" aria-hidden="true" />
            <div className="text-sm text-slate-700">
              <p>We&apos;re sorry: {data.school.name} isn&apos;t able to offer {data.childName} a place this time.</p>
              {data.reason && <p className="mt-2 whitespace-pre-line">{data.reason}</p>}
            </div>
          </div>
        ) : ended ? (
          <div className="mt-2 text-sm text-slate-600">
            <p>{data.withdrawnByFamily ? "You withdrew this application. If that was a mistake, contact the school." : NEXT[data.status]}</p>
            {data.withdrawnNote && <p className="mt-2 whitespace-pre-line">{data.withdrawnNote}</p>}
          </div>
        ) : (
          <>
            <ol className="mt-4 space-y-0">
              {data.steps.map((s, i) => (
                <li key={s.key} className="relative flex gap-3 pb-5 last:pb-0" aria-current={s.state === "current" ? "step" : undefined}>
                  {i < data.steps.length - 1 && <span aria-hidden="true" className={`absolute left-[0.6875rem] top-6 h-[calc(100%-1.25rem)] w-0.5 ${s.state === "done" ? "bg-emerald-500" : "bg-slate-200"}`} />}
                  <span
                    aria-hidden="true"
                    className={`relative z-10 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${s.state === "done" ? "bg-emerald-500 text-white" : s.state === "current" ? "bg-kc-navy text-white ring-4 ring-kc-sky" : "bg-white text-slate-300 ring-2 ring-slate-200"}`}
                  >
                    {s.state === "done" ? <Check className="h-3.5 w-3.5" /> : <CircleDot className="h-3.5 w-3.5" />}
                  </span>
                  <div className="min-w-0 pt-0.5">
                    <p className={`text-sm ${s.state === "todo" ? "text-slate-400" : "font-semibold text-kc-ink"}`}>
                      {s.label}
                      <span className="sr-only">{s.state === "done" ? " (done)" : s.state === "current" ? " (current step)" : " (not yet)"}</span>
                    </p>
                    {s.state === "current" && <p className="mt-0.5 text-sm text-slate-600">{NEXT[s.key]}</p>}
                    {s.state === "current" && s.key === "interview" && data.interview && (
                      <div className="mt-2 rounded-2xl bg-sky-50 p-3 text-sm text-sky-900">
                        <p className="flex items-center gap-2 font-semibold">
                          <CalendarClock className="h-4 w-4" aria-hidden="true" /> {data.interview.label}
                        </p>
                        <p className="mt-1">About {data.interview.minutes} minutes</p>
                        <p className="mt-1 flex items-center gap-2">
                          <MapPin className="h-4 w-4" aria-hidden="true" /> {data.interview.place || "At the school"}
                        </p>
                        {data.interview.note && <p className="mt-2 whitespace-pre-line">{data.interview.note}</p>}
                      </div>
                    )}
                    {s.state === "current" && s.key === "admitted" && data.offer && (
                      <div className="mt-2 rounded-2xl bg-teal-50 p-3 text-sm text-teal-900">
                        <p className="flex items-center gap-2 font-semibold">
                          <PartyPopper className="h-4 w-4" aria-hidden="true" /> A place is offered{data.offer.replyBy ? `: please reply by ${data.offer.replyBy}` : ""}
                        </p>
                        {data.offer.note && <p className="mt-2 whitespace-pre-line">{data.offer.note}</p>}
                      </div>
                    )}
                    {s.state === "current" && s.key === "waiting" && data.waitingNote && <p className="mt-2 whitespace-pre-line rounded-2xl bg-violet-50 p-3 text-sm text-violet-900">{data.waitingNote}</p>}
                    {s.key === "applied" && <p className="text-xs text-slate-500">Sent {fmt(data.submittedAt)}</p>}
                  </div>
                </li>
              ))}
            </ol>
            {data.status === "enrolled" && <p className="mt-4 text-sm text-slate-600">{NEXT.enrolled}</p>}
          </>
        )}
      </section>

      <section className="mt-6 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-7" aria-labelledby="docs-title">
        <h2 id="docs-title" className="font-display text-lg font-semibold text-kc-ink">
          Documents
        </h2>
        <p className="mt-1 text-sm text-slate-500">{data.canUpload ? "Only the school's admissions staff can see these. Files can be up to 4 MB." : "The school has decided on this application, so documents can't be changed now."}</p>
        <ul className="mt-2 divide-y divide-slate-100">
          {data.documents.map((d) => (
            <DocumentRow key={d.kind} token={token} doc={d} canUpload={data.canUpload} onDone={load} />
          ))}
        </ul>
      </section>

      {data.canWithdraw && <Withdraw token={token} childName={data.childName} onDone={load} />}

      <section className="mt-6 rounded-3xl bg-white/70 p-5 text-sm text-slate-600 ring-1 ring-slate-200 sm:p-7">
        <p>Questions about the application? Contact {data.school.name}.</p>
        <p className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
          {data.school.phone && (
            <a href={`tel:${data.school.phone}`} className="inline-flex items-center gap-1.5 hover:text-kc-navy">
              <Phone className="h-4 w-4" aria-hidden="true" /> {data.school.phone}
            </a>
          )}
          {data.school.email && (
            <a href={`mailto:${data.school.email}?subject=${encodeURIComponent(`Application ${data.reference}`)}`} className="inline-flex items-center gap-1.5 hover:text-kc-navy">
              <Mail className="h-4 w-4" aria-hidden="true" /> {data.school.email}
            </a>
          )}
        </p>
        {data.applyPath && (
          <p className="mt-4">
            <Link href={data.applyPath} className="font-medium text-kc-navy underline-offset-2 hover:underline">
              Apply for another child
            </Link>
          </p>
        )}
        <p className="mt-4 text-xs text-slate-500">This page is private to you: anyone with its link can see it, so don&apos;t share the link.</p>
      </section>
    </>
  );
}
