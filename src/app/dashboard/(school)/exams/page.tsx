"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { BarChart3, CheckCircle2, Clock, Copy, ExternalLink, Eye, FileQuestion, Loader2, MonitorCheck, Pencil, PenLine, Plus, School, Trash2, XCircle } from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "@/context/AuthContext";
import { can } from "@/utils/roles";
import { btn, ConfirmDialog, EmptyState, inputClass, LoadingBlock, PageHeader, Pager, SearchInput, StatTile } from "@/components/dashboard-ui";
import { cachedFetch } from "@/utils/clientCache";

const STATUS_STYLE: Record<string, string> = {
  draft: "bg-slate-100 text-slate-600",
  published: "bg-emerald-50 text-emerald-700",
  closed: "bg-amber-50 text-amber-700",
};
const STATUS_LABEL: Record<string, string> = { draft: "Draft", published: "Live", closed: "Closed" };
const PAGE_SIZE = 10;

export default function ExamsPage() {
  const router = useRouter();
  const { user, isAdmin, isSchoolLeader, isLearningSpecialist, isTeacher } = useAuth();
  // Teachers create CBT exams too; closing a published exam stays with school leadership
  const canEdit = isAdmin || isSchoolLeader || isLearningSpecialist || isTeacher || can(user?.role, "cbt", "edit");
  const canClose = isAdmin || isSchoolLeader || isLearningSpecialist;

  const [schoolId, setSchoolId] = useState("");
  const [noSchool, setNoSchool] = useState(false);
  const [exams, setExams] = useState([]);
  const [classes, setClasses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("");
  const [classFilter, setClassFilter] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [busyId, setBusyId] = useState("");
  const [page, setPage] = useState(1);
  const [confirm, setConfirm] = useState<{ kind: "close" | "delete"; exam: { _id: string; title: string } } | null>(null);
  const [studentUrl, setStudentUrl] = useState("/cbt");

  const loadExams = useCallback(async (school: string) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/exams?${new URLSearchParams({ schoolId: school })}`);
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || "Failed to load exams");
      setExams(data.exams || []);
    } catch (error) {
      console.error(error);
      toast.error("Failed to load exams");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Students sit exams on this same site, so build the link from wherever we're running
    setStudentUrl(`${window.location.origin}/cbt`);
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
    loadExams(stored);
    cachedFetch(`/api/teacher/classes?schoolId=${stored}`)
      .then((res) => res.json())
      .then((data) => setClasses(data.classes || []))
      .catch(() => {});
  }, [router, loadExams]);

  useEffect(() => setPage(1), [statusFilter, classFilter, searchQuery]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return exams.filter(
      (e) =>
        (!statusFilter || e.status === statusFilter) &&
        (!classFilter || (e.class?._id || e.class) === classFilter) &&
        (!q || [e.title, e.subject?.name, e.class?.name, e.accessCode].filter(Boolean).some((v) => String(v).toLowerCase().includes(q)))
    );
  }, [exams, statusFilter, classFilter, searchQuery]);

  const totals = useMemo(
    () => ({
      all: exams.length,
      live: exams.filter((e) => e.status === "published").length,
      drafts: exams.filter((e) => e.status === "draft").length,
    }),
    [exams]
  );
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const visible = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const act = async (exam, url: string, method: string, okMessage: (data: { exam?: { accessCode?: string } }) => string, body?: object) => {
    setBusyId(exam._id);
    try {
      const res = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || "Something went wrong");
      toast.success(okMessage(data));
      await loadExams(schoolId);
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Something went wrong");
      return false;
    } finally {
      setBusyId("");
    }
  };

  const publish = (exam) => act(exam, `/api/exams/${exam._id}/publish`, "PUT", (d) => `Exam is live. Access code ${d.exam?.accessCode}`, {});

  const runConfirm = async () => {
    if (!confirm) return;
    const { kind, exam } = confirm;
    const ok =
      kind === "close"
        ? await act(exam, `/api/exams/${exam._id}/close`, "PUT", () => "Exam closed")
        : await act(exam, `/api/exams/${exam._id}`, "DELETE", () => "Exam deleted");
    if (ok) setConfirm(null);
  };

  const copy = async (text: string, message: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(message);
    } catch {
      toast.error("Couldn't copy. Please copy it manually.");
    }
  };

  if (loading) return <LoadingBlock label="Loading exams…" />;

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        eyebrow="Teaching & learning"
        title="CBT exams"
        subtitle="Create computer-based tests, share the access code, and see results as students finish"
        actions={
          canEdit && !noSchool ? (
            <Link href="/dashboard/exams/create" className={btn.primary}>
              <Plus className="h-4 w-4" aria-hidden="true" /> Create exam
            </Link>
          ) : null
        }
      />

      {noSchool ? (
        <EmptyState icon={School} title="Choose a school first" text="Pick a school with the school switcher at the top of the page to see its exams." />
      ) : (
        <>
          {/* How students join */}
          <div className="mb-5 flex flex-col gap-3 rounded-2xl bg-gradient-to-r from-kc-ink to-kc-navy p-4 text-white shadow-md sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/15">
                <MonitorCheck className="h-5 w-5 text-kc-sun" aria-hidden="true" />
              </span>
              <p className="text-sm text-blue-50">
                Students open <span className="font-semibold text-white">{studentUrl.replace(/^https?:\/\//, "")}</span> and enter the exam&apos;s access code. Codes appear here once an exam is live.
              </p>
            </div>
            <div className="flex shrink-0 gap-2">
              <button type="button" onClick={() => copy(studentUrl, "Exam link copied")} className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-4 py-2 text-sm font-semibold transition hover:bg-white/25">
                <Copy className="h-4 w-4" aria-hidden="true" /> Copy link
              </button>
              <a href={studentUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-full bg-kc-sun px-4 py-2 text-sm font-semibold text-kc-ink transition hover:bg-amber-300">
                <ExternalLink className="h-4 w-4" aria-hidden="true" /> Open
              </a>
            </div>
          </div>

          {exams.length === 0 ? (
            <EmptyState
              icon={FileQuestion}
              title="No exams yet"
              text="Create an objective test with multiple-choice questions. Diagrams are supported, and marking is automatic."
              action={
                canEdit ? (
                  <Link href="/dashboard/exams/create" className={btn.primary}>
                    <Plus className="h-4 w-4" aria-hidden="true" /> Create exam
                  </Link>
                ) : null
              }
            />
          ) : (
            <>
              <div className="mb-5 grid grid-cols-3 gap-3 sm:gap-4">
                <StatTile icon={FileQuestion} label="Exams" value={totals.all} tone="navy" index={0} />
                <StatTile icon={CheckCircle2} label="Live now" value={totals.live} tone="leaf" index={1} />
                <StatTile icon={Pencil} label="Drafts" value={totals.drafts} tone={totals.drafts ? "sun" : "slate"} index={2} />
              </div>

              <div className="mb-4 grid gap-3 rounded-2xl border border-slate-200/70 bg-white p-3 shadow-sm sm:p-4 md:grid-cols-[minmax(0,1.5fr)_repeat(2,minmax(0,1fr))]">
                <SearchInput value={searchQuery} onChange={setSearchQuery} placeholder="Search title, subject or access code" label="Search exams" />
                <select aria-label="Filter by class" value={classFilter} onChange={(e) => setClassFilter(e.target.value)} className={inputClass}>
                  <option value="">All classes</option>
                  {classes.map((c) => (
                    <option key={c._id} value={c._id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <select aria-label="Filter by status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={inputClass}>
                  <option value="">Any status</option>
                  <option value="draft">Draft</option>
                  <option value="published">Live</option>
                  <option value="closed">Closed</option>
                </select>
              </div>

              {filtered.length === 0 ? (
                <EmptyState icon={FileQuestion} title="No exams match" text="Try a different search, class or status." />
              ) : (
                <>
                  <ul className="space-y-3">
                    {visible.map((exam, i) => {
                      const busy = busyId === exam._id;
                      return (
                        <li
                          key={exam._id}
                          className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm transition hover:shadow-md motion-safe:animate-kc-fade-up sm:p-5"
                          style={{ animationDelay: `${Math.min(i, 8) * 40}ms` }}
                        >
                          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <h2 className="font-semibold text-kc-ink">{exam.title}</h2>
                                <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_STYLE[exam.status] || STATUS_STYLE.draft}`}>
                                  {exam.status === "published" && <span className="mr-1 inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500 align-middle" aria-hidden="true" />}
                                  {STATUS_LABEL[exam.status] || exam.status}
                                </span>
                              </div>
                              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-500">
                                {[exam.class?.name, exam.subject?.name, [exam.term, exam.academicYear].filter(Boolean).join(" ")].filter(Boolean).join(" · ")}
                                <span className="inline-flex items-center gap-1">
                                  · <Clock className="h-3.5 w-3.5" aria-hidden="true" /> {exam.durationMinutes} min
                                </span>
                                <span>· {exam.totalMarks} marks</span>
                              </p>
                              {exam.status === "published" && exam.accessCode && (
                                <button
                                  type="button"
                                  onClick={() => copy(exam.accessCode, "Access code copied")}
                                  className="mt-2 inline-flex items-center gap-2 rounded-xl border border-dashed border-kc-navy/30 bg-kc-sky/50 px-3 py-1.5 text-sm text-kc-navy transition hover:bg-kc-sky"
                                  aria-label={`Copy access code ${exam.accessCode}`}
                                >
                                  Access code
                                  <span className="font-mono text-base font-bold tracking-[0.25em]">{exam.accessCode}</span>
                                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              <Link href={`/dashboard/exams/${exam._id}/preview`} className={btn.ghost}>
                                <Eye className="h-4 w-4" aria-hidden="true" /> View
                              </Link>
                              {canEdit && (
                                <Link href={`/dashboard/exams/${exam._id}/edit`} className={btn.ghost}>
                                  <Pencil className="h-4 w-4" aria-hidden="true" /> Edit
                                </Link>
                              )}
                              {exam.status !== "draft" && (
                                <Link href={`/dashboard/exams/${exam._id}/results`} className={btn.ghost}>
                                  <BarChart3 className="h-4 w-4" aria-hidden="true" /> Results
                                </Link>
                              )}
                              {exam.toMark > 0 && (
                                <Link href={`/dashboard/exams/${exam._id}/marking`} className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1.5 text-sm font-semibold text-amber-800 ring-1 ring-amber-200 transition hover:bg-amber-100">
                                  <PenLine className="h-4 w-4" aria-hidden="true" /> {exam.toMark} to mark
                                </Link>
                              )}
                              {canEdit && exam.status === "draft" && (
                                <>
                                  <button type="button" onClick={() => setConfirm({ kind: "delete", exam })} disabled={busy} className={btn.danger}>
                                    <Trash2 className="h-4 w-4" aria-hidden="true" /> Delete
                                  </button>
                                  <button type="button" onClick={() => publish(exam)} disabled={busy} className={`${btn.primary} !px-4 !py-2`}>
                                    {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
                                    Publish
                                  </button>
                                </>
                              )}
                              {canClose && exam.status === "published" && (
                                <button
                                  type="button"
                                  onClick={() => setConfirm({ kind: "close", exam })}
                                  disabled={busy}
                                  className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-amber-700 transition hover:bg-amber-50 disabled:opacity-50"
                                >
                                  <XCircle className="h-4 w-4" aria-hidden="true" /> Close
                                </button>
                              )}
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                  <Pager page={currentPage} pageSize={PAGE_SIZE} total={filtered.length} onPage={setPage} noun="exams" />
                </>
              )}
            </>
          )}
        </>
      )}

      {confirm && (
        <ConfirmDialog
          title={confirm.kind === "close" ? `Close “${confirm.exam.title}”?` : `Delete “${confirm.exam.title}”?`}
          message={
            confirm.kind === "close"
              ? "Students will no longer be able to start or continue this exam. Results already submitted are kept."
              : "This draft exam and its questions will be permanently deleted."
          }
          confirmLabel={confirm.kind === "close" ? "Close exam" : "Delete"}
          busy={busyId === confirm.exam._id}
          onConfirm={runConfirm}
          onCancel={() => setConfirm(null)}
        />
      )}
    </div>
  );
}
