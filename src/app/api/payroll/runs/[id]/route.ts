import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/app/server/db/connect";
import PayRun from "@/app/server/models/PayRun";
import PayRunItem from "@/app/server/models/PayRunItem";
import School from "@/app/server/models/School";
import { approvalRule, fail, logPayroll, payrollAccess, PayrollInputError, preparersOf, type PayrollAccess } from "@/app/server/lib/payroll";
import { itemShape, namesOf, payableStaff, paymentSummary, refreshRun, runShape, setPayments, type ItemDoc, type RunDoc } from "@/app/server/lib/payrollRuns";
import { notifyPayslips } from "@/app/server/lib/payslips";
import { recordRemittance, type RemitRunDoc } from "@/app/server/lib/payrollRemit";
import { recordRepayments, reverseRepayments, staleLoanLines } from "@/app/server/lib/payrollLoans";
import { applySuggestions, attendanceSuggestions, setThirteenth } from "@/app/server/lib/payrollExtras";
import { REMIT_KINDS, REMIT_LABEL, type RemitKind } from "@/utils/payroll";
import { runAfterResponse } from "@/app/server/lib/push/fanout";
import { periodLabel } from "@/utils/payroll";

type Ctx = { params: Promise<{ id: string }> };

/** Adds someone to the people who prepared a draft payroll. */
const markPrepared = (runId: unknown, userId: unknown) => PayRun.updateOne({ _id: runId, status: "draft" }, { $addToSet: { preparedBy: userId } });
type AuthedUser = Parameters<typeof logPayroll>[0];

async function loadRun(req: NextRequest, ctx: Ctx, schoolId: unknown, mode: "read" | "write") {
  const auth = await authenticateRequest(req);
  if ("response" in auth) return { response: auth.response };
  const { id } = await ctx.params;
  if (!mongoose.isValidObjectId(id)) return { response: fail("Payroll not found", 404) };
  await connectDB();
  const access = await payrollAccess(auth.user, schoolId, mode);
  if (!access.ok) return { response: fail(access.message, access.status) };
  const run = await PayRun.findOne({ _id: id, school: schoolId }).lean<RunDoc>();
  if (!run) return { response: fail("Payroll not found", 404) };
  return { user: auth.user as AuthedUser & { _id: unknown }, access, run };
}

async function detail(run: RunDoc, schoolId: string, access: PayrollAccess, canEdit: boolean, viewer: { _id?: unknown; firstName?: string; lastName?: string }) {
  const [items, school, rule] = await Promise.all([
    PayRunItem.find({ run: run._id }).sort({ name: 1 }).lean<ItemDoc[]>(),
    School.findById(schoolId).select("name").lean<{ name?: string }>(),
    approvalRule(schoolId),
  ]);
  const names = await namesOf([run.createdBy, run.approvedBy, ...(run.reopened || []).map((r) => r.by)]);
  // Staff who aren't in a draft, and why (approved runs are a record: nobody is added)
  let leftOut: { id: string; name: string; reason: string }[] = [];
  if (run.status === "draft") {
    const inRun = new Set(items.map((i) => String(i.user)));
    const { rows, leftOut: missing } = await payableStaff(schoolId);
    leftOut = [...missing, ...rows.filter((r) => !inRun.has(String(r.user))).map((r) => ({ id: String(r.user), name: String(r.name), reason: "Added since this payroll was started: refresh to include" }))];
  }
  // Drafts: unpaid days suggested from staff sign-in
  const attendance = run.status === "draft" ? await attendanceSuggestions(run) : null;
  let payments = null;
  if (run.status === "approved") {
    payments = await paymentSummary(run._id);
    // paymentSummary may have just set or cleared paidAt
    run = (await PayRun.findById(run._id).lean<RunDoc>()) || run;
  }
  return {
    success: true,
    run: runShape(run, names),
    items: items.map(itemShape),
    leftOut,
    payments,
    attendance,
    // For the "About this file" tab of downloads
    files: { schoolName: school?.name || "", you: `${viewer.firstName || ""} ${viewer.lastName || ""}`.trim() },
    canEdit: canEdit && run.status === "draft",
    // Approving and paying are the school's decisions: its leaders and bursars, not KiddiesCheck
    canApprove: canEdit && access.who !== "admin",
    // "Someone else must approve": whether it's in force at this school, and whether the viewer prepared this payroll
    approval: { separate: rule.applies, youPrepared: preparersOf(run as RunDoc & { preparedBy?: unknown[] }).includes(String(viewer._id)) },
  };
}

/** GET /api/payroll/runs/:id?schoolId= */
export async function GET(req: NextRequest, ctx: Ctx) {
  try {
    const schoolId = new URL(req.url).searchParams.get("schoolId");
    const got = await loadRun(req, ctx, schoolId, "read");
    if ("response" in got) return got.response;
    const write = await payrollAccess(got.user, schoolId, "write");
    return NextResponse.json(await detail(got.run, schoolId!, got.access, write.ok, got.user));
  } catch (error) {
    console.error("[Pay run GET error]", error);
    return fail("Couldn't load the payroll", 500);
  }
}

