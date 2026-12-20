import type { NextRequest } from "next/server";
import { connectDB } from "@/app/server/db/connect";
import Gallery from "@/app/server/models/Gallery";

/**
 * POST /api/gallery/:id/view
 * Counts one view of a public gallery page. The page itself is served from the cache (it no longer
 * calls GET /api/gallery/:id, which counted views), so it sends this instead: one small update,
 * without loading the gallery. Public, as counting views on GET was.
 */
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[a-f\d]{24}$/i.test(id)) return new Response(null, { status: 400 });
  await connectDB();
  await Gallery.updateOne({ _id: id }, { $inc: { views: 1 } });
  return new Response(null, { status: 204 });
}
