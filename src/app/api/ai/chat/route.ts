import type { NextRequest } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { buildAiScope } from "@/app/server/ai/scope";
import { buildWelcome } from "@/app/server/ai/prompt";
import { availableTools, runChat, sanitizeHistory } from "@/app/server/ai/chat";
import { teachingOptions } from "@/app/server/ai/teaching/teachingAccess";
import type { AiScope } from "@/app/server/ai/scope";

/** The user's classes and subjects for the teaching assistant, when it is available to them. */
async function teachingFor(scope: AiScope) {
  return availableTools(scope).some((t) => t.name === "get_class_performance") ? teachingOptions(scope) : [];
}

/** Class, subject and topic chosen in the chat: kept only if this user may see that class and subject. */
async function selectedContext(scope: AiScope, raw: unknown): Promise<AiScope["selected"]> {
  if (!raw || typeof raw !== "object") return undefined;
  const { classId, subjectId, topic } = raw as Record<string, unknown>;
  const cleanTopic = typeof topic === "string" ? topic.replace(/[\r\n]+/g, " ").trim().slice(0, 60) : "";
  const options = await teachingFor(scope);
  const cls = typeof classId === "string" ? options.find((o) => o.classId === classId) : undefined;
  const subject = cls && typeof subjectId === "string" ? cls.subjects.find((x) => x.id === subjectId) : undefined;
  if (!cls && !cleanTopic) return undefined;
  return {
    ...(cls ? { classId: cls.classId, className: cls.className } : {}),
    ...(subject ? { subjectId: subject.id, subjectName: subject.name } : {}),
    ...(cleanTopic ? { topic: cleanTopic } : {}),
  };
}

const json = (body: unknown, status = 200) => Response.json(body, { status });

function textResponse(text: string, headers: Record<string, string> = {}) {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(text));
      controller.close();
    },
  });
  return new Response(stream, { headers: { "Content-Type": "text/plain; charset=utf-8", ...headers } });
}

/**
 * GET /api/ai/chat?activeSchoolId=
 * Greeting and suggested questions for the signed-in user.
 */
export async function GET(req: NextRequest) {
  const auth = await authenticateRequest(req);
  if ("response" in auth) return auth.response;
  const scope = await buildAiScope(auth.user, req.nextUrl.searchParams.get("activeSchoolId"));
  const teaching = await teachingFor(scope);
  return json({
    success: true,
    role: scope.role,
    roleLabel: scope.roleLabel,
    school: scope.activeSchool?.name || null,
    ...buildWelcome(scope, teaching),
    // For the chat's class / subject selectors: only what this user may see
    teaching: teaching.map((o) => ({ classId: o.classId, className: o.className, subjects: o.subjects })),
  });
}

/**
 * POST /api/ai/chat
 * Body: { messages: [{ role: "user" | "assistant", content }], activeSchoolId?, context?: { classId?, subjectId?, topic? } }
 * Returns the assistant's reply as text. The model looks up data through
 * tools filtered to what the signed-in user may see. When the reply used class performance
 * data, the X-KC-Data-Basis header lists what it was drawn from (URI-encoded JSON).
 */
export async function POST(req: NextRequest) {
  const auth = await authenticateRequest(req);
  if ("response" in auth) return auth.response;

  if (!process.env.GROQ_API_KEY) {
    console.error("[AI] GROQ_API_KEY is not configured");
    return json({ error: "The AI assistant is not configured." }, 503);
  }

  let body: { messages?: unknown; activeSchoolId?: string; context?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid request body." }, 400);
  }

  const history = sanitizeHistory(body.messages);
  if (!history.length || history[history.length - 1].role !== "user") {
    return json({ error: "Send at least one user message." }, 400);
  }

  try {
    const scope = await buildAiScope(auth.user, body.activeSchoolId);
    scope.selected = await selectedContext(scope, body.context);
    const reply = await runChat(scope, history);
    const basis = scope.dataBasis.length ? { "X-KC-Data-Basis": encodeURIComponent(JSON.stringify(scope.dataBasis.slice(-3))) } : undefined;
    return textResponse(reply, basis);
  } catch (error) {
    console.error("[AI] chat error:", error?.message || error);
    return json({ error: "The AI assistant is unavailable right now. Please try again shortly." }, 502);
  }
}
