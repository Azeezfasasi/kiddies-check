import { withAudit } from "@/app/server/lib/audit";
import { featureGateFor } from "@/app/server/lib/schoolFeatures";
import { type NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/utils/db";
import SchoolMessage from "@/app/server/models/SchoolMessage";
import SchoolMessageRecipient from "@/app/server/models/SchoolMessageRecipient";
import "@/app/server/models/User";
import "@/app/server/models/Class";
import { sanitizeMessageHtml, htmlToText } from "@/app/server/lib/sanitizeMessageHtml";
import { checkAudience, dispatchDueMessages, dispatchMessage, sendPermission } from "@/app/server/lib/schoolMessaging";

// Sending to a whole school (inbox entries + emails) can take a little while
export const maxDuration = 60;

// Up to 10 files per message (the compose page uses the same limit)
const MAX_ATTACHMENTS = 10;
const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });
const isId = (v: unknown) => typeof v === "string" && mongoose.Types.ObjectId.isValid(v);

// GET /api/messages?schoolId= — messages sent from this school (leaders see all; teachers their own)
export async function GET(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const { user } = auth;
    const schoolId = req.nextUrl.searchParams.get("schoolId");
    if (!isId(schoolId)) return fail("schoolId is required", 400);

    await connectDB();
    const permission = await sendPermission(user, schoolId);
    if (!permission.canSend) return fail("You can't send messages at this school", 403);
    const locked = await featureGateFor(req, user, schoolId, "messages");
    if (locked) return locked;

    await dispatchDueMessages(3);

    const query: Record<string, unknown> = { school: schoolId };
    // Teachers and bursars see the messages they sent; leaders see the whole school's
    if (permission.scope === "class" || user.role === "bursar") query.sender = user._id;

    const messages = await SchoolMessage.find(query)
      .select("-bodyHtml")
      .populate("sender", "firstName lastName")
      .populate("audience.classIds", "name section")
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    const reads = await SchoolMessageRecipient.aggregate([
      { $match: { message: { $in: messages.map((m) => m._id) } } },
      { $group: { _id: "$message", total: { $sum: 1 }, read: { $sum: { $cond: [{ $ne: ["$readAt", null] }, 1, 0] } } } },
    ]);
    const readBy = new Map(reads.map((r) => [String(r._id), r]));

    return NextResponse.json({
      success: true,
      messages: messages.map((m) => ({ ...m, readCount: readBy.get(String(m._id))?.read ?? 0 })),
    });
  } catch (error) {
    console.error("[Messages GET error]", error);
    return fail(error.message, 500);
  }
}

// POST /api/messages — send now, or schedule
async function postHandler(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const { user } = auth;
    const body = await req.json();
    const { schoolId } = body;
    if (!isId(schoolId)) return fail("schoolId is required", 400);

    await connectDB();
    const permission = await sendPermission(user, schoolId);
    if (!permission.canSend) return fail("You can't send messages at this school", 403);
    const locked = await featureGateFor(req, user, schoolId, "messages");
    if (locked) return locked;

    const subject = String(body.subject || "").trim();
    if (!subject) return fail("Add a subject", 400);
    if (subject.length > 200) return fail("The subject is too long (200 characters max)", 400);

    const bodyHtml = sanitizeMessageHtml(body.bodyHtml);
    if (!htmlToText(bodyHtml) && !/<img/i.test(bodyHtml)) return fail("Write a message", 400);
    if (bodyHtml.length > 200_000) return fail("The message is too long", 400);

    const audience = {
      roles: Array.isArray(body.audience?.roles) ? [...new Set(body.audience.roles.map(String))] as string[] : [],
      classIds: Array.isArray(body.audience?.classIds) ? [...new Set(body.audience.classIds.filter(isId))] as string[] : [],
    };
    const audienceError = checkAudience(audience, permission);
    if (audienceError) return fail(audienceError, 400);

    const event = {
      date: body.event?.date ? new Date(body.event.date) : null,
      time: String(body.event?.time || "").trim().slice(0, 60),
      venue: String(body.event?.venue || "").trim().slice(0, 200),
    };
    if (event.date && isNaN(event.date.getTime())) return fail("The event date isn't valid", 400);

    const attachments = (Array.isArray(body.attachments) ? body.attachments : []).slice(0, MAX_ATTACHMENTS).map((a) => ({
      url: String(a?.url || ""),
      name: String(a?.name || "Attachment").slice(0, 200),
      type: String(a?.type || "").slice(0, 100),
      size: Number(a?.size) || 0,
      publicId: String(a?.publicId || "").slice(0, 300),
    }));
    if (attachments.some((a) => !a.url.startsWith("https://res.cloudinary.com/"))) {
      return fail("Attachments must be uploaded through KiddiesCheck", 400);
    }

    let scheduledFor: Date | null = null;
    if (body.scheduledFor) {
      scheduledFor = new Date(body.scheduledFor);
      if (isNaN(scheduledFor.getTime())) return fail("The scheduled time isn't valid", 400);
      if (scheduledFor.getTime() < Date.now() + 60_000) return fail("Schedule the message for a time in the future", 400);
      if (scheduledFor.getTime() > Date.now() + 365 * 24 * 60 * 60 * 1000) return fail("You can schedule up to a year ahead", 400);
    }

    const message = await SchoolMessage.create({
      school: schoolId,
      sender: user._id,
      senderRole: user.role,
      subject,
      bodyHtml,
      audience,
      event,
      attachments,
      status: scheduledFor ? "scheduled" : "queued",
      scheduledFor,
    });

    if (!scheduledFor) {
      const sent = await dispatchMessage(message._id);
      if (sent?.status === "failed") return fail(`The message couldn't be sent: ${sent.error}`, 500);
      return NextResponse.json({
        success: true,
        message: `Sent to ${sent?.recipientCount ?? 0} ${sent?.recipientCount === 1 ? "person" : "people"}`,
        data: { _id: message._id, status: sent?.status, recipientCount: sent?.recipientCount, emailedCount: sent?.emailedCount },
      });
    }

    return NextResponse.json({
      success: true,
      message: `Scheduled for ${scheduledFor.toISOString()}`,
      data: { _id: message._id, status: "scheduled", scheduledFor },
    });
  } catch (error) {
    console.error("[Messages POST error]", error);
    return fail(error.message, 500);
  }
}

export const POST = withAudit(postHandler);
