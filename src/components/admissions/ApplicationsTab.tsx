"use client";

import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, ClipboardList, Copy, ExternalLink, FileText, Globe, Inbox, Loader2, Mail, Phone, UserPlus, UserRound, Users, XCircle } from "lucide-react";
import toast from "react-hot-toast";
import { btn, EmptyState, inputClass, SearchInput, StatTile } from "@/components/dashboard-ui";
import { api, Modal } from "@/components/payroll/PayrollUi";
import { type AdmissionStatus, applyPath, ENDED, type FileKey, STATUS_LABELS } from "@/utils/admissions";

export type Application = {
  id: string;
  reference: string;
  source: "online" | "signup";
  firstName: string;
  lastName: string;
  dateOfBirth: string | null;
  gender: string;
  gradeLevel: string;
  classId: string;
  className: string;
  currentSchool: string;
  parentName: string;
  parentEmail: string;
  parentPhone: string;
  relationship: string;
  homeAddress: string;
  hasAccount: boolean;
  answers: { label: string; text: string }[];
  documents: { kind: FileKey; label: string; bytes: number; type: string; uploadedAt: string | null }[];
  status: AdmissionStatus;
  statusLabel: string;
  statusAt: string | null;
  history: { status: AdmissionStatus; label: string; at: string | null; by: string; note: string }[];
  reason: string;
  notes: string;
  studentId: string;
  createdAt: string | null;
};

export type ListData = {
  applications: Application[];
  stats: Record<AdmissionStatus, number>;
  canEdit: boolean;
  form: { slug: string; isOpen: boolean };
  classes: { id: string; name: string }[];
};

export const STATUS_STYLE: Record<AdmissionStatus, string> = {
  applied: "bg-amber-50 text-amber-800",
  interview: "bg-sky-50 text-sky-800",
  interviewed: "bg-indigo-50 text-indigo-800",
  waiting: "bg-violet-50 text-violet-800",
  admitted: "bg-teal-50 text-teal-800",
  enrolled: "bg-emerald-50 text-emerald-800",
  "not-admitted": "bg-slate-100 text-slate-700",
  withdrawn: "bg-slate-100 text-slate-700",
};

const FILTERS: { key: "open" | AdmissionStatus | "all"; label: string }[] = [
  { key: "open", label: "Open" },
  { key: "applied", label: "Applied" },
  { key: "interview", label: "Interview booked" },
  { key: "interviewed", label: "Interviewed" },
  { key: "waiting", label: "Waiting list" },
  { key: "admitted", label: "Admitted" },
  { key: "enrolled", label: "Enrolled" },
  { key: "not-admitted", label: "Not admitted" },
  { key: "withdrawn", label: "Withdrawn" },
  { key: "all", label: "All" },
];

