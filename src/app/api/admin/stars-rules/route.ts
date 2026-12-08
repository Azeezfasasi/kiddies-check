import { type NextRequest, NextResponse } from "next/server";
import { Types } from "mongoose";
import { withAudit } from "@/app/server/lib/audit";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/utils/db";
import School from "@/app/server/models/School";
import { canEditStarsRules, mondayOf, rulesFor, rulesHistory, saveRules } from "@/app/server/lib/starsRules";
import { lastWeek } from "@/app/server/lib/weeklyStars";
import { weekHighlights } from "@/app/server/lib/spotlight/highlights";
import { schoolFeatureLevels } from "@/app/server/lib/schoolFeatures";
import { DEFAULT_STARS_RULES, describeRules, normalizeRules, rulesProblems } from "@/utils/starsRules";

/**
 * Stars of the week rules (one set for every school), for admins and KiddiesCheck platform
 * staff except viewers.
 *   GET   the rules in force this week, the defaults and the history
 *   PUT   { rules } save; they apply from this week's stars (announced next Monday)
 *   POST  { rules } preview: last week's winners across all schools with these rules, next to
 *         the actual winners
 */
async function editor(req: NextRequest) {
  const auth = await authenticateRequest(req);
  if ("response" in auth) return { response: auth.response };
  if (!canEditStarsRules(auth.user.role)) {
    return { response: NextResponse.json({ success: false, message: "Only KiddiesCheck admins and platform staff can change these rules" }, { status: 403 }) };
  }
  await connectDB();
  return { user: auth.user };
}

export async function GET(req: NextRequest) {
  try {
    const ctx = await editor(req);
    if ("response" in ctx) return ctx.response;
    const thisWeek = mondayOf();
    const rules = await rulesFor(thisWeek);
    return NextResponse.json({
      success: true,
      rules,
      defaults: DEFAULT_STARS_RULES,
      descriptions: describeRules(rules),
      appliesFrom: thisWeek,
      history: (await rulesHistory()).slice(0, 20),
    });
  } catch (error) {
    console.error("[Stars rules error]", error);
    return NextResponse.json({ success: false, message: "Couldn't load the rules" }, { status: 500 });
  }
}

async function putHandler(req: NextRequest) {
  try {
    const ctx = await editor(req);
    if ("response" in ctx) return ctx.response;
    const body = await req.json().catch(() => ({}));
    const rules = normalizeRules(body.rules);
    const problems = rulesProblems(rules);
    if (problems.length) return NextResponse.json({ success: false, message: problems.join(" ") }, { status: 400 });
    const appliesFrom = await saveRules(rules, ctx.user._id);
    return NextResponse.json({ success: true, rules, descriptions: describeRules(rules), appliesFrom });
  } catch (error) {
    console.error("[Stars rules save error]", error);
    return NextResponse.json({ success: false, message: "Couldn't save the rules" }, { status: 500 });
  }
}

const summary = (h: Awaited<ReturnType<typeof weekHighlights>>) => {
  const pick = (a: { winner: { name: string; subtitle: string | null; score: number } | null; runnersUp: { name: string; score: number }[] } | null) =>
    a ? { winner: a.winner ? { name: a.winner.name, subtitle: a.winner.subtitle, score: Math.round(a.winner.score) } : null, runnersUp: a.runnersUp.map((r) => ({ name: r.name, score: Math.round(r.score) })) } : null;
  return { school: pick(h.school), teacher: pick(h.teacher), student: pick(h.student) };
};

async function postHandler(req: NextRequest) {
  try {
    const ctx = await editor(req);
    if ("response" in ctx) return ctx.response;
    const body = await req.json().catch(() => ({}));
    const draft = normalizeRules(body.rules);
    const problems = rulesProblems(draft);
    if (problems.length) return NextResponse.json({ success: false, message: problems.join(" ") }, { status: 400 });
    const week = await lastWeek();
    const all = (await School.find({ isActive: { $ne: false } }).select("_id").lean()).map((s) => s._id as Types.ObjectId);
    const ids: Types.ObjectId[] = [];
    for (const id of all) if ((await schoolFeatureLevels(String(id))).stars !== "off") ids.push(id);
    const [actual, preview] = await Promise.all([
      weekHighlights("network", ids, null, week, await rulesFor(week.start)),
      weekHighlights("network", ids, null, week, draft),
    ]);
    return NextResponse.json({ success: true, week: { label: week.label, start: week.start }, actual: summary(actual), preview: summary(preview), descriptions: describeRules(draft) });
  } catch (error) {
    console.error("[Stars rules preview error]", error);
    return NextResponse.json({ success: false, message: "Couldn't preview the rules" }, { status: 500 });
  }
}

export const PUT = withAudit(putHandler);
export const POST = postHandler;
