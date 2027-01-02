"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "react-hot-toast";
import html2canvas from "html2canvas";
import { jsPDF } from "jspdf";
import { AlertTriangle, CheckCircle2, Download, Edit2, FileText, Loader2, Plus, School, Settings2, Trash2, Undo2 } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import NurseryReportCard from "@/components/dashboard-components/report-cards/NurseryReportCard";
import PrimaryReportCard from "@/components/dashboard-components/report-cards/PrimaryReportCard";
import { resolveTypeConfig } from "@/utils/reportCardConfig";
import { signoffForCard } from "@/utils/reportCardSignoff";
import { can } from "@/utils/roles";
import { REVIEW_LABEL, reviewStatus as statusOf } from "@/utils/reportCardReview";
import { btn, ConfirmDialog, EmptyState, inputClass, LoadingBlock, PageHeader, Pager, SearchInput, StatTile } from "@/components/dashboard-ui";

// The setup the card was created with; older cards (no snapshot) show every section
const cardFieldConfig = (card) => (card?.fieldConfig ? resolveTypeConfig(card.cardType, card.fieldConfig) : null);
const studentNameOf = (card) => [card.student?.firstName, card.student?.lastName].filter(Boolean).join(" ") || "Unknown student";

const PAGE_SIZE = 15;
const TYPE_STYLE: Record<string, string> = {
  nursery: "bg-amber-50 text-amber-700",
  primary: "bg-kc-sky text-kc-navy",
  secondary: "bg-violet-50 text-violet-700",
};
const STATUS_STYLE: Record<string, string> = {
  approved: "bg-emerald-50 text-emerald-700",
  awaiting: "bg-amber-50 text-amber-800",
  returned: "bg-red-50 text-red-700",
  draft: "bg-slate-100 text-slate-600",
};
// The status staff see (the server sends it; older responses fall back to working it out here)
const stateOf = (card) => card.reviewStatus || statusOf(card);
// The latest "sent back" note, shown to the teacher
const lastReturn = (card) => (stateOf(card) === "returned" ? [...(card.review || [])].reverse().find((r) => r.action === "returned") : null);
const MISSING_LABEL = { scores: "missing scores", comments: "missing comments" };

