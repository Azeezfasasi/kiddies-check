import { NextResponse, type NextRequest } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { canUseAcademics } from "@/app/server/lib/schoolAccess";
import { featureGateFor } from "@/app/server/lib/schoolFeatures";
import { connectDB } from "@/utils/db";
import { isAcademicAdmin } from "@/utils/roles";
import { isId, TopicError } from "@/app/server/lib/topics";

/** School leaders manage (rename, merge, archive) topics; admins and academics platform roles keep their access. */
export const canManageTopics = (role?: string | null) => role === "school-leader" || isAcademicAdmin(role);

export const topicFail = (error: unknown) => {
  if (error instanceof TopicError) return NextResponse.json({ success: false, message: error.message }, { status: error.status });
  console.error("[Topics error]", error);
  return NextResponse.json({ success: false, message: "Couldn't load or save topics. Please try again." }, { status: 500 });
};

/**
 * The signed-in user, if they are staff of the school and its "Learning data" allows this
 * request (View only blocks changes; Off blocks everything). Topics go with learning data.
 */
export async function topicContext(req: NextRequest, schoolId: unknown, level: "view" | "edit") {
  const auth = await authenticateRequest(req);
  if ("response" in auth) return { response: auth.response };
  if (!isId(schoolId)) return { response: NextResponse.json({ success: false, message: "schoolId is required" }, { status: 400 }) };
  await connectDB();
  if (!(await canUseAcademics(auth.user, schoolId, level))) {
    return { response: NextResponse.json({ success: false, message: "Only staff of this school can use its topics" }, { status: 403 }) };
  }
  const locked = await featureGateFor(req, auth.user, schoolId, "learning-data");
  if (locked) return { response: locked };
  return { user: auth.user, schoolId };
}
