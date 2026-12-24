import { type NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/utils/db";
import { missingList } from "@/app/server/lib/setupChecklist";
import { featureGate } from "@/app/server/lib/schoolFeatures";
import { setupAccess, setupError, setupFail } from "@/app/server/lib/setupAccess";
import { setupItem } from "@/utils/setupChecklist";

/**
 * GET /api/school-setup/{item}?schoolId=...&page=1
 * What is still missing for one checklist item (e.g. the classes without a class teacher), 20 a page.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const { key } = await params;
    const schoolId = req.nextUrl.searchParams.get("schoolId");
    await connectDB();
    const access = await setupAccess(auth.user, schoolId);
    if (!access.ok) return setupFail(access.status, access.message);

    const item = setupItem(key);
    if (!item?.hasList) return setupFail(404, "This item has no list");
    if (item.feature) {
      const locked = await featureGate(auth.user, schoolId, item.feature, "read");
      if (locked) return locked;
    }
    const list = await missingList(key, schoolId!, Number(req.nextUrl.searchParams.get("page") || 1));
    if (!list) return setupFail(404, "This item has no list");
    return NextResponse.json({ success: true, key, ...list });
  } catch (error) {
    return setupError(error);
  }
}
