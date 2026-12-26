import Quote from "../models/Quote";
import { connectDB } from "../db/connect";
import User from "../models/User";
import { NextResponse } from "next/server";
import { sendBulkEmail } from "../utils/emailService";
import emailTemplates from "../templates/emailTemplates";
import { cleanDemoRequest } from "@/utils/demoRequest";
import { notifyAdminsOfDemoRequestLater } from "@/app/server/lib/push/adminAlerts";

/**
 * Who hears about a new demo request: every live admin account, plus the team inbox
 * (ADMIN_NOTIFICATION_EMAIL / ADMIN_EMAIL), each address once. Accounts that are switched off,
 * suspended, deleted, or still awaiting approval are left out.
 */
export async function demoAlertRecipients() {
  const admins = await User.find({
    role: "admin",
    isActive: { $ne: false },
    accountStatus: { $nin: ["suspended", "deleted"] },
    approvalStatus: { $nin: ["pending", "rejected"] },
  })
    .select("email firstName lastName")
    .lean();

  const list = [];
  const seen = new Set();
  const add = (email, name) => {
    const key = String(email || "").trim().toLowerCase();
    if (!key || seen.has(key)) return;
    seen.add(key);
    list.push({ email: key, name: name || "KiddiesCheck team" });
  };
  add(process.env.ADMIN_NOTIFICATION_EMAIL || process.env.ADMIN_EMAIL || "info@kiddiescheck.org", "KiddiesCheck team");
  for (const a of admins as any[]) add(a.email, `${a.firstName || ""} ${a.lastName || ""}`.trim());
  return list;
}

// 1. Create a demo request (public form). Only the form's own fields are accepted, so a
//    visitor can't set the status, assignee or replies.
export const createQuote = async (req) => {
  try {
    const body = await req.json().catch(() => ({}));
    // Bots fill every field, including this hidden one; pretend it worked
    if (body?.website) return NextResponse.json({ success: true }, { status: 201 });

    const { data, errors } = cleanDemoRequest(body || {});
    if (errors.length) {
      return NextResponse.json({ success: false, message: `Please add ${errors.join(", ")}.` }, { status: 400 });
    }

    await connectDB();
    const quote = await Quote.create({
      type: "demo",
      name: data.name,
      email: data.email,
      phone: data.phone,
      company: data.schoolName,
      service: `Demo: ${data.interests.join(", ")}`,
      message: data.message,
      demo: {
        role: data.role,
        whatsapp: data.whatsapp,
        schoolLevels: data.schoolLevels,
        location: data.location,
        country: data.country,
        studentCount: data.studentCount,
        teacherCount: data.teacherCount,
        interests: data.interests,
        currentSystem: data.currentSystem,
        demoFormat: data.demoFormat,
        preferredDate: data.preferredDate,
        preferredTime: data.preferredTime,
        referral: data.referral,
      },
    });

    // Tell the team, and confirm to the school. Email trouble mustn't lose the request.
    try {
      const baseUrl = process.env.NEXT_PUBLIC_APP_URL || process.env.FRONTEND_URL || "https://kiddiescheck.org";
      const recipients = await demoAlertRecipients();
      const result = await sendBulkEmail(recipients, `New demo request: ${data.schoolName}`, emailTemplates.demoRequestAdmin({ ...data, adminUrl: `${baseUrl}/dashboard/quote-requests` }));
      console.info(`[Demo request] admin alert to ${recipients.length} address(es): ${result.sent} accepted, ${result.failed} failed`);
      await sendBulkEmail([{ email: data.email, name: data.name }], "We've received your KiddiesCheck demo request", emailTemplates.demoRequestConfirmation(data));
    } catch (emailError) {
      console.error("[Demo request] email failed:", emailError);
    }

    // Admins also get it under their bell / on their phone
    notifyAdminsOfDemoRequestLater(quote._id);

    return NextResponse.json({ success: true, id: quote._id }, { status: 201 });
  } catch (error) {
    console.error("[Demo request] failed:", error);
    return NextResponse.json({ success: false, message: "We couldn't send your request. Please try again." }, { status: 500 });
  }
};

// 2. Get all quote requests (admin only)
export const getAllQuotes = async (req) => {
  try {
    await connectDB();
    const quotes = await Quote.find().populate("assignedTo").sort({ createdAt: -1 });
    return NextResponse.json({ success: true, quotes }, { status: 200 });
  } catch (error) {
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
};

// 3. Edit quote request
export const updateQuote = async (req, quoteId) => {
  try {
    await connectDB();
    const body = await req.json();
    const quote = await Quote.findByIdAndUpdate(quoteId, body, { new: true });
    if (!quote) return NextResponse.json({ success: false, message: "Quote not found" }, { status: 404 });
    return NextResponse.json({ success: true, quote }, { status: 200 });
  } catch (error) {
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
};

// 4. Delete quote request
export const deleteQuote = async (req, quoteId) => {
  try {
    await connectDB();
    const quote = await Quote.findByIdAndDelete(quoteId);
    if (!quote) return NextResponse.json({ success: false, message: "Quote not found" }, { status: 404 });
    return NextResponse.json({ success: true, message: "Quote deleted" }, { status: 200 });
  } catch (error) {
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
};

// 5. Change quote request status
export const changeQuoteStatus = async (req, quoteId) => {
  try {
    await connectDB();
    const body = await req.json();
    const { status } = body;
    const quote = await Quote.findById(quoteId);
    if (!quote) return NextResponse.json({ success: false, message: "Quote not found" }, { status: 404 });
    quote.status = status;
    await quote.save();
    return NextResponse.json({ success: true, quote }, { status: 200 });
  } catch (error) {
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
};

// 6. Reply to quote request
export const replyToQuote = async (req, quoteId) => {
  try {
    await connectDB();
    const body = await req.json();
    const { message, senderId, senderName } = body;
    // Validate senderId exists and is an admin
    const sender = await User.findById(senderId);
    if (!sender) {
      return NextResponse.json({ success: false, message: "Sender not found" }, { status: 400 });
    }
    if (sender.role !== 'admin') {
      return NextResponse.json({ success: false, message: "Sender is not authorized to reply (must be an admin)" }, { status: 403 });
    }
    const quote = await Quote.findById(quoteId);
    if (!quote) return NextResponse.json({ success: false, message: "Quote not found" }, { status: 404 });
    quote.replies.push({ sender: senderId, senderName: sender.firstName + ' ' + sender.lastName, message });
    quote.status = "replied";
    await quote.save();
    return NextResponse.json({ success: true, quote }, { status: 200 });
  } catch (error) {
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
};

// 7. Assign quote request to an admin
export const assignQuote = async (req, quoteId) => {
  try {
    await connectDB();
    const body = await req.json();
    const { assignedTo } = body;
    const quote = await Quote.findById(quoteId);
    if (!quote) return NextResponse.json({ success: false, message: "Quote not found" }, { status: 404 });
    quote.assignedTo = assignedTo;
    await quote.save();
    return NextResponse.json({ success: true, quote }, { status: 200 });
  } catch (error) {
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
};
