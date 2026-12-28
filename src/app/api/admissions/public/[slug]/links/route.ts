import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { connectDB } from "@/app/server/db/connect";
import AdmissionForm from "@/app/server/models/AdmissionForm";
import { fail } from "@/app/server/lib/payroll";
import { resendLinks } from "@/app/server/lib/admissions";
import { EMAIL_RE, isSlug } from "@/utils/admissions";

type Ctx = { params: Promise<{ slug: string }> };

/**
 * POST /api/admissions/public/:slug/links { email }
 * A family lost their email: new private links to their applications are emailed to the address
 * they applied with. The answer is the same whether or not that address applied, so nobody can
 * use this to find out who applied. At most one email per application every 10 minutes.
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    const { slug } = await params;
    const body = await req.json().catch(() => ({}));
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase().slice(0, 200) : "";
    if (!EMAIL_RE.test(email)) return fail("Enter the email address you applied with", 400);
    if (!isSlug(slug)) return fail("We couldn't find this application form", 404);
    await connectDB();
    const form = await AdmissionForm.findOne({ slug }).select("school").lean<{ school: unknown }>();
    if (!form) return fail("We couldn't find this application form", 404);
    await resendLinks(String(form.school), email);
    return NextResponse.json({ ok: true, message: "If that email applied to this school, we've sent it a link to each application. Check your inbox and spam folder." });
  } catch (error) {
    console.error("[Admissions links POST]", error);
    return fail("Something went wrong. Please try again.", 500);
  }
}
