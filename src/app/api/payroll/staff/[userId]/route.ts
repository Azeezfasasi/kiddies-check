import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/app/server/db/connect";
import PayGrade from "@/app/server/models/PayGrade";
import StaffPay from "@/app/server/models/StaffPay";
import { staffOf } from "@/app/server/lib/staffAttendance";
import { fail, getPayrollSettings, gradesOf, logPayroll, payShape, payrollAccess, PayrollInputError, readAllowances, readAmount, readDeductions, type StaffPayDoc } from "@/app/server/lib/payroll";
import { isNuban, monthlyPayslip } from "@/utils/payroll";

type Ctx = { params: Promise<{ userId: string }> };
const text = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);

/**
 * PUT /api/payroll/staff/:userId
 * { schoolId, onPayroll, gradeId (or null), basic, allowances, deductions, annualRent, paye, pension, nhf,
 *   bank: { name, accountNumber (only when changing it), accountName, clearAccount }, pensionPin, pfa, taxId, nhfNumber, startDate, note }
 * The full account number is never sent back.
 */
export async function PUT(req: NextRequest, ctx: Ctx) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const { userId } = await ctx.params;
    const body = await req.json().catch(() => ({}));
    if (!mongoose.isValidObjectId(userId)) return fail("Staff member not found", 404);
    await connectDB();
    const access = await payrollAccess(auth.user, body.schoolId, "write");
    if (!access.ok) return fail(access.message, access.status);
    const schoolId: string = body.schoolId;

    const person = (await staffOf(schoolId)).find((s) => s.id === userId);
    let doc = await StaffPay.findOne({ school: schoolId, user: userId }).select("+bank.accountNumber");
    if (!person && !doc) return fail("That person isn't on this school's staff", 404);
    const isNew = !doc;
    if (!doc) doc = new StaffPay({ school: schoolId, user: userId });
    const changed = new Set<string>();

    if (body.gradeId !== undefined) {
      if (body.gradeId) {
        if (!mongoose.isValidObjectId(body.gradeId)) return fail("Choose a pay grade from the list");
        const grade = await PayGrade.findOne({ _id: body.gradeId, school: schoolId }).select("archived").lean<{ archived?: boolean } | null>();
        if (!grade) return fail("Choose a pay grade from the list");
        if (grade.archived && String(doc.grade) !== String(body.gradeId)) return fail("That pay grade is archived");
      }
      if (String(doc.grade ?? "") !== String(body.gradeId ?? "")) changed.add("pay grade");
      doc.set("grade", body.gradeId || null);
    }
    if (body.basic !== undefined) {
      doc.basic = readAmount(body.basic, "Basic pay");
      changed.add("pay");
    }
    if (body.allowances !== undefined) {
      doc.set("allowances", readAllowances(body.allowances));
      changed.add("pay");
    }
    if (body.deductions !== undefined) {
      doc.set("deductions", readDeductions(body.deductions));
      changed.add("deductions");
    }
    if (body.annualRent !== undefined) {
      doc.annualRent = readAmount(body.annualRent, "Yearly rent");
      changed.add("tax details");
    }
    for (const k of ["onPayroll", "paye", "pension", "nhf"] as const) {
      if (body[k] !== undefined && doc[k] !== !!body[k]) {
        doc[k] = !!body[k];
        changed.add(k === "onPayroll" ? (body[k] ? "added to payroll" : "taken off payroll") : "deductions");
      }
    }
    if (body.bank !== undefined) {
      const b = body.bank || {};
      if (b.name !== undefined) doc.set("bank.name", text(b.name, 60));
      if (b.accountName !== undefined) doc.set("bank.accountName", text(b.accountName, 100));
      if (b.clearAccount) {
        doc.set("bank.accountNumber", "");
        doc.set("bank.accountLast4", "");
      } else if (b.accountNumber) {
        const n = String(b.accountNumber).replace(/\s+/g, "");
        if (!isNuban(n)) return fail("The account number must be 10 digits");
        doc.set("bank.accountNumber", n);
        doc.set("bank.accountLast4", n.slice(-4));
      }
      changed.add("bank details");
    }
    for (const [k, max] of [["pensionPin", 30], ["pfa", 60], ["taxId", 30], ["nhfNumber", 30], ["note", 300]] as const) {
      if (body[k] !== undefined) {
        doc.set(k, text(body[k], max));
        changed.add(k === "note" ? "note" : "tax and pension IDs");
      }
    }
    if (body.startDate !== undefined) {
      const d = body.startDate ? new Date(`${body.startDate}T12:00:00Z`) : null;
      if (d && Number.isNaN(d.getTime())) return fail("Enter a valid start date");
      doc.set("startDate", d);
    }
    doc.updatedBy = auth.user._id as typeof doc.updatedBy;
    await doc.save();

    const name = person?.name || "a former staff member";
    const own = String(auth.user._id) === userId;
    await logPayroll(auth.user, schoolId, {
      action: isNew ? "create" : "update",
      entityType: "staff-pay",
      entityId: userId,
      entityName: name,
      description: `${isNew ? "Set up" : "Updated"} pay details for ${own ? `${name} (their own)` : name}${changed.size ? `: ${[...changed].join(", ")}` : ""}`,
    });

    const [settings, grades] = await Promise.all([getPayrollSettings(schoolId), gradesOf(schoolId)]);
    const pay = payShape(doc.toObject() as StaffPayDoc);
    const payslip = monthlyPayslip({ ...pay, grade: grades.find((g) => g.id === pay.gradeId) || null }, settings);
    return NextResponse.json({ success: true, pay, payslip });
  } catch (error) {
    if (error instanceof PayrollInputError) return fail(error.message);
    console.error("[Staff pay save error]", error);
    return fail("Couldn't save the pay details", 500);
  }
}
