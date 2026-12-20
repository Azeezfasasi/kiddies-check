import { withAudit } from "@/app/server/lib/audit";
import { type NextRequest, NextResponse } from "next/server";
import {
  getAllSliderMessages,
  getCachedActiveSliderMessages,
  createSliderMessage,
  reorderSliderMessages,
  updateSliderMessage,
} from "../../server/controllers/sliderMessageController";
import { authenticate } from "../../server/middleware/auth";
import { requireAccess } from "@/app/server/lib/requireAccess";

// GET /api/slider-message
// Public: returns active messages
// Admin: returns all messages
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const all = searchParams.get("all");

    if (all === "true") {
      // Includes inactive messages: content managers only
      const denied = await requireAccess(req, "site-content", { level: "view" });
      if (denied) return denied;
      return authenticate(req, async (user) => {
        const messages = await getAllSliderMessages();
        return NextResponse.json({ success: true, messages });
      });
    }

    // Public endpoint, shown on every page load: served from the server data cache, and the CDN
    // may reuse the response for 5 minutes so most visits don't run a function at all
    const messages = await getCachedActiveSliderMessages();
    return NextResponse.json(
      { success: true, messages },
      { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=3600" } }
    );
  } catch (error) {
    console.error("Slider message GET error:", error);
    return NextResponse.json(
      { success: false, error: error.message },
      { status: 500 }
    );
  }
}

// POST /api/slider-message
// Admin only - create new message
async function postHandler(req: NextRequest) {
  const denied = await requireAccess(req, "site-content");
  if (denied) return denied;
  try {
    return authenticate(req, async (user) => {
      const body = await req.json();

      if (!body.text || body.text.trim() === "") {
        return NextResponse.json(
          { success: false, error: "Message text is required" },
          { status: 400 }
        );
      }

      const newMessage = await createSliderMessage(body);
      return NextResponse.json(
        { success: true, message: newMessage },
        { status: 201 }
      );
    });
  } catch (error) {
    console.error("Slider message POST error:", error);
    return NextResponse.json(
      { success: false, error: error.message },
      { status: 500 }
    );
  }
}

// PUT /api/slider-message
// Admin only - update a message or reorder
async function putHandler(req: NextRequest) {
  const denied = await requireAccess(req, "site-content");
  if (denied) return denied;
  try {
    return authenticate(req, async (user) => {
      const body = await req.json();

      // Reorder request
      if (body.reorder && Array.isArray(body.messageIds)) {
        const reordered = await reorderSliderMessages(body.messageIds);
        return NextResponse.json({ success: true, messages: reordered });
      }

      // Update single message
      if (!body.id) {
        return NextResponse.json(
          { success: false, error: "Message ID is required" },
          { status: 400 }
        );
      }

      const { id, ...updateData } = body;
      const updated = await updateSliderMessage(id, updateData);
      return NextResponse.json({ success: true, message: updated });
    });
  } catch (error) {
    console.error("Slider message PUT error:", error);
    return NextResponse.json(
      { success: false, error: error.message },
      { status: 500 }
    );
  }
}


export const POST = withAudit(postHandler);
export const PUT = withAudit(putHandler);
