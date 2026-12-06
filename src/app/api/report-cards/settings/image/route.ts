import { withAudit } from "@/app/server/lib/audit";
import { featureGateFor } from "@/app/server/lib/schoolFeatures";
import { type NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { canAccessSchool } from "@/app/server/lib/schoolAccess";
import { connectDB } from "@/utils/db";
import { uploadToCloudinary } from "@/app/server/utils/cloudinaryService";
import { can } from "@/utils/roles";

const canManageSettings = (role: string) =>
  ["admin", "school-leader", "learning-specialist"].includes(role) || can(role, "report-cards", "edit");

const MAX_BYTES = 2 * 1024 * 1024;
const TYPES = ["image/png", "image/jpeg", "image/webp"];

// POST /api/report-cards/settings/image — multipart { schoolId, kind: "signature" | "stamp", file }
// Uploads the head teacher's signature or the school stamp for the report card sign-off.
async function postHandler(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const { user } = auth;

    if (!canManageSettings(user.role)) {
      return NextResponse.json({ success: false, message: "Only school leaders can change the report card sign-off" }, { status: 403 });
    }

    const form = await req.formData();
    const schoolId = String(form.get("schoolId") || "");
    const kind = form.get("kind") === "stamp" ? "stamp" : "signature";
    const file = form.get("file");

    if (!schoolId || !(file instanceof File)) {
      return NextResponse.json({ success: false, message: "schoolId and an image are required" }, { status: 400 });
    }
    if (!TYPES.includes(file.type)) {
      return NextResponse.json({ success: false, message: "Use a PNG, JPG or WebP image" }, { status: 400 });
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ success: false, message: "The image is too large. Keep it under 2 MB." }, { status: 400 });
    }

    await connectDB();
    if (!(await canAccessSchool(user, schoolId))) {
      return NextResponse.json({ success: false, message: "You can only change settings for your own school" }, { status: 403 });
    }
    const locked = await featureGateFor(req, user, schoolId, "report-cards");
    if (locked) return locked;

    const buffer = Buffer.from(await file.arrayBuffer());
    const result = await uploadToCloudinary(buffer, `kiddiescheck/report-card-signoff/${schoolId}/${kind}`);
    return NextResponse.json({ success: true, url: result.url }, { status: 201 });
  } catch (error) {
    console.error("[Report card sign-off image error]", error);
    return NextResponse.json({ success: false, message: "Couldn't upload the image. Please try again." }, { status: 500 });
  }
}

export const POST = withAudit(postHandler);
