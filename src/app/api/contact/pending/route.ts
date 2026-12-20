import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { requireAccess } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/utils/db";
import Contact from "@/app/server/models/Contact";

// A message is waiting for a reply while its status is "pending" (or was never set)
const PENDING = { status: { $in: ["pending", null] } };

/**
 * GET /api/contact/pending
 * For the dashboard's notification bell: how many contact messages wait for a reply, and the newest
 * 10 of them (just what the bell shows). The full list stays at GET /api/contact.
 * Same access as GET /api/contact.
 */
export async function GET(req: NextRequest) {
  const denied = await requireAccess(req, "contact-responses", { level: "view" });
  if (denied) return denied;
  try {
    await connectDB();
    const [count, items] = await Promise.all([
      Contact.countDocuments(PENDING),
      Contact.find(PENDING).sort({ createdAt: -1 }).limit(10).select("name fullName status createdAt").lean(),
    ]);
    return NextResponse.json({ success: true, count, items });
  } catch (error) {
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}
