"use client";

import { useEffect, useState } from "react";
import { Loader, MessageCircle } from "lucide-react";
import toast from "react-hot-toast";
import ModalFrame, { dangerButton, inputClass, labelClass, primaryButton, secondaryButton } from "./ModalFrame";
import { PAYMENT_METHODS, billingRequest, feesOnly, formatCurrency, isCarriedForward, toInputDate } from "./billingUtils";

const REMINDER_COOLDOWN_MS = 12 * 60 * 60 * 1000;

const ACTION_COPY = {
  "mark-paid": {
    title: "Mark as Fully Paid",
    description: "Records a payment for each student's full outstanding balance.",
    confirm: "Mark as Paid",
    skipReason: "already paid, waived or carried forward",
  },
  "record-payment": {
    title: "Record Same Payment",
    description: "Records the same amount for every selected student. Amounts above a student's balance are capped at that balance.",
    confirm: "Record Payments",
    skipReason: "already paid, waived or carried forward",
  },
  remind: {
    title: "Send Payment Reminder",
    description: "Emails each parent/guardian their child's outstanding balance and fee breakdown.",
    confirm: "Send Reminders",
    skipReason: "not owing, no email on record, or reminded in the last 12 hours",
  },
  discount: {
    title: "Apply Discount / Scholarship",
    description: "Replaces any existing discount on the selected bills. Discounts apply to this term's fees, not brought-forward balances. Use 0 to remove.",
    confirm: "Apply Discount",
    skipReason: "carried forward to a later term",
  },
  waive: {
    title: "Waive Fees",
    description: "Waived students owe nothing for this term, including any balance brought forward. Payments already recorded are kept.",
    confirm: "Waive Fees",
    skipReason: "already waived or carried forward",
  },
  unwaive: {
    title: "Remove Fee Waiver",
    description: "The selected students will owe their fees for this term again.",
    confirm: "Remove Waiver",
    skipReason: "not waived",
  },
};

const isOwing = (b) => !b.waived && b.balance > 0 && !isCarriedForward(b);

const naira = (n) => `₦${(Number(n) || 0).toLocaleString("en-NG", { maximumFractionDigits: n < 100 ? 2 : 0 })}`;

