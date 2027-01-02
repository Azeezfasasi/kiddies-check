"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { toast } from "react-hot-toast";
import { AlertCircle } from "lucide-react";
import Link from "next/link";
import { btn, LoadingBlock } from "@/components/dashboard-ui";
import { useAuth } from "@/context/AuthContext";
import type { Loose } from "@/types/loose";
import ReportCardForm, { type ReportCardPayload } from "../../components/ReportCardForm";
import { dataKey, reviewStatus } from "@/utils/reportCardReview";

// Staff edit the latest version: changes waiting for approval, if any, otherwise the card itself
const withPending = (card: Loose) => {
  const p = card.pendingEdit;
  if (!p) return card;
  const key = dataKey(card.cardType);
  return { ...card, [key]: p[key] ?? card[key], notes: p.notes ?? card.notes, term: p.term ?? card.term, academicYear: p.academicYear ?? card.academicYear };
};

export default function EditReportCardPage() {
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  const { user, token } = useAuth();
  const [card, setCard] = useState<Loose | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!token) return;

    const loadCard = async () => {
      try {
        const res = await fetch(`/api/report-cards/${id}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.message || "Failed to load report card");
        setCard(withPending(data.reportCard));
      } catch (err) {
        setError(err.message);
      }
    };

    loadCard();
  }, [id, token]);

  const handleUpdate = async (payload: ReportCardPayload) => {
    const response = await fetch(`/api/report-cards/${id}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        "x-user-id": user?._id || localStorage.getItem("userId") || "",
      },
      body: JSON.stringify(payload),
    });

    const data = await response.json();
    if (!response.ok || !data.success) throw new Error(data.message || "Failed to update report card");
    const saved = data.reportCard ? data.reportCard.reviewStatus || reviewStatus(data.reportCard) : null;
    toast.success(
      data.message ||
        (saved === "awaiting"
          ? "Sent for approval. Parents will see it once it's approved."
          : payload.status === "draft"
            ? "Draft saved"
            : card?.status === "published"
              ? "Report card updated. Parents will see the changes."
              : "Report card published. Parents can see it now.")
    );
    router.push("/dashboard/report-cards");
  };

  if (error) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
          <AlertCircle className="h-7 w-7" aria-hidden="true" />
        </span>
        <h1 className="mt-4 font-display text-2xl font-semibold text-kc-ink">We couldn&apos;t open this report card</h1>
        <p className="mt-1 text-sm text-slate-500">{error}</p>
        <Link href="/dashboard/report-cards" className={`${btn.secondary} mt-6`}>
          Back to report cards
        </Link>
      </div>
    );
  }

  if (!card) return <LoadingBlock label="Loading report card…" />;

  const studentName = card.student ? `${card.student.firstName || ""} ${card.student.lastName || ""}`.trim() : "this student";
  const state = card.reviewStatus || reviewStatus(card);
  const sentBack = state === "returned" ? [...(card.review || [])].reverse().find((r) => r.action === "returned") : null;
  const reviewNote =
    state === "returned"
      ? ` Sent back${sentBack?.by?.firstName ? ` by ${sentBack.by.firstName}` : ""}: ${sentBack?.reason || "no reason given"}`
      : state === "awaiting"
        ? card.status === "published"
          ? " Changes are awaiting approval; parents see the approved version until then."
          : " Awaiting approval."
        : "";

  return (
    <ReportCardForm
      title="Edit Report Card"
      description={
        card.status === "published"
          ? `Editing ${studentName}'s published report card.${reviewNote || " Parents see the changes as soon as you save."}`
          : `Editing ${studentName}'s report card.${reviewNote}`
      }
      submitLabel="Save changes"
      initialCard={card}
      onSubmit={handleUpdate}
    />
  );
}