/**
 * POST /api/payroll/runs/:id
 *   { schoolId, action: "refresh" }            draft: take pay details as they are now (one-offs stay)
 *   { schoolId, action: "approve" }            draft → approved (locked). School leaders and bursars only.
 *   { schoolId, action: "reopen", reason }     approved → draft, with a reason, until anyone is paid. School leaders and bursars only.
 *   { schoolId, action: "payment", ids: [itemId…] | "unpaid", status: "paid"|"failed"|"pending", reason? }
 *                                              approved: record who was paid. School leaders and bursars only.
 *   { schoolId, action: "apply-attendance", ids? }   draft: unpaid days from staff sign-in (everyone with a suggestion, or ids)
 *   { schoolId, action: "thirteenth", basis: "basic"|"regular", prorate }   draft: add a 13th month bonus ("thirteenth-remove" takes it off)
 *   { schoolId, action: "remit", kind: "paye"|"pension"|"nhf", date, reference } or { …, undo: true }
 *                                              approved: record paying PAYE, pension or NHF over. School leaders and bursars only.
 */
export async function POST(req: NextRequest, ctx: Ctx) {
  try {
    const body = await req.json().catch(() => ({}));
    const got = await loadRun(req, ctx, body.schoolId, "write");
    if ("response" in got) return got.response;
    const { user, access, run } = got;
    const label = `${periodLabel(run.period)} payroll`;
    const log = (action: string, description: string) => logPayroll(user, body.schoolId, { action, entityType: "pay-run", entityId: String(run._id), entityName: label, description });

    if (body.action === "refresh") {
      if (run.status !== "draft") return fail("This payroll is approved. Reopen it first to make changes.", 409);
      const r = await refreshRun(run, body.schoolId, user._id);
      await markPrepared(run._id, user._id);
      await log("update", `Refreshed the ${label} from current pay details${r.added ? ` (${r.added} added)` : ""}${r.removed.length ? ` (removed: ${r.removed.join(", ")})` : ""}`);
      const fresh = await PayRun.findById(run._id).lean<RunDoc>();
      return NextResponse.json({ ...(await detail(fresh!, body.schoolId, access, true, user)), refreshed: r });
    }

    if (body.action === "approve" || body.action === "reopen" || body.action === "payment" || body.action === "remit") {
      if (access.who === "admin") return fail("Only the school's leaders and bursar can approve, reopen or record payments", 403);
    }

    if (body.action === "apply-attendance" || body.action === "thirteenth" || body.action === "thirteenth-remove") {
      try {
        if (run.status === "draft") await markPrepared(run._id, user._id);
        if (body.action === "apply-attendance") {
          const names = await applySuggestions(run, body.ids);
          if (names.length) await log("update", `Set unpaid days from staff sign-in for ${names.length <= 5 ? names.join(", ") : `${names.length} staff`} in the ${label}`);
          const fresh = await PayRun.findById(run._id).lean<RunDoc>();
          return NextResponse.json({ ...(await detail(fresh!, body.schoolId, access, true, user)), applied: names.length });
        }
        const r = await setThirteenth(run, { basis: body.basis, prorate: !!body.prorate, remove: body.action === "thirteenth-remove" });
        await log(
          "update",
          body.action === "thirteenth-remove"
            ? `Removed the 13th month from the ${label}`
            : `Added a 13th month (${r.basis === "basic" ? "basic pay" : "regular pay"}${body.prorate ? ", pro-rated for new staff" : ""}) for ${r.people} staff in the ${label}`
        );
        const fresh = await PayRun.findById(run._id).lean<RunDoc>();
        return NextResponse.json({ ...(await detail(fresh!, body.schoolId, access, true, user)), thirteenth: r });
      } catch (e) {
        if (e instanceof PayrollInputError) return fail(e.message);
        throw e;
      }
    }

    if (body.action === "remit") {
      try {
        const r = await recordRemittance(run as RemitRunDoc, body, user._id);
        const what = REMIT_LABEL[r.kind];
        await log("update", r.undone ? `Cleared the ${what} payment record for the ${label}` : `Recorded paying ${what} for the ${label} on ${body.date} (ref. ${String(body.reference).trim().slice(0, 80)})`);
        const fresh = await PayRun.findById(run._id).lean<RunDoc>();
        return NextResponse.json(await detail(fresh!, body.schoolId, access, true, user));
      } catch (e) {
        if (e instanceof PayrollInputError) return fail(e.message);
        throw e;
      }
    }

    if (body.action === "payment") {
      try {
        const r = await setPayments(run, body.ids, body.status, body.reason, user._id);
        const who = r.names.length <= 5 ? r.names.join(", ") : `${r.names.length} staff`;
        const what = body.status === "paid" ? "paid" : body.status === "failed" ? "failed" : "not yet paid";
        await log("update", `Marked ${who} as ${what} in the ${label}${body.status === "failed" ? `: "${String(body.reason).trim().slice(0, 200)}"` : ""}`);
        const fresh = await PayRun.findById(run._id).lean<RunDoc>();
        return NextResponse.json(await detail(fresh!, body.schoolId, access, true, user));
      } catch (e) {
        if (e instanceof PayrollInputError) return fail(e.message);
        throw e;
      }
    }

    if (body.action === "approve") {
      if (run.status !== "draft") return fail("This payroll is already approved", 409);
      const rule = await approvalRule(body.schoolId);
      if (rule.applies && preparersOf(run as RunDoc & { preparedBy?: unknown[] }).includes(String(user._id))) {
        return fail("Your school needs a different person to approve this payroll, because you prepared it. Ask your school's other leader or bursar to approve it.", 403);
      }
      const items = await PayRunItem.find({ run: run._id, included: true }).select("name payslip bank.accountLast4").lean<ItemDoc[]>();
      if (!items.length) return fail("Nobody is included in this payroll");
      const negative = items.filter((i) => (i.payslip?.net ?? 0) < 0);
      if (negative.length) return fail(`Take-home pay can't be below zero: check ${negative.map((i) => i.name).join(", ")}`);
      const stale = await staleLoanLines(run._id);
      if (stale.length) return fail(`A loan changed since this payroll was prepared (${[...new Set(stale)].join(", ")}). Refresh pay details, then approve.`, 409);
      const done = await PayRun.findOneAndUpdate({ _id: run._id, status: "draft" }, { $set: { status: "approved", approvedBy: user._id, approvedAt: new Date() } }, { new: true }).lean<RunDoc>();
      if (!done) return fail("This payroll was changed by someone else. Reload and try again.", 409);
      // Loan and advance repayments this month go onto the loans
      await recordRepayments(done._id, done.period);
      const noBank = items.filter((i) => !i.bank?.accountLast4).length;
      await log("approve", `Approved the ${label} (${items.length} staff)${noBank ? `; ${noBank} without a bank account` : ""}`);
      // "Your payslip is ready" for everyone paid, once the response has gone
      runAfterResponse("Push payslips", () => notifyPayslips(done));
      return NextResponse.json(await detail(done, body.schoolId, access, true, user));
    }

    if (body.action === "reopen") {
      if (run.status !== "approved") return fail("This payroll isn't approved", 409);
      const reason = String(body.reason ?? "").trim().slice(0, 300);
      if (reason.length < 3) return fail("Say why you're reopening it");
      // Paid over to the government or a PFA: the record stays as it is
      const remitted = REMIT_KINDS.filter((k: RemitKind) => (run as RemitRunDoc).remittances?.[k]?.at);
      if (remitted.length)
        return fail(`${remitted.map((k) => REMIT_LABEL[k]).join(", ")} for this month is recorded as paid over, so this payroll can't be reopened. Clear that record under Remittances first if it was a mistake.`, 409);
      // Money has gone out: the record stays as it is
      if (await PayRunItem.exists({ run: run._id, "payment.status": "paid" }))
        return fail("Some staff are already marked as paid, so this payroll can't be reopened. If that was a mistake, mark them as not yet paid first.", 409);
      const done = await PayRun.findOneAndUpdate(
        { _id: run._id, status: "approved", paidAt: null },
        // Whoever reopens it becomes its preparer from here on (for "someone else must approve")
        { $set: { status: "draft", approvedBy: null, approvedAt: null, preparedBy: [user._id] }, $push: { reopened: { by: user._id, at: new Date(), reason } } },
        { new: true }
      ).lean<RunDoc>();
      if (!done) return fail("This payroll was changed by someone else. Reload and try again.", 409);
      // Its loan repayments come back off until it's approved again
      await reverseRepayments(run._id);
      // Failed marks belong to the approved version; the next approval starts afresh
      await PayRunItem.updateMany({ run: run._id }, { $set: { payment: { status: "pending", at: null, by: null, reason: "" } } });
      await log("update", `Reopened the ${label}: "${reason}"`);
      return NextResponse.json(await detail(done, body.schoolId, access, true, user));
    }

    return fail("Unknown action");
  } catch (error) {
    console.error("[Pay run action error]", error);
    return fail("Couldn't update the payroll", 500);
  }
}

/** DELETE /api/payroll/runs/:id?schoolId=  Drafts only. */
export async function DELETE(req: NextRequest, ctx: Ctx) {
  try {
    const schoolId = new URL(req.url).searchParams.get("schoolId");
    const got = await loadRun(req, ctx, schoolId, "write");
    if ("response" in got) return got.response;
    const { user, run } = got;
    const gone = await PayRun.findOneAndDelete({ _id: run._id, status: "draft" });
    if (!gone) return fail("Only a draft payroll can be deleted. Reopen it first.", 409);
    await PayRunItem.deleteMany({ run: run._id });
    await logPayroll(user, schoolId!, { action: "delete", entityType: "pay-run", entityId: String(run._id), entityName: `${periodLabel(run.period)} payroll`, description: `Deleted the draft ${periodLabel(run.period)} payroll` });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[Pay run delete error]", error);
    return fail("Couldn't delete the payroll", 500);
  }
}
