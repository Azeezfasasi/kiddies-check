import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { requireAccess } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/utils/db";
import Quote from "@/app/server/models/Quote";

// A request is waiting for a reply while its status is "pending" (or was never set)
const PENDING = { status: { $in: ["pending", null] } };

/**
 * GET /api/quote/pending
 * For the dashboard's notification bell: how many demo and quote requests wait for a reply, and the
 * newest 10 of them (just what the bell shows). The full list stays at GET /api/quote.
 * Same access as GET /api/quote.
 */
export async function GET(req: NextRequest) {
  const denied = await requireAccess(req, "contact-responses", { roles: ["admin"], level: "view" });
  if (denied) return denied;
  try {
    await connectDB();
    const [count, items] = await Promise.all([
      Quote.countDocuments(PENDING),
      Quote.find(PENDING).sort({ createdAt: -1 }).limit(10).select("name company type demo.location status createdAt").lean(),
    ]);
    return NextResponse.json({ success: true, count, items });
  } catch (error) {
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}
