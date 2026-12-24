import { NextResponse, type NextRequest } from "next/server";
import mongoose from "mongoose";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { canUseAcademics } from "@/app/server/lib/schoolAccess";
import { featureGateFor } from "@/app/server/lib/schoolFeatures";
import { connectDB } from "@/utils/db";

/**
 * The signed-in user, if they are staff of the school (from the session, never the request body)
 * and its "Learning data" allows this request: View only blocks saving; Off blocks everything.
 */
export async function scoreSheetContext(req: NextRequest, schoolId: unknown, level: "view" | "edit") {
  const auth = await authenticateRequest(req);
  if ("response" in auth) return { response: auth.response };
  if (typeof schoolId !== "string" || !mongoose.isValidObjectId(schoolId)) {
    return { response: NextResponse.json({ success: false, message: "Choose a school first" }, { status: 400 }) };
  }
  await connectDB();
  if (!(await canUseAcademics(auth.user, schoolId, level))) {
    return { response: NextResponse.json({ success: false, message: "Only staff of this school can use its score sheets" }, { status: 403 }) };
  }
  const locked = await featureGateFor(req, auth.user, schoolId, "learning-data");
  if (locked) return { response: locked };
  return { user: auth.user, schoolId };
}

export const sheetFail = (error: unknown) => {
  console.error("[Score sheet error]", error);
  return NextResponse.json({ success: false, message: "The score sheet couldn't be loaded or saved. Nothing was changed; please try again." }, { status: 500 });
};
