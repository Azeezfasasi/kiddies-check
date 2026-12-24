import { type NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { withAudit } from "@/app/server/lib/audit";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/utils/db";
import { canAccessSchool } from "@/app/server/lib/schoolAccess";
import { featureGateFor } from "@/app/server/lib/schoolFeatures";
import QuestionBankItem from "@/app/server/models/QuestionBankItem";
import { type ItemDoc, presentItems, readQuestion } from "@/app/server/lib/questionBankView";
import { theoryGate } from "@/app/server/lib/examQuestionInput";
import { ensureBankBackfilled, isDifficulty, QuestionBankError } from "@/app/server/lib/questionBank";
import { registerTopicNames } from "@/app/server/lib/topics";

const isId = (v: unknown): v is string => typeof v === "string" && mongoose.isValidObjectId(v);
const fail = (error: unknown) => {
  if (error instanceof QuestionBankError) return NextResponse.json({ success: false, message: error.message }, { status: error.status });
  console.error("[Question bank error]", error);
  return NextResponse.json({ success: false, message: "Couldn't load or save the question bank. Please try again." }, { status: 500 });
};

async function context(req: NextRequest, schoolId: unknown, level: "view" | "edit") {
  const auth = await authenticateRequest(req);
  if ("response" in auth) return { response: auth.response };
  if (!isId(schoolId)) return { response: NextResponse.json({ success: false, message: "schoolId is required" }, { status: 400 }) };
  await connectDB();
  if (!(await canAccessSchool(auth.user, schoolId, level))) {
    return { response: NextResponse.json({ success: false, message: "Only staff of this school can use its question bank" }, { status: 403 }) };
  }
  const locked = await featureGateFor(req, auth.user, schoolId, "cbt");
  if (locked) return { response: locked };
  return { user: auth.user, schoolId };
}

// GET /api/question-bank?schoolId=&q=&subjectId=&classId=&term=&academicYear=&difficulty=&topic=&mine=1&from=&to=&archived=1&page=&limit=
export async function GET(req: NextRequest) {
  try {
    const p = req.nextUrl.searchParams;
    const ctx = await context(req, p.get("schoolId"), "view");
    if ("response" in ctx) return ctx.response;
    // The first visit loads every question from the school's earlier exams
    await ensureBankBackfilled(ctx.schoolId);

    const filter: Record<string, unknown> = { school: ctx.schoolId, archived: p.get("archived") === "1" };
    const q = (p.get("q") || "").trim().slice(0, 100);
    if (q) {
      const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      filter.$or = [{ text: rx }, { "options.text": rx }, { topics: rx }];
    }
    if (isId(p.get("subjectId"))) filter.subject = p.get("subjectId");
    if (isId(p.get("classId"))) filter.class = p.get("classId");
    if (p.get("term")) filter.term = p.get("term");
    if (p.get("academicYear")) filter.academicYear = p.get("academicYear");
    if (isDifficulty(p.get("difficulty"))) filter.difficulty = p.get("difficulty");
    if (p.get("difficulty") === "none") filter.difficulty = null;
    if (p.get("topic")) filter.topics = p.get("topic");
    if (p.get("mine") === "1") filter.createdBy = ctx.user._id;
    // kind=theory: theory questions only; kind=objective: everything else
    if (p.get("kind") === "theory") filter.type = "theory";
    if (p.get("kind") === "objective") filter.type = { $ne: "theory" };
    const range: Record<string, Date> = {};
    if (p.get("from") && !Number.isNaN(Date.parse(p.get("from")!))) range.$gte = new Date(`${p.get("from")}T00:00:00`);
    if (p.get("to") && !Number.isNaN(Date.parse(p.get("to")!))) range.$lte = new Date(`${p.get("to")}T23:59:59`);
    if (Object.keys(range).length) filter.createdAt = range;
    const exclude = (p.get("exclude") || "").split(",").filter(isId);
    if (exclude.length) filter._id = { $nin: exclude };

    const limit = Math.min(Math.max(Number(p.get("limit")) || 20, 1), 50);
    const page = Math.max(Number(p.get("page")) || 1, 1);
    const sort: Record<string, 1 | -1> = p.get("sort") === "oldest" ? { createdAt: 1 } : p.get("sort") === "most-used" ? { usedIn: -1, createdAt: -1 } : { createdAt: -1 };

    const base = { school: new mongoose.Types.ObjectId(ctx.schoolId), archived: false };
    const [items, total, topics, years, terms, archivedCount] = await Promise.all([
      QuestionBankItem.find(filter).sort(sort).skip((page - 1) * limit).limit(limit).lean<ItemDoc[]>(),
      QuestionBankItem.countDocuments(filter),
      QuestionBankItem.aggregate<{ _id: string; n: number }>([{ $match: base }, { $unwind: "$topics" }, { $group: { _id: "$topics", n: { $sum: 1 } } }, { $sort: { n: -1, _id: 1 } }, { $limit: 60 }]),
      QuestionBankItem.distinct("academicYear", base),
      QuestionBankItem.distinct("term", base),
      QuestionBankItem.countDocuments({ school: ctx.schoolId, archived: true }),
    ]);

    return NextResponse.json({
      success: true,
      items: await presentItems(items, ctx.user),
      total,
      page,
      pages: Math.max(1, Math.ceil(total / limit)),
      facets: {
        topics: topics.map((t) => ({ name: t._id, count: t.n })),
        academicYears: (years as string[]).filter(Boolean).sort().reverse(),
        terms: (terms as string[]).filter(Boolean).sort(),
        archived: archivedCount,
      },
    });
  } catch (error) {
    return fail(error);
  }
}

// POST /api/question-bank  { schoolId, subjectId, classId?, term?, academicYear?, text, imageUrl?, imagePublicId?, type, options, marks, difficulty?, topics? }
async function postHandler(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const ctx = await context(req, body.schoolId, "edit");
    if ("response" in ctx) return ctx.response;
    const item = await readQuestion(body, ctx.schoolId);
    const theoryLocked = await theoryGate(ctx.user, ctx.schoolId, [item]);
    if (theoryLocked) return theoryLocked;
    const existing = await QuestionBankItem.findOne({ school: ctx.schoolId, fingerprint: item.fingerprint }).select("archived").lean<{ archived?: boolean } | null>();
    if (existing) {
      throw new QuestionBankError(
        existing.archived ? "This question is already in the bank (archived). Restore it from the Archived list instead." : "This question is already in the bank.",
        409
      );
    }
    const created = await QuestionBankItem.create({ ...item, school: ctx.schoolId, createdBy: ctx.user._id, updatedBy: ctx.user._id });
    await registerTopicNames(ctx.schoolId, created.subject, created.topics, ctx.user._id as never).catch((e) => console.error("[Topic list sync error]", e));
    const [shown] = await presentItems([created.toObject()], ctx.user);
    return NextResponse.json({ success: true, item: shown }, { status: 201 });
  } catch (error) {
    return fail(error);
  }
}

export const POST = withAudit(postHandler);
