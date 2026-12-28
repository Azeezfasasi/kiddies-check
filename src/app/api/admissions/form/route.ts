import crypto from "crypto";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/app/server/db/connect";
import { withAudit } from "@/app/server/lib/audit";
import AdmissionForm from "@/app/server/models/AdmissionForm";
import { fail } from "@/app/server/lib/payroll";
import { admissionsAccess, allClasses, ensureForm, formOf, slugTaken } from "@/app/server/lib/admissions";
import { AdmissionInputError, isSlug, LIMITS, readQuestions } from "@/utils/admissions";

/** GET /api/admissions/form?schoolId=: the school's application form, for setting it up. */
export async function GET(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const schoolId = req.nextUrl.searchParams.get("schoolId");
    await connectDB();
    const access = await admissionsAccess(auth.user, schoolId, "read");
    if (!access.ok) return fail(access.message, access.status);
    const form = formOf(await ensureForm(schoolId as string));
    return NextResponse.json({
      form: {
        slug: form.slug,
        isOpen: form.isOpen,
        intro: form.intro || "",
        closedMessage: form.closedMessage || "",
        classIds: (form.classIds || []).map(String),
        questions: form.questions,
        updatedAt: form.updatedAt || null,
      },
      classes: await allClasses(schoolId as string),
      canEdit: access.canEdit,
    });
  } catch (error) {
    console.error("[Admissions form GET]", error);
    return fail("Couldn't load the application form", 500);
  }
}

const text = (v: unknown, max: number) =>
  typeof v === "string"
    ? v
        .replace(/\r\n?/g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim()
        .slice(0, max)
    : "";

/**
 * PUT /api/admissions/form?schoolId= { slug?, isOpen?, intro?, closedMessage?, classIds?, questions? }
 * Only the parts sent are changed. Applications already sent keep the questions they answered.
 */
async function putHandler(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const schoolId = req.nextUrl.searchParams.get("schoolId");
    const body = await req.json().catch(() => ({}));
    await connectDB();
    const access = await admissionsAccess(auth.user, schoolId, "write");
    if (!access.ok) return fail(access.message, access.status);
    const school = schoolId as string;
    await ensureForm(school);

    const set: Record<string, unknown> = { updatedBy: auth.user._id };
    if (body.slug !== undefined) {
      const slug = String(body.slug || "").trim().toLowerCase();
      if (!isSlug(slug)) return fail("The web address can use small letters, numbers and dashes (for example holy-kids-school)", 400);
      if (await slugTaken(slug, school)) return fail("That web address is already used. Try another.", 409);
      set.slug = slug;
    }
    if (body.isOpen !== undefined) set.isOpen = body.isOpen === true;
    if (body.intro !== undefined) set.intro = text(body.intro, LIMITS.intro);
    if (body.closedMessage !== undefined) set.closedMessage = text(body.closedMessage, LIMITS.closedMessage);
    if (body.classIds !== undefined) {
      if (!Array.isArray(body.classIds)) return fail("Send the list of classes", 400);
      const valid = new Set((await allClasses(school)).map((c) => c.id));
      const ids = [...new Set<string>(body.classIds.map(String))].filter((id) => mongoose.isValidObjectId(id) && valid.has(id));
      set.classIds = ids;
    }
    if (body.questions !== undefined) set.questions = readQuestions(body.questions, () => `q${crypto.randomBytes(4).toString("hex")}`);

    try {
      await AdmissionForm.updateOne({ school }, { $set: set });
    } catch (error) {
      if ((error as { code?: number })?.code === 11000) return fail("That web address is already used. Try another.", 409);
      throw error;
    }
    const form = formOf(await ensureForm(school));
    return NextResponse.json({
      ok: true,
      form: { slug: form.slug, isOpen: form.isOpen, intro: form.intro || "", closedMessage: form.closedMessage || "", classIds: (form.classIds || []).map(String), questions: form.questions, updatedAt: form.updatedAt || null },
    });
  } catch (error) {
    if (error instanceof AdmissionInputError) return fail(error.message, 400);
    console.error("[Admissions form PUT]", error);
    return fail("Couldn't save the application form", 500);
  }
}

export const PUT = withAudit(putHandler);
