import { withAudit } from "@/app/server/lib/audit";
import type { NextRequest } from "next/server";
import {
  updateHomeAbout,
  addParagraph,
  updateParagraph,
  deleteParagraph,
} from "../../server/controllers/homeAboutController";
import { requireAccess } from "@/app/server/lib/requireAccess";
import { getCachedHomeAbout, revalidatesSiteContent } from "@/app/server/lib/siteContent";

// GET HomeAbout content (from the cache; edits below clear it)
export async function GET() {
  try {
    const homeAbout = await getCachedHomeAbout();
    return Response.json({ success: true, data: homeAbout });
  } catch (error) {
    return Response.json(
      { success: false, error: error.message },
      { status: 500 }
    );
  }
}

// PUT - Update main content or handle paragraph operations
async function putHandler(req: NextRequest) {
  const denied = await requireAccess(req, "site-content");
  if (denied) return denied;
  try {
    const body = await req.json();

    // Handle paragraph operations
    if (body.action === "addParagraph") {
      const paragraph = await addParagraph(body.text);
      return Response.json({ success: true, paragraph });
    }

    if (body.action === "updateParagraph") {
      const paragraph = await updateParagraph(body.paragraphId, body.text);
      return Response.json({ success: true, paragraph });
    }

    if (body.action === "deleteParagraph") {
      const result = await deleteParagraph(body.paragraphId);
      return Response.json({ success: true, ...result });
    }

    // Handle main content update
    const updatedData = await updateHomeAbout(body);
    return Response.json({ success: true, data: updatedData });
  } catch (error) {
    return Response.json(
      { success: false, error: error.message },
      { status: 500 }
    );
  }
}

export const PUT = withAudit(revalidatesSiteContent(putHandler));
