import { type NextRequest, NextResponse } from "next/server";
import { withAudit } from "@/app/server/lib/audit";
import { canManageTopics, topicContext, topicFail } from "@/app/server/lib/topicAccess";
import { findOrCreateTopic, isId, listTopics, subjectOfSchool, topicUsage, viewOf } from "@/app/server/lib/topics";
import Class from "@/app/server/models/Class";

// GET /api/topics?schoolId=&subjectId=&classId=&q=&archived=1&usage=1&limit=
// The school's topics for a subject (or all subjects), for the picker and the leaders' list.
export async function GET(req: NextRequest) {
  try {
    const p = req.nextUrl.searchParams;
    const ctx = await topicContext(req, p.get("schoolId"), "view");
    if ("response" in ctx) return ctx.response;
    const subjectId = p.get("subjectId");
    const classId = p.get("classId");
    if ((subjectId && !isId(subjectId)) || (classId && !isId(classId))) {
      return NextResponse.json({ success: false, message: "Unknown subject or class" }, { status: 400 });
    }
    const topics = await listTopics({
      schoolId: ctx.schoolId,
      subjectId,
      classId,
      q: p.get("q") || "",
      archived: p.get("archived") === "1",
      limit: Number(p.get("limit")) || (subjectId ? 200 : 500),
    });
    // Usage counts are for school leaders deciding what to merge or archive
    const usage = p.get("usage") === "1" && canManageTopics(ctx.user.role) ? await topicUsage(ctx.schoolId, topics) : null;
    return NextResponse.json({
      success: true,
      topics: usage ? topics.map((t) => ({ ...t, usage: usage.get(t._id) })) : topics,
      canManage: canManageTopics(ctx.user.role),
    });
  } catch (error) {
    return topicFail(error);
  }
}

// POST /api/topics  { schoolId, subjectId, name, classIds? }
// Adds a topic, or returns the existing one when the name only differs in capitals or spaces.
async function postHandler(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const ctx = await topicContext(req, body?.schoolId, "edit");
    if ("response" in ctx) return ctx.response;
    const subject = await subjectOfSchool(ctx.schoolId, body?.subjectId);
    if (!subject) return NextResponse.json({ success: false, message: "Choose a subject at this school" }, { status: 400 });

    const wanted = Array.isArray(body?.classIds) ? body.classIds.filter(isId).slice(0, 50) : [];
    const classIds = wanted.length ? (await Class.find({ _id: { $in: wanted }, school: ctx.schoolId }).distinct("_id")).map(String) : [];
    const { topic, existed } = await findOrCreateTopic({ schoolId: ctx.schoolId, subjectId: subject._id, name: body?.name, classIds, userId: ctx.user._id as never });
    if (existed && topic.archived) {
      return NextResponse.json(
        { success: false, message: `"${topic.name}" was archived by your school leader. Ask them to restore it, or choose another topic.`, topic: viewOf(topic) },
        { status: 409 }
      );
    }
    return NextResponse.json({ success: true, existed, topic: viewOf(topic) }, { status: existed ? 200 : 201 });
  } catch (error) {
    return topicFail(error);
  }
}

export const POST = withAudit(postHandler);
