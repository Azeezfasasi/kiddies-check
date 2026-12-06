import { type NextRequest, NextResponse } from "next/server";
import { featureGate } from "@/app/server/lib/schoolFeatures";
import mongoose from "mongoose";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/utils/db";
import { MESSAGE_ROLE_LABELS, checkAudience, resolveAudience, sendPermission, type MessageRole } from "@/app/server/lib/schoolMessaging";

// POST /api/messages/audience — how many people a message would reach, by role
export async function POST(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const body = await req.json();
    if (!mongoose.Types.ObjectId.isValid(body.schoolId)) {
      return NextResponse.json({ success: false, message: "schoolId is required" }, { status: 400 });
    }

    await connectDB();
    const permission = await sendPermission(auth.user, body.schoolId);
    if (!permission.canSend) return NextResponse.json({ success: false, message: "You can't send messages at this school" }, { status: 403 });
    const locked = await featureGate(auth.user, body.schoolId, "messages", "write");
    if (locked) return locked;

    const audience = {
      roles: Array.isArray(body.roles) ? body.roles.map(String) : [],
      classIds: Array.isArray(body.classIds) ? body.classIds.filter((id) => mongoose.Types.ObjectId.isValid(id)) : [],
    };
    const error = checkAudience(audience, permission);
    if (error) return NextResponse.json({ success: true, total: 0, byRole: [], note: error });

    const people = await resolveAudience(body.schoolId, audience, auth.user._id);
    const counts = new Map<string, number>();
    people.forEach((p) => counts.set(p.role, (counts.get(p.role) || 0) + 1));

    return NextResponse.json({
      success: true,
      total: people.length,
      withoutEmail: people.filter((p) => !p.email).length,
      byRole: [...counts.entries()].map(([role, count]) => ({ role, label: MESSAGE_ROLE_LABELS[role as MessageRole] || role, count })),
    });
  } catch (error) {
    console.error("[Message audience error]", error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}
