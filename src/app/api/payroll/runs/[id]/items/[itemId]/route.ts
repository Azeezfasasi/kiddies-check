import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/app/server/db/connect";
import PayRun from "@/app/server/models/PayRun";
import PayRunItem from "@/app/server/models/PayRunItem";
import { fail, logPayroll, payrollAccess, PayrollInputError } from "@/app/server/lib/payroll";
import { itemShape, payslipFor, readItemChanges, recomputeTotals, type ItemDoc, type RunDoc } from "@/app/server/lib/payrollRuns";
import { readLoanChanges } from "@/app/server/lib/payrollLoans";
import { periodLabel } from "@/utils/payroll";

type Ctx = { params: Promise<{ id: string; itemId: string }> };

/**
 * PUT /api/payroll/runs/:id/items/:itemId
 * { schoolId, included, bonuses: [{ name, amount }], oneOffDeductions: [{ name, amount }], unpaidDays, loans: [{ loan, amount }], note }
 * Draft payrolls only.
 */
export async function PUT(req: NextRequest, ctx: Ctx) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const { id, itemId } = await ctx.params;
    const body = await req.json().catch(() => ({}));
    if (!mongoose.isValidObjectId(id) || !mongoose.isValidObjectId(itemId)) return fail("Not found", 404);
    await connectDB();
    const access = await payrollAccess(auth.user, body.schoolId, "write");
    if (!access.ok) return fail(access.message, access.status);
    const run = await PayRun.findOne({ _id: id, school: body.schoolId }).lean<RunDoc>();
    if (!run) return fail("Payroll not found", 404);
    if (run.status !== "draft") return fail("This payroll is approved. Reopen it first to make changes.", 409);
    const item = await PayRunItem.findOne({ _id: itemId, run: id }).lean<ItemDoc>();
    if (!item) return fail("That person isn't in this payroll", 404);

    const { set, changed } = readItemChanges(body, run.workingDays);
    if (body.loans !== undefined && (item.loans || []).length) {
      set.loans = await readLoanChanges(item as ItemDoc & { user: unknown }, body.loans, run._id);
      changed.push("loan repayment");
    }
    const next = { ...item, ...set } as ItemDoc;
    const payslip = payslipFor(next, run);
    const updated = await PayRunItem.findOneAndUpdate({ _id: itemId, run: id }, { $set: { ...set, payslip, updatedBy: auth.user._id } }, { new: true }).lean<ItemDoc>();
    // If the run was approved meanwhile, undo: an approved run never changes
    if (!(await PayRun.exists({ _id: id, status: "draft" }))) {
      const { _id, ...before } = item as ItemDoc & Record<string, unknown>;
      void _id;
      await PayRunItem.updateOne({ _id: itemId }, { $set: before });
      return fail("This payroll was approved meanwhile. Reopen it first to make changes.", 409);
    }
    // Whoever changes a line helps prepare the payroll (used by "someone else must approve")
    await PayRun.updateOne({ _id: id, status: "draft" }, { $addToSet: { preparedBy: auth.user._id } });
    const totals = await recomputeTotals(id);
    await logPayroll(auth.user, body.schoolId, {
      action: "update",
      entityType: "pay-run",
      entityId: id,
      entityName: `${periodLabel(run.period)} payroll`,
      description: `Changed ${item.name || "a staff member"} in the ${periodLabel(run.period)} payroll${changed.length ? `: ${changed.join(", ")}` : ""}`,
    });
    return NextResponse.json({ success: true, item: itemShape(updated!), totals });
  } catch (error) {
    if (error instanceof PayrollInputError) return fail(error.message);
    console.error("[Pay run item error]", error);
    return fail("Couldn't save the change", 500);
  }
}
