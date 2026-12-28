import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/app/server/db/connect";
import ProspectiveStudent from "@/app/server/models/ProspectiveStudent";
import { fail } from "@/app/server/lib/payroll";
import { admissionsAccess } from "@/app/server/lib/admissions";
import { privateFileUrl } from "@/app/server/lib/privateFiles";
import { isFileKey } from "@/utils/admissions";

type Ctx = { params: Promise<{ id: string; kind: string }> };

/**
 * GET /api/admissions/:id/documents/:kind: a link to the document that works for 5 minutes.
 * For the school's admissions staff only.
 */
export async function GET(req: NextRequest, { params }: Ctx) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const { id, kind } = await params;
    if (!mongoose.isValidObjectId(id) || !isFileKey(kind)) return fail("Document not found", 404);
    await connectDB();
    const app = await ProspectiveStudent.findById(id).select("school documents").lean<{ school: unknown; documents?: Record<string, { publicId?: string; format?: string; resourceType?: string } | null> }>();
    if (!app) return fail("Document not found", 404);
    const access = await admissionsAccess(auth.user, String(app.school), "read");
    if (!access.ok) return fail(access.message, access.status);
    const url = app.documents?.[kind] ? privateFileUrl(app.documents[kind]!) : null;
    if (!url) return fail("Document not found", 404);
    return NextResponse.json({ url }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[Admissions document GET]", error);
    return fail("Couldn't open the document", 500);
  }
}
