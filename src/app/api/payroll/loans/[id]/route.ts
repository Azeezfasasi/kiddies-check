import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/app/server/db/connect";
import StaffLoan from "@/app/server/models/StaffLoan";
import { fail, logPayroll, payrollAccess, PayrollInputError, readAmount } from "@/app/server/lib/payroll";
import { loanBalance, loanShape, type LoanDoc } from "@/app/server/lib/payrollLoans";
import { money } from "@/utils/payroll";

type Ctx = { params: Promise<{ id: string }> };

async function load(req: NextRequest, ctx: Ctx, schoolId: unknown) {
  const auth = await authenticateRequest(req);
  if ("response" in auth) return { response: auth.response };
  const { id } = await ctx.params;
  if (!mongoose.isValidObjectId(id)) return { response: fail("Loan not found", 404) };
  await connectDB();
  const access = await payrollAccess(auth.user, schoolId, "write");
  if (!access.ok) return { response: fail(access.message, access.status) };
  const loan = await StaffLoan.findOne({ _id: id, school: schoolId }).lean<LoanDoc>();
  if (!loan) return { response: fail("Loan not found", 404) };
  return { user: auth.user, loan };
}

const label = (l: LoanDoc) => `${l.kind === "advance" ? "advance" : "loan"} "${l.name}"`;

/**
 * PUT /api/payroll/loans/:id
 * { schoolId, name, amount, monthly, note, status: "active"|"stopped" }
 * The amount can't go below what's been repaid. Draft payrolls pick changes up when refreshed.
 */
export async function PUT(req: NextRequest, ctx: Ctx) {
  try {
    const body = await req.json().catch(() => ({}));
    const got = await load(req, ctx, body.schoolId);
    if ("response" in got) return got.response;
    const { user, loan } = got;
    const set: Record<string, unknown> = { updatedBy: user._id };
    const changed: string[] = [];
    const repaid = money(loan.amount - loanBalance(loan));
    if (body.name !== undefined) {
      const name = String(body.name ?? "").trim().slice(0, 40);
      if (name.length < 2) return fail("Give it a name");
      set.name = name;
      changed.push("name");
    }
    let amount = loan.amount;
    if (body.amount !== undefined) {
      amount = readAmount(body.amount, "The amount");
      if (amount <= 0) return fail("Enter the amount");
      if (amount < repaid) return fail(`The amount can't be less than what's been repaid already (₦${repaid.toLocaleString("en-NG")})`);
      set.amount = amount;
      changed.push("amount");
    }
    if (body.monthly !== undefined) {
      const monthly = readAmount(body.monthly, "The monthly repayment");
      if (monthly <= 0) return fail("Enter the monthly repayment");
      set.monthly = monthly;
      changed.push("monthly repayment");
    }
    if (money(Number(set.monthly ?? loan.monthly)) > amount) return fail("The monthly repayment can't be more than the amount");
    if (body.note !== undefined) {
      set.note = String(body.note ?? "").trim().slice(0, 300);
      changed.push("note");
    }
    // Status follows the balance, unless the school stops it
    const balance = money(amount - repaid);
    let status = loan.status;
    if (body.status === "stopped") status = "stopped";
    else if (body.status === "active" || loan.status !== "stopped") status = balance > 0 ? "active" : "done";
    if (status !== loan.status) {
      set.status = status;
      changed.push(status === "stopped" ? "stopped" : status === "active" ? "restarted" : "repaid");
    }
    const updated = await StaffLoan.findOneAndUpdate({ _id: loan._id }, { $set: set }, { new: true }).lean<LoanDoc>();
    await logPayroll(user, body.schoolId, {
      action: "update",
      entityType: "staff-loan",
      entityId: String(loan._id),
      entityName: label(loan),
      description: `Changed the ${label(loan)}${changed.length ? `: ${changed.join(", ")}` : ""}`,
    });
    return NextResponse.json({ success: true, loan: loanShape(updated!) });
  } catch (error) {
    if (error instanceof PayrollInputError) return fail(error.message);
    console.error("[Loan update error]", error);
    return fail("Couldn't save the loan", 500);
  }
}

/** DELETE /api/payroll/loans/:id?schoolId=  Only before anything has been repaid. */
export async function DELETE(req: NextRequest, ctx: Ctx) {
  try {
    const schoolId = new URL(req.url).searchParams.get("schoolId");
    const got = await load(req, ctx, schoolId);
    if ("response" in got) return got.response;
    const { user, loan } = got;
    const gone = await StaffLoan.findOneAndDelete({ _id: loan._id, "repayments.0": { $exists: false } });
    if (!gone) return fail("Repayments have been taken, so this can't be deleted. Stop it instead.", 409);
    await logPayroll(user, schoolId!, { action: "delete", entityType: "staff-loan", entityId: String(loan._id), entityName: label(loan), description: `Deleted the ${label(loan)}` });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[Loan delete error]", error);
    return fail("Couldn't delete the loan", 500);
  }
}
