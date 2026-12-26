import mongoose from "mongoose";
import type { NextRequest } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import PushMessage from "@/app/server/models/PushMessage";
import PushSubscription from "@/app/server/models/PushSubscription";

/** DELETE /api/push/devices/:id: removes one of the signed-in person's own devices. */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authenticateRequest(req);
  if ("response" in auth) return auth.response;
  const { id } = await params;
  if (!mongoose.isValidObjectId(id)) return Response.json({ success: false, message: "Device not found" }, { status: 404 });
  const sub = await PushSubscription.findOne({ _id: id, user: auth.user._id }).select("_id").lean<{ _id: unknown } | null>();
  if (!sub) return Response.json({ success: false, message: "Device not found" }, { status: 404 });
  await PushMessage.updateMany({ subscription: sub._id, status: "queued" }, { $set: { status: "cancelled", skipReason: "The device was removed" } });
  await PushSubscription.deleteOne({ _id: sub._id });
  return Response.json({ success: true });
}