/** What a WhatsApp send would do, shown before anything is sent. */
function WhatsAppPreview({ preview }) {
  const skipped = Object.entries(preview.skipped || {}).map(([reason, n]) => [reason, Number(n)] as const);
  const skippedTotal = skipped.reduce((sum, [, n]) => sum + n, 0);
  const u = preview.usage;
  return (
    <div className="mt-3 space-y-2 rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 text-sm text-slate-700" aria-live="polite">
      <p>
        <strong>{preview.messages}</strong> WhatsApp message{preview.messages === 1 ? "" : "s"} to <strong>{preview.recipients}</strong> parent
        {preview.recipients === 1 ? "" : "s"}
        {preview.children > preview.messages ? ` (${preview.children} children: brothers and sisters share one message)` : ""}.
      </p>
      {skippedTotal > 0 && (
        <div>
          <p>{skippedTotal} skipped:</p>
          <ul className="ml-4 list-disc text-xs text-slate-600">
            {skipped.map(([reason, n]) => (
              <li key={reason}>
                {reason}: {n}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p>
        Estimated cost: <strong>{naira(preview.estimatedCost)}</strong> <span className="text-xs text-slate-500">({naira(preview.costPerMessage)} each)</span>
      </p>
      {u && (
        <p className="text-xs text-slate-600">
          This month: {u.used} of {u.limit} WhatsApp messages used.
        </p>
      )}
      {preview.overLimit > 0 && (
        <p className="rounded-md bg-amber-50 p-2 text-xs text-amber-800">
          {preview.overLimit} {preview.overLimit === 1 ? "message is" : "messages are"} over this month&rsquo;s limit and will go by email instead.
        </p>
      )}
      {preview.quietHours && <p className="text-xs text-slate-600">It&rsquo;s between 8pm and 7am, so WhatsApp messages will go at 7am.</p>}
    </div>
  );
}

export default function BulkActionModal({ token, schoolId, action, bills, onClose, onDone }) {
  const [amount, setAmount] = useState("");
  const [discountType, setDiscountType] = useState("fixed");
  const [method, setMethod] = useState("cash");
  const [reference, setReference] = useState("");
  const [paidAt, setPaidAt] = useState(toInputDate(new Date()));
  const [note, setNote] = useState("");
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const [notifyParent, setNotifyParent] = useState(true);
  const [saving, setSaving] = useState(false);
  const [useWhatsApp, setUseWhatsApp] = useState(false);
  const [waPreview, setWaPreview] = useState(null);
  const [waError, setWaError] = useState("");

  const copy = ACTION_COPY[action];
  const isPayment = action === "mark-paid" || action === "record-payment";
  const numericAmount = Number(amount);

  const eligibleBills = bills.filter((b) => {
    switch (action) {
      case "mark-paid":
      case "record-payment":
        return isOwing(b);
      case "remind":
        return (
          isOwing(b) &&
          b.canEmail !== false &&
          !(b.lastReminderAt && Date.now() - new Date(b.lastReminderAt).getTime() < REMINDER_COOLDOWN_MS)
        );
      case "waive":
        return !b.waived && !isCarriedForward(b);
      case "unwaive":
        return b.waived;
      default:
        return !isCarriedForward(b);
    }
  });
  const eligible = eligibleBills.length;
  const owingBills = bills.filter(isOwing);
  const owingKey = owingBills.map((b) => b._id).join(",");

  // WhatsApp reminders: preview who would get one and the cost (nothing is sent until confirmed)
  useEffect(() => {
    if (action !== "remind" || !owingKey) return;
    let live = true;
    billingRequest(token, "/api/whatsapp/fee-reminders", { method: "POST", body: JSON.stringify({ schoolId, billIds: owingKey.split(",") }) })
      .then((d) => live && setWaPreview(d.preview))
      .catch((e) => live && setWaError(e.message));
    return () => {
      live = false;
    };
  }, [action, owingKey, schoolId, token]);
  // Hidden when WhatsApp can't be used at all here (free plan, or the school has fee reminders off)
  const waOffForSchool = waPreview?.freeMode || (waPreview?.blocked && /switched off/.test(waPreview.blocked));
  const waMessages = useWhatsApp && waPreview && !waPreview.blocked ? waPreview.messages - (waPreview.overLimit || 0) : 0;

  let projected = null;
  if (action === "mark-paid") {
    projected = eligibleBills.reduce((sum, b) => sum + b.balance, 0);
  } else if (action === "record-payment") {
    projected =
      Number.isFinite(numericAmount) && numericAmount > 0
        ? eligibleBills.reduce((sum, b) => sum + Math.min(numericAmount, b.balance), 0)
        : 0;
  } else if (action === "remind") {
    projected = eligibleBills.reduce((sum, b) => sum + b.balance, 0);
  } else if (action === "discount" && Number.isFinite(numericAmount)) {
    projected = eligibleBills.reduce(
      (sum, b) =>
        sum + (discountType === "percent" ? (feesOnly(b) * numericAmount) / 100 : Math.min(numericAmount, feesOnly(b))),
      0
    );
  }

  const needsAmount = action === "record-payment" || action === "discount";
  const needsReason = action === "waive" || (action === "discount" && numericAmount > 0);
  const amountInvalid =
    needsAmount &&
    (amount === "" ||
      !Number.isFinite(numericAmount) ||
      numericAmount < 0 ||
      (action === "record-payment" && numericAmount === 0) ||
      (discountType === "percent" && action === "discount" && numericAmount > 100));
  const disabled = saving || (eligible === 0 && waMessages === 0) || amountInvalid || (needsReason && !reason.trim()) || (useWhatsApp && !waPreview);

  const submit = async () => {
    setSaving(true);
    try {
      const data =
        action === "remind"
          ? await billingRequest(token, "/api/billing/reminders", {
              method: "POST",
              // With WhatsApp, every owing bill goes: the server skips those it can't email or message
              body: JSON.stringify({ schoolId, billIds: (useWhatsApp ? owingBills : eligibleBills).map((b) => b._id), message, whatsapp: useWhatsApp }),
            })
          : await billingRequest(token, "/api/billing/bills/bulk", {
              method: "POST",
              body: JSON.stringify({
                schoolId,
                action,
                billIds: bills.map((b) => b._id),
                amount: needsAmount ? numericAmount : undefined,
                discountType,
                method,
                reference,
                paidAt,
                note,
                reason,
                notifyParent,
              }),
            });
      toast.success(data.message, { duration: 6000 });
      onDone();
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSaving(false);
    }
  };

  const projectedLabel = isPayment ? "Total to record" : action === "remind" ? "Total outstanding" : "Total discount";

  return (
    <ModalFrame
      title={copy.title}
      subtitle={`${bills.length} student${bills.length === 1 ? "" : "s"} selected`}
      onClose={onClose}
      footer={
        <>
          <button className={secondaryButton} onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button className={action === "waive" ? dangerButton : primaryButton} onClick={submit} disabled={disabled}>
            {saving && <Loader className="w-4 h-4 animate-spin" />}
            {copy.confirm} ({action === "remind" && useWhatsApp ? `email ${eligible} · WhatsApp ${waMessages}` : eligible})
          </button>
        </>
      }
    >
      <p className="text-sm text-slate-600 mb-4">{copy.description}</p>

      <div className="bg-kc-sky/60 border border-kc-navy/20 rounded-lg p-3 mb-5 text-sm flex flex-wrap gap-x-6 gap-y-1">
        <span>
          Will {action === "remind" ? "email" : "update"}: <strong>{eligible}</strong> of {bills.length}
        </span>
        {projected !== null && (
          <span>
            {projectedLabel}: <strong>{formatCurrency(projected)}</strong>
          </span>
        )}
        {eligible < bills.length && (
          <span className="text-slate-500 w-full text-xs">
            {bills.length - eligible} will be skipped ({copy.skipReason}).
          </span>
        )}
      </div>

      <div className="space-y-4">
        {action === "discount" && (
          <div className="grid grid-cols-2 gap-2">
            {["fixed", "percent"].map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => setDiscountType(type)}
                className={`py-2 rounded-lg border text-sm font-semibold ${
                  discountType === type ? "border-kc-navy bg-kc-sky/60 text-kc-navy" : "border-slate-200 text-slate-600"
                }`}
              >
                {type === "fixed" ? "Fixed amount (₦)" : "Percentage (%)"}
              </button>
            ))}
          </div>
        )}

        {needsAmount && (
          <div>
            <label className={labelClass}>
              {action === "discount" ? (discountType === "percent" ? "Discount (%)" : "Discount amount (₦)") : "Amount per student (₦)"}
            </label>
            <input type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className={inputClass} autoFocus />
          </div>
        )}

        {isPayment && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>Payment method</label>
                <select value={method} onChange={(e) => setMethod(e.target.value)} className={inputClass}>
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelClass}>Payment date</label>
                <input type="date" value={paidAt} max={toInputDate(new Date())} onChange={(e) => setPaidAt(e.target.value)} className={inputClass} />
              </div>
            </div>
            <div>
              <label className={labelClass}>Reference (optional)</label>
              <input value={reference} onChange={(e) => setReference(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label className={labelClass}>Note (optional)</label>
              <input value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} placeholder="Recorded via bulk update" />
            </div>
            <label className="flex items-center gap-3 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={notifyParent}
                onChange={(e) => setNotifyParent(e.target.checked)}
                className="w-4 h-4 rounded border-slate-200"
              />
              Email a receipt to each parent/guardian
            </label>
          </>
        )}

        {action === "remind" && waPreview && !waOffForSchool && (
          <div className="rounded-lg border border-slate-200 p-3">
            <label className="flex items-start gap-3 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={useWhatsApp}
                onChange={(e) => setUseWhatsApp(e.target.checked)}
                disabled={!!waPreview.blocked}
                className="mt-0.5 w-4 h-4 rounded border-slate-200"
              />
              <span>
                <span className="inline-flex items-center gap-1.5 font-semibold text-kc-ink">
                  <MessageCircle className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                  Also send on WhatsApp
                </span>
                <span className="block text-xs text-slate-500">
                  To parents who agreed to WhatsApp alerts. The short WhatsApp message shows the balance and due date; your personal message is in the email only.
                </span>
              </span>
            </label>
            {waPreview.blocked && <p className="mt-2 text-xs text-amber-700">{waPreview.blocked}</p>}
            {useWhatsApp && !waPreview.blocked && <WhatsAppPreview preview={waPreview} />}
          </div>
        )}
        {action === "remind" && waError && <p className="text-xs text-slate-500">WhatsApp isn&rsquo;t available right now: {waError}</p>}

        {action === "remind" && (
          <div>
            <label className={labelClass}>Personal message (optional)</label>
            <textarea
              rows={4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className={inputClass}
              placeholder="e.g. Kindly complete payment before the mid-term break. Account: 0123456789 (Crown International School)."
            />
            <p className="text-xs text-slate-500 mt-1">Added to every reminder, above the balance breakdown.</p>
          </div>
        )}

        {(action === "waive" || action === "discount") && (
          <div>
            <label className={labelClass}>
              Reason {needsReason && <span className="text-red-500">*</span>}
            </label>
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className={inputClass}
              placeholder={action === "waive" ? "e.g. Full scholarship" : "e.g. Sibling discount"}
            />
          </div>
        )}
      </div>
    </ModalFrame>
  );
}
