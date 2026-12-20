import { type NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/utils/db";
import SchoolMessageRecipient from "@/app/server/models/SchoolMessageRecipient";
import { inboxFilter, sendDueMessagesIfAny } from "@/app/server/lib/inboxFilter";

export const maxDuration = 60;

// Set KC_TIMING_LOGS=1 in Vercel's environment variables to log how long each step takes (wall
// time and CPU time, in ms) as one "[unread-count timing]" line per request. Remove the variable to stop.
const TIMING = process.env.KC_TIMING_LOGS === "1";
let warm = false; // false on a new server instance's first request (a cold start)

function stepTimer() {
  const steps: Record<string, { ms: number; cpuMs: number }> = {};
  let wall = performance.now();
  let cpu = process.cpuUsage();
  return {
    mark(name: string) {
      if (!TIMING) return;
      const nowCpu = process.cpuUsage(cpu);
      steps[name] = { ms: Math.round(performance.now() - wall), cpuMs: Math.round((nowCpu.user + nowCpu.system) / 1000) };
      wall = performance.now();
      cpu = process.cpuUsage();
    },
    log(extra: Record<string, unknown>) {
      if (!TIMING) return;
      const total = Object.values(steps).reduce((t, s) => ({ ms: t.ms + s.ms, cpuMs: t.cpuMs + s.cpuMs }), { ms: 0, cpuMs: 0 });
      console.log("[unread-count timing]", JSON.stringify({ ...extra, coldStart: !warm, total, steps }));
    },
  };
}

// GET /api/messages/unread-count — just the number for the menu badge (uses the { user, readAt } index)
export async function GET(req: NextRequest) {
  const t = stepTimer();
  try {
    await connectDB();
    t.mark("dbConnect");
    const auth = await authenticateRequest(req);
    t.mark("authAndUserLookup");
    if ("response" in auth) return auth.response;

    await sendDueMessagesIfAny(2);
    t.mark("scheduledDueCheck");
    // Only unread entries matter here, so only their schools are checked for messaging being off
    const filter = await inboxFilter(auth.user, { readAt: null });
    t.mark("inboxFilter");
    const unreadCount = await SchoolMessageRecipient.countDocuments({ ...filter, readAt: null });
    t.mark("count");
    t.log({ unreadCount });
    return NextResponse.json({ success: true, unreadCount });
  } catch (error) {
    console.error("[Unread count error]", error);
    return NextResponse.json({ success: false, message: "Couldn't count unread messages" }, { status: 500 });
  } finally {
    warm = true;
  }
}
