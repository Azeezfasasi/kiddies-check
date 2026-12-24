import { type NextRequest, NextResponse } from "next/server";
import { withAudit } from "@/app/server/lib/audit";
import { canManageTopics, topicContext, topicFail } from "@/app/server/lib/topicAccess";
import { isId, mergeTopics, renameTopic, setTopicArchived, setTopicClasses } from "@/app/server/lib/topics";
import Class from "@/app/server/models/Class";

// PATCH /api/topics/:id  { schoolId, name? | archived? | classIds? | mergeInto? }
// School leaders (and admins) rename, archive/restore, limit to classes, or merge a topic.
async function patchHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const ctx = await topicContext(req, body?.schoolId, "edit");
    if ("response" in ctx) return ctx.response;
    if (!canManageTopics(ctx.user.role)) {
      return NextResponse.json({ success: false, message: "Only school leaders can rename, merge or archive topics" }, { status: 403 });
    }
    const userId = String(ctx.user._id);

    if (body?.mergeInto !== undefined) {
      const out = await mergeTopics(ctx.schoolId, id, body.mergeInto, userId);
      return NextResponse.json({ success: true, message: `Merged into "${out.topic.name}"`, ...out });
    }
    if (typeof body?.name === "string") {
      const out = await renameTopic(ctx.schoolId, id, body.name, userId);
      return NextResponse.json({ success: true, message: "Topic renamed", ...out });
    }
    if (typeof body?.archived === "boolean") {
      const topic = await setTopicArchived(ctx.schoolId, id, body.archived, userId);
      return NextResponse.json({ success: true, message: body.archived ? "Topic archived" : "Topic restored", topic });
    }
    if (Array.isArray(body?.classIds)) {
      const wanted = body.classIds.filter(isId).slice(0, 50);
      const classIds = wanted.length ? (await Class.find({ _id: { $in: wanted }, school: ctx.schoolId }).distinct("_id")).map(String) : [];
      const topic = await setTopicClasses(ctx.schoolId, id, classIds, userId);
      return NextResponse.json({ success: true, message: "Classes updated", topic });
    }
    return NextResponse.json({ success: false, message: "Nothing to change" }, { status: 400 });
  } catch (error) {
    return topicFail(error);
  }
}

export const PATCH = withAudit(patchHandler);
