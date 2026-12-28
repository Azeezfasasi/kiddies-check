"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Loader2, Mail, Phone, Send } from "lucide-react";
import { btn, inputClass } from "@/components/dashboard-ui";
import { SchoolHeading } from "@/components/admissions/SchoolPageChrome";
import { type AnswerValue, QuestionField } from "@/components/admissions/QuestionField";
import { quickFileProblem, uploadDocument } from "@/components/admissions/documentUpload";
import { type ClassOption, FILE_LABELS, type FileKey, isFileKey, type Question, trackPath } from "@/utils/admissions";

type School = { name: string; logo: string; email: string; phone: string; location: string; website: string };
type FormData = { school: School; open: boolean; intro: string; closedMessage: string; questions: Question[]; classes: ClassOption[] };
type Done = { reference: string; token: string | null; uploaded: FileKey[]; failed: { kind: FileKey; message: string }[] };

const SECTIONS: { key: Question["section"]; title: string }[] = [
  { key: "child", title: "About the child" },
  { key: "parent", title: "About you" },
  { key: "other", title: "A few more questions" },
];

function Contact({ school }: { school: School }) {
  if (!school.email && !school.phone) return null;
  return (
    <p className="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-600">
      {school.phone && (
        <a href={`tel:${school.phone}`} className="inline-flex items-center gap-1.5 hover:text-kc-navy">
          <Phone className="h-4 w-4" aria-hidden="true" /> {school.phone}
        </a>
      )}
      {school.email && (
        <a href={`mailto:${school.email}`} className="inline-flex items-center gap-1.5 hover:text-kc-navy">
          <Mail className="h-4 w-4" aria-hidden="true" /> {school.email}
        </a>
      )}
    </p>
  );
}

/** Lost the email with the link: send the links again to the address that applied. */
function LostLink({ slug }: { slug: string }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const send = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch(`/api/admissions/public/${slug}/links`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }) });
      const d = await res.json().catch(() => ({}));
      setMessage(d.message || "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  };
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="text-sm font-medium text-kc-navy underline-offset-2 hover:underline">
        Already applied? Get the link to your application
      </button>
    );
  return (
    <form onSubmit={send} className="rounded-2xl border border-slate-200 bg-white p-4">
      <label htmlFor="lost-email" className="mb-1.5 block text-sm font-medium text-kc-ink">
        The email address you applied with
      </label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input id="lost-email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
        <button type="submit" disabled={busy} className={btn.secondary}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Mail className="h-4 w-4" aria-hidden="true" />} Email me the link
        </button>
      </div>
      {message && (
        <p className="mt-2 text-sm text-slate-600" role="status">
          {message}
        </p>
      )}
    </form>
  );
}

