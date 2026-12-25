import { type NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { withAudit } from "@/app/server/lib/audit";
import { markActivityLogged } from "@/app/server/lib/auditContext";
import { featureGate } from "@/app/server/lib/schoolFeatures";
import { canRecordConsent, parentAtSchool, setConsent, whatsappView } from "@/app/server/lib/whatsappConsent";
import School from "@/app/server/models/School";
import User from "@/app/server/models/User";
import { consentWording, isStaffConsentMethod, parentOptedOut } from "@/utils/whatsapp";

const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });

async function load(req: NextRequest, schoolId: unknown, parentId: unknown, mode: "read" | "write") {
  const auth = await authenticateRequest(req);
  if ("response" in auth) return { response: auth.response };
  if (typeof schoolId !== "string" || typeof parentId !== "string" || !mongoose.isValidObjectId(schoolId) || !mongoose.isValidObjectId(parentId)) {
    return { response: fail("Choose a school and a parent", 400) };
  }
  if (!(await canRecordConsent(auth.user, schoolId))) return { response: fail("Only school leaders can record WhatsApp consent", 403) };
  const locked = await featureGate(auth.user, schoolId, "whatsapp-alerts", mode);
  if (locked) return { response: locked };
  if (!(await parentAtSchool(parentId, schoolId))) return { response: fail("This parent isn't connected to your school", 404) };
  const [parent, school] = await Promise.all([User.findById(parentId), School.findById(schoolId).select("name").lean<{ name?: string } | null>()]);
  if (!parent || parent.role !== "parent") return { response: fail("Parent not found", 404) };
  if (!parent.whatsapp?.phoneStatus) {
    parent.markModified("phone");
    await parent.save({ validateBeforeSave: false });
  }
  return { user: auth.user, parent, schoolName: school?.name || "" };
}

/** GET /api/whatsapp/consent?schoolId&parentId: a parent's WhatsApp status for staff (number masked). */
export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const r = await load(req, sp.get("schoolId"), sp.get("parentId"), "read");
    if ("response" in r) return r.response;
    return NextResponse.json({
      success: true,
      parent: { id: String(r.parent._id), name: `${r.parent.firstName || ""} ${r.parent.lastName || ""}`.trim() || r.parent.email },
      whatsapp: whatsappView(r.parent.whatsapp, { forStaff: true }),
      wording: consentWording(r.schoolName),
    });
  } catch (error) {
    console.error("[WhatsApp consent GET error]", error);
    return fail("The parent's WhatsApp details couldn't be loaded", 500);
  }
}

/**
 * POST /api/whatsapp/consent { schoolId, parentId, status: "granted" | "withdrawn", method, note? }
 * Staff record consent a parent gave them directly (or a request to stop), and how it was given.
 */
async function postHandler(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as { schoolId?: unknown; parentId?: unknown; status?: unknown; method?: unknown; note?: unknown };
    const r = await load(req, body.schoolId, body.parentId, "write");
    if ("response" in r) return r.response;
    const { parent, user, schoolName } = r;
    const note = typeof body.note === "string" ? body.note.trim() : "";

    if (body.status !== "granted" && body.status !== "withdrawn") return fail("Choose whether the parent wants WhatsApp alerts", 400);
    if (!isStaffConsentMethod(body.method)) return fail("Choose how the parent told you", 400);
    if (body.method === "other" && !note) return fail("Add a note saying how the parent told you", 400);

    if (body.status === "granted") {
      if (parentOptedOut(parent.whatsapp)) return fail("This parent turned WhatsApp alerts off themselves, so only they can turn them back on, from their profile.", 409);
      if (parent.whatsapp?.phoneStatus !== "valid") return fail(`The parent's phone number can't be used for WhatsApp${parent.whatsapp?.phoneIssue ? `: ${parent.whatsapp.phoneIssue}` : ""}. Ask them to correct it in their profile.`, 400);
    }

    await setConsent(parent, { status: body.status, source: "staff", method: body.method, note, schoolId: body.schoolId as string, wording: consentWording(schoolName) }, user);
    markActivityLogged();
    return NextResponse.json({ success: true, whatsapp: whatsappView(parent.whatsapp, { forStaff: true }) });
  } catch (error) {
    console.error("[WhatsApp consent POST error]", error);
    return fail("The consent couldn't be saved", 500);
  }
}

export const POST = withAudit(postHandler);
