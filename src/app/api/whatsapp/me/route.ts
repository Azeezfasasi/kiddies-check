import { type NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { withAudit } from "@/app/server/lib/audit";
import { markActivityLogged } from "@/app/server/lib/auditContext";
import { parentSchoolNames, setAlertChoices, setConsent, whatsappView } from "@/app/server/lib/whatsappConsent";
import { consentWording, isWhatsAppAlert, type WhatsAppAlertKey } from "@/utils/whatsapp";
import { whatsappConfig } from "@/app/server/lib/whatsapp/config";

/** The "Chat on WhatsApp" link (opens a chat with "Hi" typed), only once the parents' number is set. */
function chatInfo() {
  const cfg = whatsappConfig();
  return { freeMode: cfg.costMode === "free", chat: cfg.publicNumber ? { number: `+${cfg.publicNumber}`, link: `https://wa.me/${cfg.publicNumber}?text=Hi` } : null };
}
import type { UserDocument } from "@/app/server/models/User";

const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });

/** Accounts saved before WhatsApp existed have no international number yet: work it out now. */
async function ensurePhoneChecked(user: UserDocument) {
  if (user.whatsapp?.phoneStatus) return;
  user.markModified("phone");
  await user.save({ validateBeforeSave: false });
}

/** GET /api/whatsapp/me: the signed-in parent's WhatsApp number, consent and alert choices. */
export async function GET(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    if (auth.user.role !== "parent") return fail("WhatsApp alerts are for parents", 403);
    await ensurePhoneChecked(auth.user);
    const names = await parentSchoolNames(auth.user);
    return NextResponse.json({ success: true, whatsapp: whatsappView(auth.user.whatsapp, { forStaff: false }), wording: consentWording(names), ...chatInfo() });
  } catch (error) {
    console.error("[WhatsApp me GET error]", error);
    return fail("Your WhatsApp settings couldn't be loaded", 500);
  }
}

/**
 * PUT /api/whatsapp/me { consent?: boolean, alerts?: { absence?: boolean, ... } }
 * The parent turns WhatsApp alerts on or off, and chooses which alerts they get.
 */
async function putHandler(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const user = auth.user;
    if (user.role !== "parent") return fail("WhatsApp alerts are for parents", 403);
    const body = (await req.json().catch(() => ({}))) as { consent?: unknown; alerts?: Record<string, unknown> };
    await ensurePhoneChecked(user);

    if (typeof body.consent === "boolean") {
      if (body.consent && user.whatsapp?.phoneStatus !== "valid") {
        return fail(user.whatsapp?.phoneIssue ? `Your phone number needs fixing first: ${user.whatsapp.phoneIssue}.` : "Add a mobile number to your profile first.", 400);
      }
      const wording = consentWording(await parentSchoolNames(user));
      await setConsent(user, { status: body.consent ? "granted" : "withdrawn", source: "profile", wording }, user);
    }
    if (body.alerts && typeof body.alerts === "object") {
      const choices: Partial<Record<WhatsAppAlertKey, boolean>> = {};
      for (const [k, v] of Object.entries(body.alerts)) if (isWhatsAppAlert(k) && typeof v === "boolean") choices[k] = v;
      await setAlertChoices(user, choices, user);
    }
    markActivityLogged();
    return NextResponse.json({ success: true, whatsapp: whatsappView(user.whatsapp, { forStaff: false }), ...chatInfo() });
  } catch (error) {
    console.error("[WhatsApp me PUT error]", error);
    return fail("Your WhatsApp settings couldn't be saved", 500);
  }
}

export const PUT = withAudit(putHandler);
