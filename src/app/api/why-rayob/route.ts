import { withAudit } from "@/app/server/lib/audit";
import type { NextRequest } from "next/server";
import {
  updateWhyRayobHeading,
  createReason,
  updateReason,
  deleteReason,
  reorderReasons,
  updateCTAContent,
} from "../../server/controllers/whyRayobController";
import { requireAccess } from "@/app/server/lib/requireAccess";
import { getCachedWhyRayob, revalidatesSiteContent } from "@/app/server/lib/siteContent";

// GET all content (from the cache; edits below clear it)
export async function GET() {
  try {
    const content = await getCachedWhyRayob();
    return Response.json({ success: true, data: content });
  } catch (error) {
    console.error('Error in why-rayob GET:', error);
    console.error('Error stack:', error.stack);
    return Response.json(
      { success: false, error: error.message, stack: error.stack },
      { status: 500 }
    );
  }
}

// POST new reason
async function postHandler(req: NextRequest) {
  const denied = await requireAccess(req, "site-content");
  if (denied) return denied;
  try {
    const body = await req.json();

    if (body.action === "create-reason") {
      if (!body.title || !body.description || !body.icon) {
        return Response.json(
          { success: false, error: "Missing required fields" },
          { status: 400 }
        );
      }

      const reason = await createReason(body);
      return Response.json({ success: true, reason }, { status: 201 });
    }

    if (body.action === "update-heading") {
      const content = await updateWhyRayobHeading(body);
      return Response.json({ success: true, data: content });
    }

    if (body.action === "update-cta") {
      const content = await updateCTAContent(body);
      return Response.json({ success: true, data: content });
    }

    return Response.json(
      { success: false, error: "Invalid action" },
      { status: 400 }
    );
  } catch (error) {
    return Response.json(
      { success: false, error: error.message },
      { status: 500 }
    );
  }
}

// PUT for updating
async function putHandler(req: NextRequest) {
  const denied = await requireAccess(req, "site-content");
  if (denied) return denied;
  try {
    const body = await req.json();

    if (body.action === "update-reason") {
      const reason = await updateReason(body.reasonId, body.data);
      return Response.json({ success: true, reason });
    }

    if (body.action === "reorder") {
      const reasons = await reorderReasons(body.reasons);
      return Response.json({ success: true, reasons });
    }

    return Response.json(
      { success: false, error: "Invalid action" },
      { status: 400 }
    );
  } catch (error) {
    return Response.json(
      { success: false, error: error.message },
      { status: 500 }
    );
  }
}

// DELETE reason
async function deleteHandler(req: NextRequest) {
  const denied = await requireAccess(req, "site-content");
  if (denied) return denied;
  try {
    const body = await req.json();
    const reasonId = body.reasonId;

    if (!reasonId) {
      return Response.json(
        { success: false, error: "Reason ID is required" },
        { status: 400 }
      );
    }

    await deleteReason(reasonId);
    return Response.json({ success: true });
  } catch (error) {
    return Response.json(
      { success: false, error: error.message },
      { status: 500 }
    );
  }
}

export const POST = withAudit(revalidatesSiteContent(postHandler));
export const PUT = withAudit(revalidatesSiteContent(putHandler));
export const DELETE = withAudit(revalidatesSiteContent(deleteHandler));