export default function ApplyPage() {
  const { slug } = useParams<{ slug: string }>();
  const [data, setData] = useState<FormData | null>(null);
  const [error, setError] = useState("");
  const [answers, setAnswers] = useState<Record<string, AnswerValue>>({});
  const [files, setFiles] = useState<Partial<Record<FileKey, File | null>>>({});
  const [trap, setTrap] = useState("");
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState("");
  const [done, setDone] = useState<Done | null>(null);
  const startedAt = useRef(Date.now());
  const problemRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    fetch(`/api/admissions/public/${slug}`)
      .then(async (res) => {
        const d = await res.json().catch(() => ({}));
        if (!live) return;
        if (!res.ok) setError(d.message || "We couldn't load this form.");
        else {
          setData(d);
          startedAt.current = Date.now();
        }
      })
      .catch(() => live && setError("We couldn't load this form. Check your internet connection and try again."));
    return () => {
      live = false;
    };
  }, [slug]);

  useEffect(() => {
    if (data?.school.name) document.title = `Apply to ${data.school.name}`;
  }, [data?.school.name]);

  const sections = useMemo(() => SECTIONS.map((s) => ({ ...s, questions: (data?.questions || []).filter((q) => q.section === s.key) })).filter((s) => s.questions.length), [data]);

  const pickFile = (kind: FileKey, f: File | null) => {
    if (f) {
      const p = quickFileProblem(kind, f);
      if (p) {
        setProblem(`${FILE_LABELS[kind]}: ${p}`);
        return;
      }
    }
    setProblem("");
    setFiles((x) => ({ ...x, [kind]: f }));
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!data) return;
    // Required files are checked here because a file box can't be marked required once a file is chosen and removed
    const missingFile = data.questions.find((q) => q.type === "file" && q.required && isFileKey(q.builtIn) && !files[q.builtIn as FileKey]);
    if (missingFile) {
      setProblem(`Please add the ${missingFile.label.toLowerCase()}`);
      problemRef.current?.focus();
      return;
    }
    setSending(true);
    setProblem("");
    try {
      const res = await fetch(`/api/admissions/public/${slug}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers, startedAt: startedAt.current, website: trap }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setProblem(d.message || "Your application couldn't be sent. Please try again.");
        problemRef.current?.focus();
        return;
      }
      const result: Done = { reference: d.reference, token: d.token, uploaded: [], failed: [] };
      if (d.token) {
        for (const [kind, file] of Object.entries(files) as [FileKey, File | null][]) {
          if (!file) continue;
          try {
            await uploadDocument(d.token, kind, file);
            result.uploaded.push(kind);
          } catch (err) {
            result.failed.push({ kind, message: (err as Error).message });
          }
        }
      }
      setDone(result);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch {
      setProblem("Your application couldn't be sent. Check your internet connection and try again.");
    } finally {
      setSending(false);
    }
  };

  if (error)
    return (
      <div className="rounded-3xl bg-white p-8 text-center shadow-sm ring-1 ring-slate-200">
        <AlertCircle className="mx-auto h-10 w-10 text-amber-500" aria-hidden="true" />
        <h1 className="mt-3 font-display text-xl font-semibold text-kc-ink">Application form not found</h1>
        <p className="mt-2 text-sm text-slate-600">{error}</p>
      </div>
    );
  if (!data)
    return (
      <div className="flex items-center justify-center gap-2 py-24 text-sm text-slate-500" role="status">
        <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> Loading the application form…
      </div>
    );

  if (done)
    return (
      <>
        <SchoolHeading school={data.school} title="Application sent" />
        <div className="rounded-3xl bg-white p-6 shadow-sm ring-1 ring-slate-200 sm:p-8" role="status">
          <CheckCircle2 className="h-10 w-10 text-emerald-600" aria-hidden="true" />
          <h2 className="mt-3 font-display text-xl font-semibold text-kc-ink">Thank you. {data.school.name} has your application.</h2>
          <p className="mt-2 text-sm text-slate-600">
            Your reference is <strong className="font-semibold text-kc-ink">{done.reference}</strong>. We&apos;ve emailed you a link to your application&apos;s own page, where you can see how it&apos;s going and add documents.
          </p>
          {done.uploaded.length > 0 && <p className="mt-3 text-sm text-emerald-700">Added: {done.uploaded.map((k) => FILE_LABELS[k]).join(" and ")}.</p>}
          {done.failed.map((f) => (
            <p key={f.kind} className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">
              The {FILE_LABELS[f.kind].toLowerCase()} wasn&apos;t added ({f.message}). You can add it on your application&apos;s page.
            </p>
          ))}
          {done.token && (
            <Link href={trackPath(done.token)} className={`${btn.primary} mt-6`}>
              See your application
            </Link>
          )}
        </div>
      </>
    );

  if (!data.open)
    return (
      <>
        <SchoolHeading school={data.school} title="Applications are closed" />
        <div className="rounded-3xl bg-white p-6 shadow-sm ring-1 ring-slate-200 sm:p-8">
          <p className="whitespace-pre-line text-sm text-slate-700">{data.closedMessage || `${data.school.name} isn't taking applications online at the moment. Please contact the school.`}</p>
          <Contact school={data.school} />
          <div className="mt-6">
            <LostLink slug={slug} />
          </div>
        </div>
      </>
    );

  return (
    <>
      <SchoolHeading school={data.school} title="Apply for a place" subtitle={data.school.location || undefined} />
      {data.intro && <p className="mb-6 whitespace-pre-line rounded-2xl bg-white/70 p-4 text-sm text-slate-700 ring-1 ring-slate-200">{data.intro}</p>}
      <form onSubmit={submit} className="space-y-6">
        {sections.map((s) => (
          <section key={s.key} className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-7">
            <h2 className="mb-4 font-display text-lg font-semibold text-kc-ink">{s.title}</h2>
            <div className="space-y-5">
              {s.questions.map((q) => (
                <QuestionField
                  key={q.id}
                  q={q}
                  value={answers[q.id]}
                  onChange={(v) => setAnswers((a) => ({ ...a, [q.id]: v }))}
                  classes={data.classes}
                  file={q.type === "file" && isFileKey(q.builtIn) ? files[q.builtIn] : undefined}
                  onFile={q.type === "file" && isFileKey(q.builtIn) ? (f) => pickFile(q.builtIn as FileKey, f) : undefined}
                />
              ))}
            </div>
          </section>
        ))}
        {/* People never see this box; bots fill it in */}
        <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
          <label>
            Website
            <input type="text" tabIndex={-1} autoComplete="off" value={trap} onChange={(e) => setTrap(e.target.value)} name="website" />
          </label>
        </div>
        <div ref={problemRef} tabIndex={-1} aria-live="assertive" className="outline-none">
          {problem && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{problem}</p>}
        </div>
        <div className="flex justify-end">
          <button type="submit" disabled={sending} className={btn.primary}>
            {sending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Send className="h-4 w-4" aria-hidden="true" />}
            {sending ? "Sending…" : "Send application"}
          </button>
        </div>
        <p className="text-xs text-slate-500">
          {data.school.name} uses your answers only to consider this application. You&apos;ll get an email with a private link to follow its progress.
        </p>
      </form>
      <div className="mt-6">
        <LostLink slug={slug} />
      </div>
    </>
  );
}
