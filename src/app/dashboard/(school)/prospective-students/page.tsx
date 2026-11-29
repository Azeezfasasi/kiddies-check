"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Calendar, Check, Eye, Loader2, Mail, Phone, School, UserRound, Users, X } from "lucide-react";
import toast from "react-hot-toast";
import { btn, EmptyState, inputClass, LoadingBlock, PageHeader, SearchInput, StatTile } from "@/components/dashboard-ui";

type Status = "pending" | "approved" | "rejected";
const STATUS_STYLE: Record<Status, string> = {
  pending: "bg-amber-50 text-amber-700",
  approved: "bg-emerald-50 text-emerald-700",
  rejected: "bg-rose-50 text-rose-700",
};
const fullName = (s) => [s?.firstName, s?.lastName].filter(Boolean).join(" ") || "Unnamed child";
const initials = (s) => `${s?.firstName?.[0] || ""}${s?.lastName?.[0] || ""}`.toUpperCase() || "?";
const classOf = (s) => s?.classId?.name || s?.className || "";
const fmt = (d) => (d ? new Date(d).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—");

function Detail({ label, value }: { label: string; value?: string }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="font-medium text-kc-ink">{value || "—"}</dd>
    </div>
  );
}

export default function ProspectiveStudentsPage() {
  const router = useRouter();
  const [students, setStudents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [schoolId, setSchoolId] = useState("");
  const [noSchool, setNoSchool] = useState(false);
  const [stats, setStats] = useState({ pending: 0, approved: 0, rejected: 0 });
  const [tab, setTab] = useState<Status>("pending");
  const [query, setQuery] = useState("");
  const [viewing, setViewing] = useState(null);
  const [acting, setActing] = useState<{ student: any; action: "approve" | "reject" } | null>(null);
  const [note, setNote] = useState("");
  const [processing, setProcessing] = useState(false);

  const fetchData = useCallback(async (school: string) => {
    setLoading(true);
    try {
      const response = await fetch(`/api/prospective-students?schoolId=${school}`);
      if (!response.ok) throw new Error();
      const data = await response.json();
      setStudents(data.prospectiveStudents || []);
      setStats(data.stats || { pending: 0, approved: 0, rejected: 0 });
    } catch {
      toast.error("Failed to load prospective students");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!localStorage.getItem("token")) {
      router.push("/login");
      return;
    }
    const stored = localStorage.getItem("activeSchoolId") || localStorage.getItem("schoolId");
    if (!stored) {
      setNoSchool(true);
      setLoading(false);
      return;
    }
    setSchoolId(stored);
    fetchData(stored);
  }, [router, fetchData]);

  // Search works across every tab; the tab narrows by status
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return students.filter(
      (s) => s.status === tab && (!q || [fullName(s), s.email, s.parentName, s.parentEmail, classOf(s)].filter(Boolean).some((v) => String(v).toLowerCase().includes(q)))
    );
  }, [students, tab, query]);

  const decide = async () => {
    if (!acting) return;
    if (acting.action === "reject" && !note.trim()) {
      toast.error("Please give a reason, so the parent knows why");
      return;
    }
    setProcessing(true);
    try {
      const response = await fetch("/api/prospective-students", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prospectiveStudentId: acting.student._id,
          action: acting.action,
          ...(acting.action === "approve" ? { notes: note.trim() } : { rejectionReason: note.trim() }),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || `Failed to ${acting.action} student`);
      toast.success(acting.action === "approve" ? `${fullName(acting.student)} is now enrolled` : `${fullName(acting.student)} was declined`);
      setActing(null);
      setNote("");
      fetchData(schoolId);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Something went wrong");
    } finally {
      setProcessing(false);
    }
  };

  if (loading) return <LoadingBlock label="Loading applications…" />;

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader eyebrow="School" title="Prospective students" subtitle="Children parents added when they registered. Approve them to enrol them in a class." />

      {noSchool ? (
        <EmptyState icon={School} title="Choose a school first" text="Pick a school with the school switcher at the top of the page." />
      ) : (
        <>
          <div className="mb-6 grid grid-cols-3 gap-3 sm:gap-4">
            <StatTile icon={AlertCircle} label="Waiting for review" value={stats.pending} tone={stats.pending ? "sun" : "slate"} index={0} />
            <StatTile icon={Check} label="Approved" value={stats.approved} tone="leaf" index={1} />
            <StatTile icon={X} label="Declined" value={stats.rejected} tone="coral" index={2} />
          </div>

          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="flex rounded-xl bg-white p-1 ring-1 ring-slate-200" role="tablist" aria-label="Application status">
              {(["pending", "approved", "rejected"] as Status[]).map((s) => (
                <button
                  key={s}
                  type="button"
                  role="tab"
                  aria-selected={tab === s}
                  onClick={() => setTab(s)}
                  className={`flex-1 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition sm:flex-none ${tab === s ? "bg-kc-navy text-white" : "text-slate-600 hover:bg-slate-100"}`}
                >
                  {s === "pending" ? "To review" : s === "approved" ? "Approved" : "Declined"} <span className="opacity-70">({stats[s] || 0})</span>
                </button>
              ))}
            </div>
            <SearchInput value={query} onChange={setQuery} placeholder="Search child, parent or class" label="Search applications" />
          </div>

          {visible.length === 0 ? (
            <EmptyState
              icon={Users}
              title={query ? "No applications match" : tab === "pending" ? "Nothing to review" : `No ${tab === "approved" ? "approved" : "declined"} applications`}
              text={query ? "Try a different name or class." : tab === "pending" ? "New children added by parents at registration will appear here." : undefined}
            />
          ) : (
            <ul className="space-y-3">
              {visible.map((s, i) => (
                <li key={s._id} className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm motion-safe:animate-kc-fade-up sm:p-5" style={{ animationDelay: `${Math.min(i, 8) * 40}ms` }}>
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-kc-sky text-sm font-semibold text-kc-navy">{initials(s)}</span>
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-kc-ink">{fullName(s)}</span>
                          {classOf(s) && <span className="rounded-full bg-kc-sky px-2.5 py-0.5 text-xs font-medium text-kc-navy">{classOf(s)}</span>}
                          <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${STATUS_STYLE[s.status] || STATUS_STYLE.pending}`}>{s.status === "rejected" ? "declined" : s.status}</span>
                        </p>
                        <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                          {s.parentName && (
                            <span className="flex items-center gap-1">
                              <UserRound className="h-3.5 w-3.5" aria-hidden="true" /> {s.parentName}
                            </span>
                          )}
                          {s.parentPhone && (
                            <span className="flex items-center gap-1">
                              <Phone className="h-3.5 w-3.5" aria-hidden="true" /> {s.parentPhone}
                            </span>
                          )}
                          <span className="flex items-center gap-1">
                            <Calendar className="h-3.5 w-3.5" aria-hidden="true" /> Added {fmt(s.createdAt)}
                          </span>
                        </p>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <button type="button" onClick={() => setViewing(s)} className={`${btn.ghost} flex-1 sm:flex-none`}>
                        <Eye className="h-4 w-4" aria-hidden="true" /> Details
                      </button>
                      {s.status === "pending" && (
                        <>
                          <button type="button" onClick={() => { setNote(""); setActing({ student: s, action: "reject" }); }} className={`${btn.danger} flex-1 sm:flex-none`}>
                            <X className="h-4 w-4" aria-hidden="true" /> Decline
                          </button>
                          <button type="button" onClick={() => { setNote(""); setActing({ student: s, action: "approve" }); }} className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-700 sm:flex-none">
                            <Check className="h-4 w-4" aria-hidden="true" /> Approve
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {/* Details */}
      {viewing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="ps-title">
          <div className="kc-anim-fade absolute inset-0 bg-kc-ink/50 backdrop-blur-[2px]" onClick={() => setViewing(null)} />
          <div className="kc-anim-drop relative max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl">
            <button type="button" onClick={() => setViewing(null)} aria-label="Close" className={`${btn.icon} absolute right-3 top-3`}>
              <X className="h-5 w-5" />
            </button>
            <h2 id="ps-title" className="font-display text-2xl font-semibold text-kc-ink">{fullName(viewing)}</h2>
            <p className="text-sm text-slate-500">Application added {fmt(viewing.createdAt)}</p>
            <section className="mt-5">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-kc-leaf">Child</h3>
              <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                <Detail label="Class requested" value={classOf(viewing)} />
                <Detail label="Age / grade" value={viewing.gradeLevel} />
                <Detail label="Date of birth" value={viewing.dateOfBirth ? fmt(viewing.dateOfBirth) : ""} />
                <Detail label="Gender" value={viewing.gender} />
              </dl>
            </section>
            <section className="mt-5 border-t border-slate-100 pt-5">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-kc-leaf">Parent</h3>
              <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                <Detail label="Name" value={viewing.parentName} />
                <Detail label="Email" value={viewing.parentEmail} />
                <Detail label="Phone" value={viewing.parentPhone} />
              </dl>
            </section>
            {viewing.status !== "pending" && (
              <section className="mt-5 rounded-2xl bg-slate-50 p-4 text-sm">
                <p className="font-medium text-kc-ink">
                  {viewing.status === "approved" ? "Approved" : "Declined"} by {[viewing.approvedBy?.firstName, viewing.approvedBy?.lastName].filter(Boolean).join(" ") || "a staff member"} on{" "}
                  {fmt(viewing.approvedAt || viewing.rejectedAt)}
                </p>
                {viewing.approvalNotes && <p className="mt-1 text-slate-600">Notes: {viewing.approvalNotes}</p>}
                {viewing.rejectionReason && <p className="mt-1 text-slate-600">Reason: {viewing.rejectionReason}</p>}
              </section>
            )}
            {viewing.parentEmail && (
              <a href={`mailto:${viewing.parentEmail}`} className={`${btn.secondary} mt-6`}>
                <Mail className="h-4 w-4" aria-hidden="true" /> Email the parent
              </a>
            )}
          </div>
        </div>
      )}

      {/* Approve / decline */}
      {acting && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="act-title">
          <div className="kc-anim-fade absolute inset-0 bg-kc-ink/50 backdrop-blur-[2px]" onClick={() => !processing && setActing(null)} />
          <div className="kc-anim-drop relative w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl">
            <h2 id="act-title" className="font-display text-xl font-semibold text-kc-ink">
              {acting.action === "approve" ? `Approve ${fullName(acting.student)}?` : `Decline ${fullName(acting.student)}?`}
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              {acting.action === "approve"
                ? `They'll be enrolled${classOf(acting.student) ? ` in ${classOf(acting.student)}` : ""} and linked to their parent. If your school has no class with that exact name, a new class will be created.`
                : "The parent will see that this application was declined, with your reason."}
            </p>
            <label htmlFor="ps-note" className="mb-1.5 mt-4 block text-sm font-medium text-slate-700">
              {acting.action === "approve" ? "Notes (optional)" : "Reason"}
            </label>
            <textarea id="ps-note" value={note} onChange={(e) => setNote(e.target.value)} rows={3} className={inputClass} placeholder={acting.action === "approve" ? "Anything to remember about this enrolment" : "For example: our Primary 3 class is full this term"} />
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setActing(null)} disabled={processing} className={btn.secondary}>
                Cancel
              </button>
              <button
                type="button"
                onClick={decide}
                disabled={processing}
                className={`inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold text-white transition disabled:opacity-60 ${acting.action === "approve" ? "bg-emerald-600 hover:bg-emerald-700" : "bg-red-600 hover:bg-red-700"}`}
              >
                {processing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : acting.action === "approve" ? <Check className="h-4 w-4" aria-hidden="true" /> : <X className="h-4 w-4" aria-hidden="true" />}
                {acting.action === "approve" ? "Approve" : "Decline"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