const fullName = (a: { firstName?: string; lastName?: string }) => [a.firstName, a.lastName].filter(Boolean).join(" ") || "Unnamed child";
const initials = (a: Application) => `${a.firstName?.[0] || ""}${a.lastName?.[0] || ""}`.toUpperCase() || "?";
const fmt = (d: string | null) => (d ? new Date(d).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "");
const fmtTime = (d: string | null) => (d ? new Date(d).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) : "");
const kb = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export function StatusBadge({ status }: { status: AdmissionStatus }) {
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_STYLE[status]}`}>{STATUS_LABELS[status]}</span>;
}

export const formUrl = (slug: string) => (typeof window === "undefined" ? applyPath(slug) : `${window.location.origin}${applyPath(slug)}`);

export function copyText(text: string, done = "Link copied") {
  navigator.clipboard
    .writeText(text)
    .then(() => toast.success(done))
    .catch(() => toast.error("Couldn't copy. Select the link and copy it yourself."));
}

function Detail({ label, value }: { label: string; value?: string }) {
  if (!value) return null;
  return (
    <div className="min-w-0">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="whitespace-pre-line break-words font-medium text-kc-ink">{value}</dd>
    </div>
  );
}

function ApplicationModal({ app, data, onClose, onChanged }: { app: Application; data: ListData; onClose: () => void; onChanged: (a: Application) => void }) {
  const [acting, setActing] = useState<"not-admitted" | "enrol" | null>(null);
  const [reason, setReason] = useState("");
  const [classId, setClassId] = useState(app.classId && data.classes.some((c) => c.id === app.classId) ? app.classId : "");
  const [busy, setBusy] = useState(false);
  const [opening, setOpening] = useState<FileKey | null>(null);
  const decided = ENDED.includes(app.status);

  const openDoc = async (kind: FileKey) => {
    // Open the tab now, so the browser doesn't block it, then point it at the short-lived link
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    setOpening(kind);
    try {
      const d = await api(`/api/admissions/${app.id}/documents/${kind}`, "GET");
      if (tab) tab.location.href = d.url;
      else window.location.href = d.url;
    } catch (error) {
      tab?.close();
      toast.error((error as Error).message);
    } finally {
      setOpening(null);
    }
  };

  const act = async () => {
    if (!acting) return;
    if (acting === "enrol" && !classId) {
      toast.error("Choose the class to enrol them in");
      return;
    }
    setBusy(true);
    try {
      const d = await api(`/api/admissions/${app.id}`, "PUT", acting === "enrol" ? { action: "enrol", classId } : { action: "not-admitted", reason });
      toast.success(acting === "enrol" ? `${fullName(app)} is enrolled` : "Marked as not admitted");
      onChanged(d.application);
      setActing(null);
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const footer = acting ? (
    <>
      <button type="button" className={btn.secondary} onClick={() => setActing(null)} disabled={busy}>
        Back
      </button>
      <button type="button" className={acting === "enrol" ? btn.primary : "inline-flex items-center gap-2 rounded-full bg-red-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-red-700 disabled:opacity-60"} onClick={act} disabled={busy}>
        {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        {acting === "enrol" ? "Enrol" : "Mark as not admitted"}
      </button>
    </>
  ) : (
    <>
      {data.canEdit && !decided && (
        <>
          <button type="button" className={btn.danger} onClick={() => setActing("not-admitted")}>
            <XCircle className="h-4 w-4" aria-hidden="true" /> Not admitted
          </button>
          {app.hasAccount && (
            <button type="button" className={btn.primary} onClick={() => setActing("enrol")}>
              <UserPlus className="h-4 w-4" aria-hidden="true" /> Enrol
            </button>
          )}
        </>
      )}
      <button type="button" className={btn.secondary} onClick={onClose}>
        Close
      </button>
    </>
  );

  return (
    <Modal title={fullName(app)} subtitle={[app.reference, app.className, `Applied ${fmt(app.createdAt)}`].filter(Boolean).join(" · ")} onClose={onClose} footer={footer} wide icon={ClipboardList}>
      {acting === "enrol" ? (
        <div className="space-y-3">
          <p className="text-sm text-slate-600">{fullName(app)} will become a pupil in the class you choose, linked to {app.parentName || "their parent"}&apos;s account. They get the next enrolment number.</p>
          <label className="block">
            <span className="mb-1 block text-sm font-medium text-kc-ink">Class</span>
            <select className={inputClass} value={classId} onChange={(e) => setClassId(e.target.value)}>
              <option value="">Choose a class…</option>
              {data.classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : acting === "not-admitted" ? (
        <div className="space-y-3">
          <p className="text-sm text-slate-600">The family sees this on their application&apos;s page. Anything you write below is shown to them too.</p>
          <label className="block">
            <span className="mb-1 block text-sm font-medium text-kc-ink">Message to the family (optional)</span>
            <textarea className={inputClass} rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example: our Primary 3 class is full this session" />
          </label>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={app.status} />
            <span className="text-xs text-slate-500">{app.source === "online" ? "From the online form" : "Added when the parent signed up"}</span>
          </div>
          {app.status === "not-admitted" && app.reason && <p className="rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-700">Message to the family: {app.reason}</p>}
          <section>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-kc-leaf">Child</h3>
            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
              <Detail label="Class applying for" value={app.className} />
              <Detail label="Date of birth" value={fmt(app.dateOfBirth)} />
              <Detail label="Gender" value={app.gender ? app.gender[0].toUpperCase() + app.gender.slice(1) : ""} />
              <Detail label="Age / grade" value={app.gradeLevel} />
              <Detail label="Current or last school" value={app.currentSchool} />
            </dl>
          </section>
          <section className="border-t border-slate-100 pt-4">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-kc-leaf">Parent or guardian</h3>
            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
              <Detail label="Name" value={app.parentName} />
              <Detail label="Relationship" value={app.relationship} />
              <Detail label="Email" value={app.parentEmail} />
              <Detail label="Phone" value={app.parentPhone} />
              <Detail label="Home address" value={app.homeAddress} />
            </dl>
            <div className="mt-3 flex flex-wrap gap-2">
              {app.parentEmail && (
                <a href={`mailto:${app.parentEmail}?subject=${encodeURIComponent(`Application ${app.reference || fullName(app)}`)}`} className={btn.ghost}>
                  <Mail className="h-4 w-4" aria-hidden="true" /> Email
                </a>
              )}
              {app.parentPhone && (
                <a href={`tel:${app.parentPhone}`} className={btn.ghost}>
                  <Phone className="h-4 w-4" aria-hidden="true" /> Call
                </a>
              )}
            </div>
          </section>
          {app.answers.length > 0 && (
            <section className="border-t border-slate-100 pt-4">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-kc-leaf">Other answers</h3>
              <dl className="space-y-3 text-sm">
                {app.answers.map((a, i) => (
                  <Detail key={i} label={a.label} value={a.text} />
                ))}
              </dl>
            </section>
          )}
          <section className="border-t border-slate-100 pt-4">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-kc-leaf">Documents</h3>
            {app.documents.length === 0 ? (
              <p className="text-sm text-slate-500">{app.source === "online" ? "None added yet. The family can add a birth certificate and photo from their application's page." : "None."}</p>
            ) : (
              <ul className="space-y-2">
                {app.documents.map((d) => (
                  <li key={d.kind} className="flex items-center gap-3 rounded-xl border border-slate-200 px-3 py-2 text-sm">
                    <FileText className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="font-medium text-kc-ink">{d.label}</span>
                      <span className="ml-2 text-xs text-slate-500">
                        {d.type === "application/pdf" ? "PDF" : "Picture"}, {kb(d.bytes)}, added {fmt(d.uploadedAt)}
                      </span>
                    </span>
                    <button type="button" className={btn.ghost} onClick={() => openDoc(d.kind)} disabled={opening === d.kind}>
                      {opening === d.kind ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <ExternalLink className="h-4 w-4" aria-hidden="true" />} Open
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {app.history.length > 0 && (
            <section className="border-t border-slate-100 pt-4">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-kc-leaf">History</h3>
              <ol className="space-y-2 text-sm">
                {app.history.map((h, i) => (
                  <li key={i} className="flex flex-wrap gap-x-2">
                    <span className="font-medium text-kc-ink">{h.label}</span>
                    <span className="text-slate-500">
                      {fmtTime(h.at)}
                      {h.by ? ` by ${h.by}` : h.status === "applied" ? (app.source === "online" ? " by the family" : " at parent sign-up") : ""}
                    </span>
                    {h.note && <span className="basis-full text-slate-600">{h.note}</span>}
                  </li>
                ))}
              </ol>
            </section>
          )}
          {data.canEdit && !decided && !app.hasAccount && (
            <p className="rounded-xl bg-kc-sky/50 px-3 py-2 text-xs text-kc-navy">Interviews, the waiting list, offering a place and enrolling online applications are coming in the next update.</p>
          )}
        </>
      )}
    </Modal>
  );
}

export default function ApplicationsTab({ data, onChanged, onSetup, openId }: { data: ListData; onChanged: (a: Application) => void; onSetup: () => void; openId: string | null }) {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["key"]>("open");
  const [query, setQuery] = useState("");
  const [viewing, setViewing] = useState<string | null>(openId);
  useEffect(() => setViewing(openId), [openId]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return data.applications.filter((a) => {
      if (filter === "open" ? ENDED.includes(a.status) : filter !== "all" && a.status !== filter) return false;
      return !q || [fullName(a), a.parentName, a.parentEmail, a.parentPhone, a.className, a.reference].some((v) => v && v.toLowerCase().includes(q));
    });
  }, [data.applications, filter, query]);
  const counts = (k: (typeof FILTERS)[number]["key"]) =>
    k === "all" ? data.applications.length : k === "open" ? data.applications.filter((a) => !ENDED.includes(a.status)).length : data.stats[k] || 0;
  const inProgress = data.stats.interview + data.stats.interviewed + data.stats.waiting + data.stats.admitted;
  const current = viewing ? data.applications.find((a) => a.id === viewing) : null;
  const url = formUrl(data.form.slug);

  return (
    <>
      <div className="mb-6 flex flex-col gap-3 rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm sm:flex-row sm:items-center">
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${data.form.isOpen ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
          <Globe className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-kc-ink">{data.form.isOpen ? "Your application form is open" : "Your application form is closed"}</p>
          <p className="truncate text-sm text-slate-500">{url}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btn.secondary} onClick={() => copyText(url)}>
            <Copy className="h-4 w-4" aria-hidden="true" /> Copy link
          </button>
          <a href={applyPath(data.form.slug)} target="_blank" rel="noopener" className={btn.ghost}>
            <ExternalLink className="h-4 w-4" aria-hidden="true" /> Open
          </a>
          {data.canEdit && (
            <button type="button" className={btn.ghost} onClick={onSetup}>
              Set up the form
            </button>
          )}
        </div>
      </div>

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
        <StatTile icon={Inbox} label="New applications" value={data.stats.applied} tone={data.stats.applied ? "sun" : "slate"} index={0} />
        <StatTile icon={ClipboardList} label="In progress" value={inProgress} tone="navy" index={1} />
        <StatTile icon={CheckCircle2} label="Enrolled" value={data.stats.enrolled} tone="leaf" index={2} />
        <StatTile icon={XCircle} label="Not admitted" value={data.stats["not-admitted"]} tone="coral" index={3} />
      </div>

      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Filter applications by step">
          {FILTERS.filter((f) => f.key === "open" || f.key === "all" || counts(f.key) > 0 || f.key === "applied").map((f) => (
            <button
              key={f.key}
              type="button"
              role="tab"
              aria-selected={filter === f.key}
              onClick={() => setFilter(f.key)}
              className={`whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-medium transition ${filter === f.key ? "bg-kc-navy text-white" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"}`}
            >
              {f.label} <span className="opacity-70">({counts(f.key)})</span>
            </button>
          ))}
        </div>
        <div className="lg:ml-auto lg:w-72">
          <SearchInput value={query} onChange={setQuery} placeholder="Search child, parent or reference" label="Search applications" />
        </div>
      </div>

      {visible.length === 0 ? (
        <EmptyState
          icon={Users}
          title={query ? "No applications match" : data.applications.length ? "Nothing here" : "No applications yet"}
          text={query ? "Try a different name or reference." : data.applications.length ? "Try another filter." : "Share your application form's link on your website, social media or in messages to families. Applications will appear here."}
        />
      ) : (
        <ul className="space-y-3">
          {visible.map((a, i) => (
            <li key={a.id} className="motion-safe:animate-kc-fade-up" style={{ animationDelay: `${Math.min(i, 8) * 40}ms` }}>
              <button type="button" onClick={() => setViewing(a.id)} className="flex w-full items-start gap-3 rounded-2xl border border-slate-200/70 bg-white p-4 text-left shadow-sm transition hover:border-kc-navy/30 hover:shadow sm:items-center sm:p-5">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-kc-sky text-sm font-semibold text-kc-navy">{initials(a)}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-kc-ink">{fullName(a)}</span>
                    {a.className && <span className="rounded-full bg-kc-sky px-2.5 py-0.5 text-xs font-medium text-kc-navy">{a.className}</span>}
                    <StatusBadge status={a.status} />
                  </span>
                  <span className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                    {a.parentName && (
                      <span className="flex items-center gap-1">
                        <UserRound className="h-3.5 w-3.5" aria-hidden="true" /> {a.parentName}
                      </span>
                    )}
                    <span>{a.source === "online" ? "Online form" : "Parent sign-up"}</span>
                    {a.reference && <span>{a.reference}</span>}
                    <span>Applied {fmt(a.createdAt)}</span>
                    {a.documents.length > 0 && <span>{a.documents.length} document{a.documents.length > 1 ? "s" : ""}</span>}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {current && <ApplicationModal key={current.id} app={current} data={data} onClose={() => setViewing(null)} onChanged={onChanged} />}
    </>
  );
}
