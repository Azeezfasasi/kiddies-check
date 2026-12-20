import { withAudit } from "@/app/server/lib/audit";
import type { NextRequest } from "next/server";
import { 
  createHeroSlide, 
  updateHeroSlide, 
  deleteHeroSlide,
  reorderHeroSlides,
  getHeroContent, 
  updateHeroContent 
} from "../../server/controllers/heroController";
import { requireAccess } from "@/app/server/lib/requireAccess";
import { getCachedHeroSlides, revalidatesSiteContent } from "@/app/server/lib/siteContent";

// GET all slides (from the cache; edits below clear it)
export async function GET() {
  try {
    const slides = await getCachedHeroSlides();
    return Response.json({ success: true, slides });
  } catch (error) {
    return Response.json(
      { success: false, error: error.message },
      { status: 500 }
    );
  }
}

// POST new slide
async function postHandler(req: NextRequest) {
  const denied = await requireAccess(req, "site-content");
  if (denied) return denied;
  try {
    const slideData = await req.json();
    
    // Validate required fields
    if (!slideData.title || !slideData.subtitle || !slideData.ctaLabel || !slideData.ctaHref || !slideData.image) {
      return Response.json(
        { success: false, error: "Missing required fields" },
        { status: 400 }
      );
    }

    const newSlide = await createHeroSlide(slideData);
    return Response.json({ success: true, slide: newSlide }, { status: 201 });
  } catch (error) {
    return Response.json(
      { success: false, error: error.message },
      { status: 500 }
    );
  }
}

// PUT for updating or reordering
async function putHandler(req: NextRequest) {
  const denied = await requireAccess(req, "site-content");
  if (denied) return denied;
  try {
    const body = await req.json();
    
    // If it's a reorder request with array of IDs
    if (body.reorder && Array.isArray(body.slideIds)) {
      const reorderedSlides = await reorderHeroSlides(body.slideIds);
      return Response.json({ success: true, slides: reorderedSlides });
    }

    // Otherwise it's an update of a single slide
    if (!body.slideId) {
      return Response.json(
        { success: false, error: "slideId is required" },
        { status: 400 }
      );
    }

    const updatedSlide = await updateHeroSlide(body.slideId, body);
    return Response.json({ success: true, slide: updatedSlide });
  } catch (error) {
    return Response.json(
      { success: false, error: error.message },
      { status: 500 }
    );
  }
}

// DELETE a slide
async function deleteHandler(req: NextRequest) {
  const denied = await requireAccess(req, "site-content");
  if (denied) return denied;
  try {
    const { searchParams } = new URL(req.url);
    const slideId = searchParams.get('id');

    if (!slideId) {
      return Response.json(
        { success: false, error: "Slide ID is required" },
        { status: 400 }
      );
    }

    const result = await deleteHeroSlide(slideId);
    return Response.json({ success: true, ...result });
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
