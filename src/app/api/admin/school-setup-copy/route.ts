import { withAudit } from "@/app/server/lib/audit";
import { type NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/app/server/db/connect";
import { CloneError, cloneSchools, cloneSetup, cloneSource } from "@/app/server/lib/schoolClone";

/** Copying set-up between schools is a platform admin job. */
async function adminOnly(req: NextRequest) {
  const auth = await authenticateRequest(req);
  if ("response" in auth) return { response: auth.response };
  if (auth.user.role !== "admin") {
    return { response: NextResponse.json({ success: false, message: "Only platform admins can copy set-up between schools" }, { status: 403 }) };
  }
  return { user: auth.user };
}

const fail = (error: unknown) => {
  if (error instanceof CloneError) return NextResponse.json({ success: false, message: error.message }, { status: error.status });
  console.error("[School set-up copy error]", error);
  return NextResponse.json({ success: false, message: "The copy couldn't be completed. Nothing was changed; please try again." }, { status: 500 });
};

// GET /api/admin/school-setup-copy?view=schools
// GET /api/admin/school-setup-copy?view=source&fromSchoolId=&toSchoolId=
export async function GET(req: NextRequest) {
  try {
    const auth = await adminOnly(req);
    if ("response" in auth) return auth.response;
    await connectDB();
    const p = req.nextUrl.searchParams;
    if (p.get("view") === "source") return NextResponse.json({ success: true, ...(await cloneSource(p.get("fromSchoolId"), p.get("toSchoolId"))) });
    return NextResponse.json({ success: true, schools: await cloneSchools() });
  } catch (error) {
    return fail(error);
  }
}

// POST /api/admin/school-setup-copy  { fromSchoolId, toSchoolId, classIds, subjectIds, scoring, reportCards, dryRun }
// A dry run returns the preview and saves nothing.
async function postHandler(req: NextRequest) {
  try {
    const auth = await adminOnly(req);
    if ("response" in auth) return auth.response;
    const body = await req.json().catch(() => ({}));
    await connectDB();
    const dryRun = body.dryRun !== false;
    return NextResponse.json({ success: true, dryRun, ...(await cloneSetup(body, auth.user, dryRun)) });
  } catch (error) {
    return fail(error);
  }
}

export const POST = withAudit(postHandler);
