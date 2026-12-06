import { type NextRequest, NextResponse } from "next/server";
import { featureGateFor } from "@/app/server/lib/schoolFeatures";
import mongoose from "mongoose";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/utils/db";
import Class from "@/app/server/models/Class";
import { MESSAGE_ROLE_LABELS, sendPermission } from "@/app/server/lib/schoolMessaging";

// GET /api/messages/options?schoolId= — what the signed-in user may send at this school
export async function GET(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const schoolId = req.nextUrl.searchParams.get("schoolId");
    if (!schoolId || !mongoose.Types.ObjectId.isValid(schoolId)) {
      return NextResponse.json({ success: false, message: "schoolId is required" }, { status: 400 });
    }

    await connectDB();
    const locked = await featureGateFor(req, auth.user, schoolId, "messages");
    if (locked) return locked;
    const permission = await sendPermission(auth.user, schoolId);
    const classes = permission.classIds.length
      ? await Class.find({ _id: { $in: permission.classIds } }).select("name section").sort({ name: 1 }).lean()
      : [];

    return NextResponse.json({
      success: true,
      canSend: permission.canSend,
      scope: permission.scope,
      roles: permission.roles.map((r) => ({ value: r, label: MESSAGE_ROLE_LABELS[r] })),
      classes: classes.map((c) => ({ _id: String(c._id), name: [c.name, c.section].filter(Boolean).join(" ") })),
    });
  } catch (error) {
    console.error("[Message options error]", error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}
