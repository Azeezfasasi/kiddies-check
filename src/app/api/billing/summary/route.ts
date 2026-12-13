import { type NextRequest } from "next/server";
import mongoose from "mongoose";
import StudentBill from "@/app/server/models/StudentBill";
import "@/app/server/models/Student";
import "@/app/server/models/Class";
import { authorizeSchool, jsonError } from "@/app/server/lib/billing";

const TERM_LABEL: Record<string, string> = { first: "First Term", second: "Second Term", third: "Third Term" };

/**
 * GET /api/billing/summary?schoolId=
 * The bursar's dashboard: the latest term with bills (collected, outstanding, collection
 * rate, bills by status), recent payments and the largest balances. Same access as billing.
 */
export async function GET(request: NextRequest) {
  try {
    const schoolId = request.nextUrl.searchParams.get("schoolId");
    const auth = await authorizeSchool(request, schoolId);
    if (auth.error) return jsonError(auth.error, auth.status);
    const school = new mongoose.Types.ObjectId(schoolId!);

    const latest = await StudentBill.aggregate<{ _id: { session: string; term: string } }>([
      { $match: { school } },
      { $group: { _id: { session: "$academicSession", term: "$term" }, newest: { $max: "$createdAt" } } },
      { $sort: { "_id.session": -1, newest: -1 } },
      { $limit: 1 },
    ]);
    if (!latest.length) return Response.json({ success: true, term: null });
    const { session, term } = latest[0]._id;

    const bills = await StudentBill.find({ school, academicSession: session, term })
      .select("student class netAmount amountPaid balance status payments")
      .populate("student", "firstName lastName")
      .populate("class", "name section")
      .lean<
        {
          _id: unknown;
          student?: { firstName?: string; lastName?: string } | null;
          class?: { name?: string; section?: string } | null;
          netAmount: number;
          amountPaid: number;
          balance: number;
          status: string;
          payments?: { amount: number; method: string; receiptNo: string; paidAt: Date; voided?: boolean }[];
        }[]
      >();

    const live = bills.filter((b) => b.status !== "waived" && b.status !== "carried-forward");
    const billed = live.reduce((n, b) => n + (b.netAmount || 0), 0);
    const collected = bills.reduce((n, b) => n + (b.amountPaid || 0), 0);
    const owing = live.filter((b) => (b.balance || 0) > 0);
    const outstanding = owing.reduce((n, b) => n + b.balance, 0);
    const counts: Record<string, number> = {};
    bills.forEach((b) => (counts[b.status] = (counts[b.status] ?? 0) + 1));
    const name = (b: (typeof bills)[number]) => `${b.student?.firstName ?? ""} ${b.student?.lastName ?? ""}`.trim() || "Student";
    const cls = (b: (typeof bills)[number]) => (b.class ? [b.class.name, b.class.section].filter(Boolean).join(" ") : "");

    const recentPayments = bills
      .flatMap((b) => (b.payments ?? []).filter((p) => !p.voided).map((p) => ({ billId: String(b._id), student: name(b), className: cls(b), amount: p.amount, method: p.method, receiptNo: p.receiptNo, paidAt: p.paidAt })))
      .sort((a, b) => +new Date(b.paidAt) - +new Date(a.paidAt))
      .slice(0, 8);
    const largestBalances = owing
      .sort((a, b) => b.balance - a.balance)
      .slice(0, 6)
      .map((b) => ({ billId: String(b._id), student: name(b), className: cls(b), balance: b.balance, status: b.status }));

    return Response.json({
      success: true,
      term: { session, term, label: `${TERM_LABEL[term] ?? term} ${session}` },
      billed,
      collected,
      outstanding,
      collectionRate: billed > 0 ? Math.round((collected / billed) * 1000) / 10 : null,
      bills: bills.length,
      counts: { paid: (counts.paid ?? 0) + (counts.overpaid ?? 0), partial: counts.partial ?? 0, unpaid: counts.unpaid ?? 0, waived: counts.waived ?? 0 },
      recentPayments,
      largestBalances,
    });
  } catch (error) {
    console.error("[Billing summary error]", error);
    return jsonError("Couldn't load the billing summary", 500);
  }
}
