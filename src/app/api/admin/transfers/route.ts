import { withAudit } from "@/app/server/lib/audit";
import { type NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/app/server/db/connect";
import { lookups, recentTransfers, transferParent, transferStaff, transferStudent, TransferError } from "@/app/server/lib/transfers";

/** Transfers move people between schools, so only platform admins may run them. */
async function adminOnly(req: NextRequest) {
  const auth = await authenticateRequest(req);
  if ("response" in auth) return { response: auth.response };
  if (auth.user.role !== "admin") {
    return { response: NextResponse.json({ success: false, message: "Only platform admins can transfer people between schools" }, { status: 403 }) };
  }
  return { user: auth.user };
}

const fail = (error: unknown) => {
  if (error instanceof TransferError) return NextResponse.json({ success: false, message: error.message }, { status: error.status });
  console.error("[Transfers error]", error);
  return NextResponse.json({ success: false, message: "The transfer couldn't be completed. Nothing was changed; please try again." }, { status: 500 });
};

// GET /api/admin/transfers?view=schools | classes | students | staff | parents (&schoolId, &q) | history
export async function GET(req: NextRequest) {
  try {
    const auth = await adminOnly(req);
    if ("response" in auth) return auth.response;
    await connectDB();
    const view = req.nextUrl.searchParams.get("view") || "history";
    if (view === "history") return NextResponse.json({ success: true, transfers: await recentTransfers() });
    return NextResponse.json({ success: true, items: await lookups(view, req.nextUrl.searchParams) });
  } catch (error) {
    return fail(error);
  }
}

// POST /api/admin/transfers  { type: "student" | "staff" | "parent", dryRun, ...fields }
// A dry run returns the preview and saves nothing.
async function postHandler(req: NextRequest) {
  try {
    const auth = await adminOnly(req);
    if ("response" in auth) return auth.response;
    const body = await req.json().catch(() => ({}));
    await connectDB();
    const dryRun = body.dryRun !== false;
    const run = body.type === "student" ? transferStudent : body.type === "staff" ? transferStaff : body.type === "parent" ? transferParent : null;
    if (!run) return NextResponse.json({ success: false, message: "type must be student, staff or parent" }, { status: 400 });
    const out = await run(body, auth.user, dryRun);
    return NextResponse.json({ success: true, dryRun, ...out });
  } catch (error) {
    return fail(error);
  }
}

export const POST = withAudit(postHandler);