export default function ReportCardsPage() {
  const { user, token, isAdmin, isSchoolLeader, isLearningSpecialist, isTeacher } = useAuth();
  // Teachers create, edit and download report cards; deleting is for school leadership.
  const canEditCards = isAdmin || isSchoolLeader || isLearningSpecialist || isTeacher || can(user?.role, "report-cards", "edit");
  const canDeleteCards = isAdmin || isSchoolLeader || isLearningSpecialist || can(user?.role, "report-cards", "edit");
  const canConfigure = isAdmin || isSchoolLeader || isLearningSpecialist || can(user?.role, "report-cards", "edit");

  const [schoolId, setSchoolId] = useState("");
  const [noSchool, setNoSchool] = useState(false);
  const [reportCards, setReportCards] = useState([]);
  const [loading, setLoading] = useState(true);
  const [school, setSchool] = useState(null);
  const [schoolSignoff, setSchoolSignoff] = useState(null);
  const [query, setQuery] = useState("");
  const [classFilter, setClassFilter] = useState("");
  const [cardType, setCardType] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [downloadCard, setDownloadCard] = useState(null);
  const [requireApproval, setRequireApproval] = useState(false);
  const [canApprove, setCanApprove] = useState(false);
  // Approving: { ids, title } then the server's check of those cards
  const [approveTarget, setApproveTarget] = useState(null);
  const [approveCheck, setApproveCheck] = useState(null);
  const [returnTarget, setReturnTarget] = useState(null);
  const [returnReason, setReturnReason] = useState("");
  const [reviewBusy, setReviewBusy] = useState(false);
  const [approveClass, setApproveClass] = useState("");

  useEffect(() => {
    const stored = localStorage.getItem("activeSchoolId") || localStorage.getItem("schoolId");
    if (stored) setSchoolId(stored);
    else {
      setNoSchool(true);
      setLoading(false);
    }
  }, []);

  const loadReports = useCallback(async () => {
    if (!schoolId || !token) return;
    setLoading(true);
    try {
      const response = await fetch(`/api/report-cards?schoolId=${encodeURIComponent(schoolId)}`);
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.message || "Failed to load report cards");
      setReportCards(data.reportCards || []);
      setSchoolSignoff(data.signoff || null);
      setRequireApproval(!!data.requireApproval);
      setCanApprove(!!data.canApprove);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to load report cards");
    } finally {
      setLoading(false);
    }
  }, [schoolId, token]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  useEffect(() => {
    if (!schoolId || !token) return;
    fetch(`/api/schools/${schoolId}`)
      .then((r) => r.json())
      .then((d) => d?.success && d.school && setSchool(d.school))
      .catch(() => {});
  }, [schoolId, token]);

  useEffect(() => setPage(1), [query, classFilter, cardType, status]);

  const classOptions = useMemo(
    () => Array.from(new Set(reportCards.map((c) => c.class?.name).filter(Boolean))).sort((a: string, b: string) => a.localeCompare(b, undefined, { numeric: true })),
    [reportCards]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return reportCards.filter(
      (c) =>
        (!cardType || c.cardType === cardType) &&
        (!status || stateOf(c) === status) &&
        (!classFilter || c.class?.name === classFilter) &&
        (!q || [studentNameOf(c), c.term, c.academicYear].filter(Boolean).some((v) => String(v).toLowerCase().includes(q)))
    );
  }, [reportCards, query, classFilter, cardType, status]);

  const totals = useMemo(
    () => ({
      all: reportCards.length,
      approved: reportCards.filter((c) => stateOf(c) === "approved").length,
      awaiting: reportCards.filter((c) => stateOf(c) === "awaiting").length,
      drafts: reportCards.filter((c) => stateOf(c) === "draft" || stateOf(c) === "returned").length,
    }),
    [reportCards]
  );
  const awaitingClasses = useMemo(
    () =>
      Array.from(new Set(reportCards.filter((c) => stateOf(c) === "awaiting").map((c) => c.class?.name).filter(Boolean))).sort((a: string, b: string) =>
        a.localeCompare(b, undefined, { numeric: true })
      ),
    [reportCards]
  );
  const showReview = requireApproval || totals.awaiting > 0 || reportCards.some((c) => stateOf(c) === "returned");
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const visible = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const filtersActive = Boolean(query || classFilter || cardType || status);

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const response = await fetch(`/api/report-cards/${deleteTarget._id}`, { method: "DELETE" });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.message || "Unable to delete report card");
      setReportCards((list) => list.filter((c) => c._id !== deleteTarget._id));
      toast.success("Report card deleted");
      setDeleteTarget(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to delete report card");
    } finally {
      setDeleting(false);
    }
  };

  const review = async (payload) => {
    const response = await fetch("/api/report-cards/review", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ schoolId, ...payload }),
    });
    const data = await response.json();
    if (!response.ok || !data.success) throw new Error(data.message || "Couldn't save. Please try again.");
    return data;
  };

  const openApprove = async (ids, title) => {
    setApproveTarget({ ids, title });
    setApproveCheck(null);
    try {
      setApproveCheck(await review({ ids, action: "check" }));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't check these report cards");
      setApproveTarget(null);
    }
  };

  const approveByClass = () => {
    const ids = reportCards.filter((c) => stateOf(c) === "awaiting" && c.class?.name === approveClass).map((c) => c._id);
    if (ids.length) openApprove(ids, `Approve report cards for ${approveClass}?`);
  };

  const handleApprove = async () => {
    if (!approveTarget) return;
    setReviewBusy(true);
    try {
      const data = await review({ ids: approveTarget.ids, action: "approve" });
      toast.success(data.message);
      setApproveTarget(null);
      setApproveClass("");
      await loadReports();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't approve");
    } finally {
      setReviewBusy(false);
    }
  };

  const handleReturn = async () => {
    if (!returnTarget) return;
    if (returnReason.trim().length < 3) {
      toast.error("Say why you're sending it back");
      return;
    }
    setReviewBusy(true);
    try {
      const data = await review({ ids: [returnTarget._id], action: "return", reason: returnReason.trim() });
      toast.success(data.message);
      setReturnTarget(null);
      setReturnReason("");
      await loadReports();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't send it back");
    } finally {
      setReviewBusy(false);
    }
  };

  const handleDownloadPdf = async (card) => {
    if (downloadCard) return;
    setDownloadCard(card);
    // Let the off-screen card render before capturing it
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const preview = document.getElementById("report-card-download-preview");
    if (!preview) {
      toast.error("Preview is not ready yet");
      setDownloadCard(null);
      return;
    }
    try {
      const canvas = await html2canvas(preview, { scale: 2, backgroundColor: "#ffffff", useCORS: true });
      const pdf = new jsPDF("p", "mm", "a4");
      const margin = 8;
      const pageW = pdf.internal.pageSize.getWidth() - margin * 2;
      const pageH = pdf.internal.pageSize.getHeight() - margin * 2;
      // Fit the whole card on one A4 page: full width, or scaled down if it's taller than the page
      let w = pageW;
      let h = (canvas.height * w) / canvas.width;
      if (h > pageH) {
        h = pageH;
        w = (canvas.width * h) / canvas.height;
      }
      pdf.addImage(canvas.toDataURL("image/png"), "PNG", margin + (pageW - w) / 2, margin, w, h);
      const safeName = studentNameOf(card).replace(/[^a-zA-Z0-9-_ ]/g, "").trim() || "student";
      pdf.save(`${card.cardType}-report-card-${safeName}.pdf`);
      toast.success("PDF downloaded");
    } catch (error) {
      console.error(error);
      toast.error("Unable to download PDF");
    } finally {
      setDownloadCard(null);
    }
  };

  const schoolName = school?.name || user?.schoolName || user?.school || (typeof window !== "undefined" ? localStorage.getItem("schoolName") : "") || "School Name";
  const schoolLogo = school?.logo || user?.schoolLogo || (typeof window !== "undefined" ? localStorage.getItem("schoolLogo") : "") || "";

  const Actions = ({ card, compact = false }: { card: any; compact?: boolean }) => {
    const downloading = downloadCard?._id === card._id;
    return (
      <div className={`flex flex-wrap items-center gap-1 ${compact ? "" : "justify-end"}`}>
        {canApprove && stateOf(card) === "awaiting" && (
          <>
            <button
              type="button"
              onClick={() => openApprove([card._id], `Approve ${studentNameOf(card)}'s report card?`)}
              className={`${btn.ghost} text-emerald-700 hover:!bg-emerald-50`}
              aria-label={`Approve report card for ${studentNameOf(card)}`}
            >
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              <span className={compact ? "" : "hidden lg:inline"}>Approve</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setReturnTarget(card);
                setReturnReason("");
              }}
              className={`${btn.ghost} text-red-700 hover:!bg-red-50`}
              aria-label={`Send back report card for ${studentNameOf(card)}`}
            >
              <Undo2 className="h-4 w-4" aria-hidden="true" />
              <span className={compact ? "" : "hidden lg:inline"}>Send back</span>
            </button>
          </>
        )}
        <button
          type="button"
          onClick={() => handleDownloadPdf(card)}
          disabled={Boolean(downloadCard)}
          className={`${btn.ghost} text-emerald-700 hover:!bg-emerald-50 hover:!text-emerald-800 disabled:opacity-50`}
          aria-label={`Download PDF for ${studentNameOf(card)}`}
        >
          {downloading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Download className="h-4 w-4" aria-hidden="true" />}
          <span className={compact ? "" : "hidden lg:inline"}>PDF</span>
        </button>
        {canEditCards && (
          <Link href={`/dashboard/report-cards/${card._id}/edit`} className={btn.ghost} aria-label={`Edit report card for ${studentNameOf(card)}`}>
            <Edit2 className="h-4 w-4" aria-hidden="true" />
            <span className={compact ? "" : "hidden lg:inline"}>Edit</span>
          </Link>
        )}
        {canDeleteCards && (
          <button type="button" onClick={() => setDeleteTarget(card)} className={btn.danger} aria-label={`Delete report card for ${studentNameOf(card)}`}>
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>
    );
  };

  const Chips = ({ card }) => {
    const state = stateOf(card);
    const note = lastReturn(card);
    return (
      <span className="block">
        <span className="flex flex-wrap gap-1.5">
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${TYPE_STYLE[card.cardType] || "bg-slate-100 text-slate-600"}`}>{card.cardType}</span>
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_STYLE[state] || STATUS_STYLE.draft}`}>{REVIEW_LABEL[state] || "Draft"}</span>
          {card.status === "published" && state !== "approved" && <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">Parents see the approved version</span>}
        </span>
        {note?.reason && <span className="mt-1 block max-w-xs text-xs text-red-700">Sent back: {note.reason}</span>}
      </span>
    );
  };

  if (loading) return <LoadingBlock label="Loading report cards…" />;

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        eyebrow="Teaching & learning"
        title="Report cards"
        subtitle="Create, edit and download your students' termly report cards"
        actions={
          noSchool ? null : (
            <>
              {canConfigure && (
                <Link href="/dashboard/report-cards/settings" className={btn.secondary}>
                  <Settings2 className="h-4 w-4" aria-hidden="true" /> Settings
                </Link>
              )}
              {canEditCards && (
                <Link href="/dashboard/report-cards/create" className={btn.primary}>
                  <Plus className="h-4 w-4" aria-hidden="true" /> New report card
                </Link>
              )}
            </>
          )
        }
      />

      {noSchool ? (
        <EmptyState icon={School} title="Choose a school first" text="Pick a school with the school switcher at the top of the page to see its report cards." />
      ) : reportCards.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="No report cards yet"
          text="Create a report card for a student. Parents see it as soon as it's published."
          action={
            canEditCards ? (
              <Link href="/dashboard/report-cards/create" className={btn.primary}>
                <Plus className="h-4 w-4" aria-hidden="true" /> New report card
              </Link>
            ) : null
          }
        />
      ) : (
        <>
          <div className={`mb-6 grid gap-3 sm:gap-4 ${showReview ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3"}`}>
            <StatTile icon={FileText} label="Report cards" value={totals.all} tone="navy" index={0} />
            <StatTile icon={FileText} label={showReview ? "Approved" : "Published"} value={totals.approved} tone="leaf" index={1} />
            {showReview && <StatTile icon={CheckCircle2} label="Awaiting approval" value={totals.awaiting} tone={totals.awaiting ? "sun" : "slate"} index={2} />}
            <StatTile icon={Edit2} label={showReview ? "Drafts & sent back" : "Drafts"} value={totals.drafts} tone={totals.drafts ? "sun" : "slate"} index={3} />
          </div>

          {canApprove && awaitingClasses.length > 0 && (
            <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50/60 p-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-amber-900">
                <strong>{totals.awaiting}</strong> report card{totals.awaiting === 1 ? " is" : "s are"} awaiting your approval.
              </p>
              <div className="flex gap-2">
                <select aria-label="Class to approve" value={approveClass} onChange={(e) => setApproveClass(e.target.value)} className={inputClass}>
                  <option value="">Choose a class</option>
                  {awaitingClasses.map((c: string) => (
                    <option key={c} value={c}>
                      {c} ({reportCards.filter((x) => stateOf(x) === "awaiting" && x.class?.name === c).length})
                    </option>
                  ))}
                </select>
                <button type="button" onClick={approveByClass} disabled={!approveClass} className={`${btn.primary} whitespace-nowrap disabled:opacity-50`}>
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Approve class
                </button>
              </div>
            </div>
          )}

          <div className="mb-4 rounded-2xl border border-slate-200/70 bg-white p-3 shadow-sm sm:p-4">
            <div className="grid gap-3 md:grid-cols-[minmax(0,1.5fr)_repeat(3,minmax(0,1fr))]">
              <SearchInput value={query} onChange={setQuery} placeholder="Search student, term or year" label="Search report cards" />
              <select aria-label="Filter by class" value={classFilter} onChange={(e) => setClassFilter(e.target.value)} className={inputClass}>
                <option value="">All classes</option>
                {classOptions.map((c: string) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <select aria-label="Filter by type" value={cardType} onChange={(e) => setCardType(e.target.value)} className={inputClass}>
                <option value="">All types</option>
                <option value="nursery">Nursery</option>
                <option value="primary">Primary</option>
                <option value="secondary">Secondary</option>
              </select>
              <select aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)} className={inputClass}>
                <option value="">Any status</option>
                <option value="draft">Draft</option>
                {showReview && <option value="awaiting">Awaiting approval</option>}
                {showReview && <option value="returned">Sent back</option>}
                <option value="approved">{showReview ? "Approved" : "Published"}</option>
              </select>
            </div>
            {filtersActive && (
              <div className="mt-3 flex items-center justify-between text-sm">
                <p className="text-slate-500">
                  {filtered.length} matching report card{filtered.length === 1 ? "" : "s"}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setClassFilter("");
                    setCardType("");
                    setStatus("");
                  }}
                  className="font-medium text-kc-navy hover:underline"
                >
                  Clear filters
                </button>
              </div>
            )}
          </div>

          {filtered.length === 0 ? (
            <EmptyState icon={FileText} title="No report cards match" text="Try a different student, class, type or status." />
          ) : (
            <>
              {/* Desktop */}
              <div className="hidden overflow-hidden rounded-2xl border border-slate-200/70 bg-white shadow-sm md:block">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th scope="col" className="px-5 py-3">Student</th>
                      <th scope="col" className="px-5 py-3">Class</th>
                      <th scope="col" className="px-5 py-3">Term</th>
                      <th scope="col" className="px-5 py-3">Type & status</th>
                      <th scope="col" className="px-5 py-3 text-right"><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visible.map((card) => (
                      <tr key={card._id} className="transition-colors hover:bg-kc-cream/50">
                        <td className="px-5 py-3 font-semibold text-kc-ink">{studentNameOf(card)}</td>
                        <td className="px-5 py-3 text-slate-600">{card.class?.name || "—"}</td>
                        <td className="px-5 py-3 text-slate-600">
                          {card.term}
                          <span className="block text-xs text-slate-400">{card.academicYear}</span>
                        </td>
                        <td className="px-5 py-3">
                          <Chips card={card} />
                        </td>
                        <td className="px-5 py-3">
                          <Actions card={card} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile */}
              <ul className="space-y-3 md:hidden">
                {visible.map((card) => (
                  <li key={card._id} className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-kc-ink">{studentNameOf(card)}</p>
                        <p className="text-sm text-slate-500">{[card.class?.name, card.term, card.academicYear].filter(Boolean).join(" · ")}</p>
                      </div>
                      <Chips card={card} />
                    </div>
                    <div className="mt-3 border-t border-slate-100 pt-2">
                      <Actions card={card} compact />
                    </div>
                  </li>
                ))}
              </ul>

              <Pager page={currentPage} pageSize={PAGE_SIZE} total={filtered.length} onPage={setPage} noun="report cards" />
            </>
          )}
        </>
      )}

      {/* Off-screen render used to build the PDF */}
      {downloadCard && (
        <div id="report-card-download-preview" className="fixed left-[-9999px] top-0 w-[850px] bg-white p-4" aria-hidden="true">
          {downloadCard.cardType === "nursery" ? (
            <NurseryReportCard
              data={downloadCard.nurseryData || {}}
              studentName={studentNameOf(downloadCard)}
              className={downloadCard.class?.name || ""}
              teacher={downloadCard.nurseryData?.teacher || ""}
              term={downloadCard.term}
              academicYear={downloadCard.academicYear}
              schoolName={schoolName}
              schoolLogo={schoolLogo}
              config={cardFieldConfig(downloadCard)}
              signoff={signoffForCard(downloadCard, schoolSignoff)}
            />
          ) : (
            <PrimaryReportCard
              data={(downloadCard.cardType === "secondary" ? downloadCard.secondaryData : downloadCard.primaryData) || {}}
              studentName={studentNameOf(downloadCard)}
              className={downloadCard.class?.name || ""}
              teacher={(downloadCard.cardType === "secondary" ? downloadCard.secondaryData : downloadCard.primaryData)?.teacher || ""}
              term={downloadCard.term}
              academicYear={downloadCard.academicYear}
              schoolName={schoolName}
              schoolLogo={schoolLogo}
              config={cardFieldConfig(downloadCard)}
              signoff={signoffForCard(downloadCard, schoolSignoff)}
            />
          )}
        </div>
      )}

      {approveTarget && (
        <ConfirmDialog
          title={approveTarget.title}
          tone="primary"
          confirmLabel={!approveCheck ? "Checking…" : approveCheck.ready === 0 ? "Close" : `Approve ${approveCheck.ready}`}
          busy={reviewBusy}
          onConfirm={() => (!approveCheck ? undefined : approveCheck.ready === 0 ? setApproveTarget(null) : handleApprove())}
          onCancel={() => !reviewBusy && setApproveTarget(null)}
          message={
            !approveCheck ? (
              <span className="inline-flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Checking the report cards…
              </span>
            ) : approveCheck.ready === 0 ? (
              <p>None of these report cards are awaiting approval any more.</p>
            ) : (
              <div className="space-y-3">
                <p>
                  <strong>{approveCheck.ready}</strong> report card{approveCheck.ready === 1 ? "" : "s"} will be approved. Parents will be able to see{" "}
                  {approveCheck.ready === 1 ? "it" : "them"} straight away, and they{"'"}ll be told once.
                </p>
                {approveCheck.cards.some((c) => c.reviewStatus === "awaiting" && c.changesToApproved) && (
                  <p className="text-slate-500">Cards that were approved before will show parents the new changes.</p>
                )}
                {approveCheck.cards.filter((c) => c.reviewStatus === "awaiting" && c.missing.length).length > 0 && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-900">
                    <p className="flex items-center gap-1.5 font-semibold">
                      <AlertTriangle className="h-4 w-4" aria-hidden="true" /> Check these first
                    </p>
                    <ul className="mt-1 max-h-40 list-disc space-y-0.5 overflow-y-auto pl-5">
                      {approveCheck.cards
                        .filter((c) => c.reviewStatus === "awaiting" && c.missing.length)
                        .map((c) => (
                          <li key={c.id}>
                            {c.student || "Unknown student"}: {c.missing.map((m) => MISSING_LABEL[m] || m).join(" and ")}
                          </li>
                        ))}
                    </ul>
                  </div>
                )}
              </div>
            )
          }
        />
      )}

      {returnTarget && (
        <ConfirmDialog
          title="Send this report card back?"
          tone="danger"
          confirmLabel="Send back"
          busy={reviewBusy}
          onConfirm={handleReturn}
          onCancel={() => !reviewBusy && setReturnTarget(null)}
          message={
            <div className="space-y-2">
              <p>
                {studentNameOf(returnTarget)}{"'"}s report card goes back to the teacher with your reason.{" "}
                {returnTarget.status === "published" ? "Parents keep seeing the approved version." : "Parents won't see it."}
              </p>
              <label className="block text-sm font-medium text-kc-ink" htmlFor="return-reason">
                Reason
              </label>
              <textarea
                id="return-reason"
                value={returnReason}
                onChange={(e) => setReturnReason(e.target.value)}
                maxLength={500}
                rows={3}
                className={inputClass}
                placeholder="For example: Maths score is missing"
              />
            </div>
          }
        />
      )}

      {deleteTarget && (
        <ConfirmDialog
          title="Delete this report card?"
          message={`${studentNameOf(deleteTarget)}'s ${deleteTarget.term || ""} ${deleteTarget.academicYear || ""} report card will be permanently deleted, and parents will no longer see it.`}
          busy={deleting}
          onConfirm={handleDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
}
