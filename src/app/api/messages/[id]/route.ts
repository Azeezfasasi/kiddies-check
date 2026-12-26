import { withAudit } from "@/app/server/lib/audit";
import { featureGateFor } from "@/app/server/lib/schoolFeatures";
import { type NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/utils/db";
import SchoolMessage from "@/app/server/models/SchoolMessage";
import SchoolMessageRecipient from "@/app/server/models/SchoolMessageRecipient";
import "@/app/server/models/School";
import "@/app/server/models/User";
import "@/app/server/models/Class";
import { markReadByKey } from "@/app/server/lib/notifications/notify";
import { MESSAGE_ROLE_LABELS, sendPermission, type MessageRole } from "@/app/server/lib/schoolMessaging";

const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });

/** The sender, or anyone who can send at the school with school-wide scope (leaders). */
async function canManage(user, message) {
  if (String(message.sender?._id || message.sender) === String(user._id)) return true;
  if (user.role === "bursar") return false; // bursars manage only their own messages
  const permission = await sendPermission(user, String(message.school?._id || message.school));
  return permission.scope === "school";
}

// GET /api/messages/[id] — a recipient opens it (marks it read); the sender/leaders also get read stats
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const { user } = auth;
    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) return fail("Invalid message", 400);

    await connectDB();
    const message = await SchoolMessage.findById(id)
      .populate("sender", "firstName lastName")
      .populate("school", "name")
      .populate("audience.classIds", "name section")
      .lean();
    if (!message) return fail("Message not found", 404);

    const recipient = await SchoolMessageRecipient.findOne({ message: id, user: user._id });
    const manager = await canManage(user, message);
    if (!recipient && !manager) return fail("Message not found", 404);
    // Notices from KiddiesCheck itself can always be read
    if (message.senderRole !== "admin") {
      const locked = await featureGateFor(req, user, message.school?._id || message.school, "messages");
      if (locked) return locked;
    }

    if (recipient && !recipient.readAt) {
      recipient.readAt = new Date();
      await recipient.save();
    }
    // Its bell entry is read too (and a phone notification still waiting for 7am won't go)
    if (recipient) await markReadByKey(user._id, `message:${id}`).catch((e) => console.error("[Bell read]", e?.message));

    let stats = null;
    if (manager) {
      const recipients = await SchoolMessageRecipient.find({ message: id })
        .populate("user", "firstName lastName")
        .sort({ readAt: -1 })
        .limit(2000)
        .lean();
      const byRole = new Map<string, { label: string; total: number; read: number }>();
      for (const r of recipients) {
        const entry = byRole.get(r.role) || { label: MESSAGE_ROLE_LABELS[r.role as MessageRole] || r.role, total: 0, read: 0 };
        entry.total += 1;
        if (r.readAt) entry.read += 1;
        byRole.set(r.role, entry);
      }
      stats = {
        total: recipients.length,
        read: recipients.filter((r) => r.readAt).length,
        byRole: [...byRole.values()],
        recipients: recipients.map((r) => {
          const u = r.user as unknown as { firstName?: string; lastName?: string } | null;
          return { name: u ? `${u.firstName || ""} ${u.lastName || ""}`.trim() : "Former member", role: r.role, readAt: r.readAt };
        }),
      };
    }

    return NextResponse.json({ success: true, message, stats, canManage: manager });
  } catch (error) {
    console.error("[Message GET error]", error);
    return fail(error.message, 500);
  }
}

// PATCH /api/messages/[id] { action: "cancel" } — cancel a scheduled message
async function patchHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) return fail("Invalid message", 400);
    const { action } = await req.json();

    await connectDB();
    const message = await SchoolMessage.findById(id);
    if (!message) return fail("Message not found", 404);
    if (!(await canManage(auth.user, message))) return fail("You can't change this message", 403);
    const locked = await featureGateFor(req, auth.user, message.school, "messages");
    if (locked) return locked;

    if (action === "cancel") {
      const updated = await SchoolMessage.findOneAndUpdate({ _id: id, status: "scheduled" }, { $set: { status: "cancelled" } }, { new: true });
      if (!updated) return fail("Only a scheduled message that hasn't gone out can be cancelled", 409);
      return NextResponse.json({ success: true, message: "Scheduled message cancelled" });
    }

    return fail("Unknown action", 400);
  } catch (error) {
    console.error("[Message PATCH error]", error);
    return fail(error.message, 500);
  }
}

export const PATCH = withAudit(patchHandler);
