import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { connectDB } from "@/app/server/db/connect";
import AdmissionForm from "@/app/server/models/AdmissionForm";
import ProspectiveStudent from "@/app/server/models/ProspectiveStudent";
import School from "@/app/server/models/School";
import { fail } from "@/app/server/lib/payroll";
import { schoolFeatureLevels } from "@/app/server/lib/schoolFeatures";
import { afterApplication, classOptions, deviceHash, formOf, hashToken, newReference, newToken } from "@/app/server/lib/admissions";
import { AdmissionInputError, isSlug, type Question, MIN_FILL_MS, PER_DEVICE_PER_DAY, PER_EMAIL_PER_DAY, readApplication } from "@/utils/admissions";

type Ctx = { params: Promise<{ slug: string }> };

type FormRow = { _id: unknown; school: unknown; slug: string; isOpen: boolean; intro?: string; closedMessage?: string; classIds?: unknown[]; questions?: unknown[] };

/** A school with no classes set up yet can't ask which class: the family leaves it out. */
const askable = (questions: Question[], classes: unknown[]) => (classes.length ? questions : questions.map((q) => (q.type === "class" ? { ...q, enabled: false } : q)));

async function load(slug: string) {
  if (!isSlug(slug)) return null;
  const form = await AdmissionForm.findOne({ slug }).lean<FormRow>();
  if (!form) return null;
  const school = await School.findById(form.school).select("name logo email phone location website isActive approvalStatus").lean<{
    _id: unknown;
    name?: string;
    logo?: string;
    email?: string;
    phone?: string;
    location?: string;
    website?: string;
    isActive?: boolean;
    approvalStatus?: string;
  }>();
  if (!school || school.isActive === false) return null;
  const level = (await schoolFeatureLevels(String(form.school))).prospective;
  return { form, school, taking: form.isOpen && level === "on" };
}

/**
 * GET /api/admissions/public/:slug: the school's application form, for anyone (no sign-in).
 * Only what a family needs: the school's name and contact details, the questions and the classes.
 */
export async function GET(_req: NextRequest, { params }: Ctx) {
  try {
    const { slug } = await params;
    await connectDB();
    const found = await load(slug);
    if (!found) return fail("We couldn't find this application form. Check the link with the school.", 404);
    const { form, school, taking } = found;
    const classes = taking ? await classOptions(String(form.school), form) : [];
    const questions = askable(formOf(form as never).questions, classes);
    return NextResponse.json({
      school: { name: school.name || "School", logo: school.logo || "", email: school.email || "", phone: school.phone || "", location: school.location || "", website: school.website || "" },
      open: taking,
      intro: form.intro || "",
      closedMessage: taking ? "" : form.closedMessage || "",
      questions: taking ? questions.filter((q) => q.enabled) : [],
      classes,
    });
  } catch (error) {
    console.error("[Admissions public GET]", error);
    return fail("Something went wrong. Please try again.", 500);
  }
}

/**
 * POST /api/admissions/public/:slug { answers, startedAt, website }
 * A family sends the form. `website` is a field people never see (bots fill it in) and
 * `startedAt` is when the form opened (a bot sends it at once). Returns the private progress link.
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    const { slug } = await params;
    const body = await req.json().catch(() => ({}));
    await connectDB();
    const found = await load(slug);
    if (!found) return fail("We couldn't find this application form. Check the link with the school.", 404);
    const { form, taking } = found;
    if (!taking) return fail("This school isn't taking applications online at the moment.", 409);

    // Bots: answer as if it worked, and save nothing
    const startedAt = Number(body?.startedAt);
    if ((typeof body?.website === "string" && body.website.trim()) || !Number.isFinite(startedAt) || Date.now() - startedAt < MIN_FILL_MS) {
      return NextResponse.json({ ok: true, reference: "KC-RECEIVED", token: null }, { status: 201 });
    }

    const schoolId = String(form.school);
    const classes = await classOptions(schoolId, form);
    const { fields, answers } = readApplication(askable(formOf(form as never).questions, classes), body?.answers, classes);

    const device = deviceHash(req);
    const day = new Date(Date.now() - 24 * 3600 * 1000);
    const [fromDevice, fromEmail] = await Promise.all([
      ProspectiveStudent.countDocuments({ ipHash: device, createdAt: { $gte: day } }),
      ProspectiveStudent.countDocuments({ school: schoolId, parentEmail: fields.parentEmail, createdAt: { $gte: day } }),
    ]);
    if (fromDevice >= PER_DEVICE_PER_DAY || fromEmail >= PER_EMAIL_PER_DAY) {
      return fail("We've had a lot of applications from you today. Please try again tomorrow, or contact the school.", 429);
    }

    const token = newToken();
    const now = new Date();
    const app = await ProspectiveStudent.create({
      firstName: fields.firstName,
      lastName: fields.lastName,
      dateOfBirth: fields.dateOfBirth,
      gender: fields.gender,
      classId: fields.classId,
      className: fields.className,
      currentSchool: fields.currentSchool,
      school: schoolId,
      source: "online",
      reference: await newReference(),
      trackTokenHash: hashToken(token),
      linkSentAt: now,
      parentName: fields.parentName,
      parentEmail: fields.parentEmail,
      parentPhone: fields.parentPhone,
      relationship: fields.relationship,
      homeAddress: fields.homeAddress,
      email: fields.parentEmail,
      answers,
      status: "applied",
      statusAt: now,
      history: [{ status: "applied", at: now }],
      ipHash: device,
    });

    afterApplication({ appId: String(app._id), schoolId, token });
    return NextResponse.json({ ok: true, reference: app.reference, token }, { status: 201 });
  } catch (error) {
    if (error instanceof AdmissionInputError) return fail(error.message, 400);
    console.error("[Admissions public POST]", error);
    return fail("Something went wrong. Please try again.", 500);
  }
}
