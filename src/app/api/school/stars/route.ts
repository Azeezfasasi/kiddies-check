import { type NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { withAudit } from "@/app/server/lib/audit";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/utils/db";
import WeeklyStars from "@/app/server/models/WeeklyStars";
import { bypassesSchoolFeatures, featureGate, schoolFeatureLevels } from "@/app/server/lib/schoolFeatures";
import { audienceOf, canHide, parentSchools, schoolOfTheWeek, seesAllSchools, shownPick, starsFor, viewFor } from "@/app/server/lib/weeklyStars";

const isId = (v: unknown): v is string => typeof v === "string" && mongoose.isValidObjectId(v);

/**
 * GET /api/school/stars?schoolId=
 * Last week's teacher and student of the week for the school (staff), or for every school
 * the parent has a child in (parents, when no schoolId is given). Admins and all-schools
 * platform staff also get `network`: the school of the week across every school.
 */
export async function GET(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const { user } = auth;
    await connectDB();
    const requested = req.nextUrl.searchParams.get("schoolId");

    const schoolIds = isId(requested) ? [requested] : user.role === "parent" ? await parentSchools(user) : [];
    const views = [];
    for (const id of schoolIds.slice(0, 5)) {
      const audience = await audienceOf(user, id);
      if (!audience) continue;
      // Switched off for this school: nothing to show (KiddiesCheck staff still see it)
      if (!bypassesSchoolFeatures(user) && (await schoolFeatureLevels(id)).stars === "off") continue;
      views.push(await viewFor(user, id, audience));
    }
    // Admins and all-schools platform staff also get the school of the week
    const network = seesAllSchools(user) ? await schoolOfTheWeek() : null;
    return NextResponse.json({ success: true, schools: views, network });
  } catch (error) {
    console.error("[Stars of the week error]", error);
    return NextResponse.json({ success: false, message: "Couldn't load the stars of the week" }, { status: 500 });
  }
}

/**
 * POST /api/school/stars  { schoolId, kind: "teacher" | "student", action: "celebrate" | "hide" | "unhide" }
 * Anyone who can see the stars can celebrate (once each); school leaders and learning
 * specialists can hide the pick shown (the next one shows instead) or bring hidden picks back.
 */
async function postHandler(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const { user } = auth;
    const body = await req.json().catch(() => ({}));
    if (!isId(body.schoolId)) return NextResponse.json({ success: false, message: "schoolId is required" }, { status: 400 });
    if (body.kind !== "teacher" && body.kind !== "student") return NextResponse.json({ success: false, message: "kind must be teacher or student" }, { status: 400 });
    await connectDB();
    const audience = await audienceOf(user, body.schoolId);
    if (!audience) return NextResponse.json({ success: false, message: "You don't have access to this school" }, { status: 403 });
    const locked = await featureGate(user, body.schoolId, "stars", "write");
    if (locked) return locked;
    const doc = await starsFor(body.schoolId);
    if (!doc) return NextResponse.json({ success: false, message: "No stars this week" }, { status: 404 });

    if (body.action === "celebrate") {
      await WeeklyStars.updateOne(
        { _id: doc._id, celebrations: { $not: { $elemMatch: { kind: body.kind, user: user._id } } } },
        { $push: { celebrations: { kind: body.kind, user: user._id } } }
      );
    } else if (body.action === "hide" || body.action === "unhide") {
      if (audience !== "staff" || !(await canHide(user, body.schoolId))) {
        return NextResponse.json({ success: false, message: "Only school leaders and learning specialists can hide a pick" }, { status: 403 });
      }
      if (body.action === "hide") {
        const shown = shownPick(doc, body.kind);
        if (!shown) return NextResponse.json({ success: false, message: "There's no pick to hide" }, { status: 409 });
        await WeeklyStars.updateOne({ _id: doc._id }, { $addToSet: { [`hidden.${body.kind}`]: shown.id }, $set: { hiddenBy: user._id } });
      } else {
        await WeeklyStars.updateOne({ _id: doc._id }, { $set: { [`hidden.${body.kind}`]: [] } });
      }
    } else {
      return NextResponse.json({ success: false, message: "Unknown action" }, { status: 400 });
    }
    return NextResponse.json({ success: true, school: await viewFor(user, body.schoolId, audience) });
  } catch (error) {
    console.error("[Stars of the week POST error]", error);
    return NextResponse.json({ success: false, message: "Couldn't save that" }, { status: 500 });
  }
}

export const POST = withAudit(postHandler);
