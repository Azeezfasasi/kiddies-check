import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/app/server/db/connect";
import PayRun from "@/app/server/models/PayRun";
import PayRunItem from "@/app/server/models/PayRunItem";
import { fail, logPayroll, payrollAccess, type PayrollAccess } from "@/app/server/lib/payroll";
import { itemShape, namesOf, payableStaff, refreshRun, runShape, type ItemDoc, type RunDoc } from "@/app/server/lib/payrollRuns";
import { notifyPayslips } from "@/app/server/lib/payslips";
import { runAfterResponse } from "@/app/server/lib/push/fanout";
import { periodLabel } from "@/utils/payroll";

type Ctx = { params: Promise<{ id: string }> };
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

async function detail(run: RunDoc, schoolId: string, access: PayrollAccess, canEdit: boolean) {
  const items = await PayRunItem.find({ run: run._id }).sort({ name: 1 }).lean<ItemDoc[]>();
  const names = await namesOf([run.createdBy, run.approvedBy, ...(run.reopened || []).map((r) => r.by)]);
  // Staff who aren't in a draft, and why (approved runs are a record: nobody is added)
  let leftOut: { id: string; name: string; reason: string }[] = [];
  if (run.status === "draft") {
    const inRun = new Set(items.map((i) => String(i.user)));
    const { rows, leftOut: missing } = await payableStaff(schoolId);
    leftOut = [...missing, ...rows.filter((r) => !inRun.has(String(r.user))).map((r) => ({ id: String(r.user), name: String(r.name), reason: "Added since this payroll was started: refresh to include" }))];
  }
  return {
    success: true,
    run: runShape(run, names),
    items: items.map(itemShape),
    leftOut,
    canEdit: canEdit && run.status === "draft",
    // Approving is the school's decision: its leaders and bursars, not KiddiesCheck
    canApprove: canEdit && access.who !== "admin",
  };
}

/** GET /api/payroll/runs/:id?schoolId= */
export async function GET(req: NextRequest, ctx: Ctx) {
  try {
    const schoolId = new URL(req.url).searchParams.get("schoolId");
    const got = await loadRun(req, ctx, schoolId, "read");
    if ("response" in got) return got.response;
    const write = await payrollAccess(got.user, schoolId, "write");
    return NextResponse.json(await detail(got.run, schoolId!, got.access, write.ok));
  } catch (error) {
    console.error("[Pay run GET error]", error);
    return fail("Couldn't load the payroll", 500);
  }
}

/**
 * POST /api/payroll/runs/:id
 *   { schoolId, action: "refresh" }            draft: take pay details as they are now (one-offs stay)
 *   { schoolId, action: "approve" }            draft → approved (locked). School leaders and bursars only.
 *   { schoolId, action: "reopen", reason }     approved → draft, with a reason. School leaders and bursars only.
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
      await log("update", `Refreshed the ${label} from current pay details${r.added ? ` (${r.added} added)` : ""}${r.removed.length ? ` (removed: ${r.removed.join(", ")})` : ""}`);
      const fresh = await PayRun.findById(run._id).lean<RunDoc>();
      return NextResponse.json({ ...(await detail(fresh!, body.schoolId, access, true)), refreshed: r });
    }

    if (body.action === "approve" || body.action === "reopen") {
      if (access.who === "admin") return fail("Only the school's leaders and bursar can approve or reopen payroll", 403);
    }

    if (body.action === "approve") {
      if (run.status !== "draft") return fail("This payroll is already approved", 409);
      const items = await PayRunItem.find({ run: run._id, included: true }).select("name payslip bank.accountLast4").lean<ItemDoc[]>();
      if (!items.length) return fail("Nobody is included in this payroll");
      const negative = items.filter((i) => (i.payslip?.net ?? 0) < 0);
      if (negative.length) return fail(`Take-home pay can't be below zero: check ${negative.map((i) => i.name).join(", ")}`);
      const done = await PayRun.findOneAndUpdate({ _id: run._id, status: "draft" }, { $set: { status: "approved", approvedBy: user._id, approvedAt: new Date() } }, { new: true }).lean<RunDoc>();
      if (!done) return fail("This payroll was changed by someone else. Reload and try again.", 409);
      const noBank = items.filter((i) => !i.bank?.accountLast4).length;
      await log("approve", `Approved the ${label} (${items.length} staff)${noBank ? `; ${noBank} without a bank account` : ""}`);
      // "Your payslip is ready" for everyone paid, once the response has gone
      runAfterResponse("Push payslips", () => notifyPayslips(done));
      return NextResponse.json(await detail(done, body.schoolId, access, true));
    }

    if (body.action === "reopen") {
      if (run.status !== "approved") return fail("This payroll isn't approved", 409);
      const reason = String(body.reason ?? "").trim().slice(0, 300);
      if (reason.length < 3) return fail("Say why you're reopening it");
      const done = await PayRun.findOneAndUpdate(
        { _id: run._id, status: "approved" },
        { $set: { status: "draft", approvedBy: null, approvedAt: null }, $push: { reopened: { by: user._id, at: new Date(), reason } } },
        { new: true }
      ).lean<RunDoc>();
      if (!done) return fail("This payroll was changed by someone else. Reload and try again.", 409);
      await log("update", `Reopened the ${label}: "${reason}"`);
      return NextResponse.json(await detail(done, body.schoolId, access, true));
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
