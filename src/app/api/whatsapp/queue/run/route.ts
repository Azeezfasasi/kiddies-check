import { type NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { connectDB } from "@/utils/db";
import { processQueue } from "@/app/server/lib/whatsapp/queue";
import { planFeeReminders } from "@/app/server/lib/whatsapp/fees";
import { runPushQueue } from "@/app/server/lib/push/run";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * GET or POST /api/whatsapp/queue/run: sends the WhatsApp messages that are due.
 * Also plans the day's fee reminders (once per school per day, from 7am Lagos time), and runs the
 * phone notification queue (absence alerts after their 15 minutes, retries, ones held until 7am).
 * Called every 5 minutes by cron-job.org with the header `Authorization: Bearer <CRON_SECRET>`.
 * Refused without it.
 */
async function run(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const given = Buffer.from(req.headers.get("authorization") || "");
  const want = Buffer.from(`Bearer ${secret}`);
  if (!secret || given.length !== want.length || !timingSafeEqual(given, want)) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }
  try {
    await connectDB();
    const fees = await planFeeReminders({ timeBudgetMs: 10_000 }).catch((error) => {
      console.error("[WhatsApp fee reminders]", (error as Error)?.message);
      return { error: "Fee reminders couldn't be planned" };
    });
    const result = await processQueue({ limit: 60, timeBudgetMs: 25_000 }).catch((error) => {
      console.error("[WhatsApp queue]", (error as Error)?.message);
      return { error: "The WhatsApp queue couldn't run" };
    });
    // Phone notifications run on their own: a WhatsApp problem never holds them up
    const push = await runPushQueue({ timeBudgetMs: 15_000 });
    return NextResponse.json({ success: true, ...result, fees, push });
  } catch (error) {
    console.error("[WhatsApp queue run]", (error as Error)?.message);
    return NextResponse.json({ success: false, message: "The WhatsApp queue couldn't run" }, { status: 500 });
  }
}

export const GET = run;
export const POST = run;
