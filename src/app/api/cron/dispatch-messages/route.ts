import { type NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/utils/db";
import { dispatchDueMessages } from "@/app/server/lib/schoolMessaging";
import { announceAllStars } from "@/app/server/lib/weeklyStars";
import { processQueue } from "@/app/server/lib/whatsapp/queue";
import { planFeeReminders } from "@/app/server/lib/whatsapp/fees";
import { runPushQueue } from "@/app/server/lib/push/run";

export const maxDuration = 60;

/**
 * GET /api/cron/dispatch-messages — sends scheduled school messages that are due, and on
 * Mondays announces each school's teacher and student of the week.
 * Called by Vercel Cron (which sends `Authorization: Bearer $CRON_SECRET`) or an external
 * pinger such as cron-job.org with the same header. Refused without the secret.
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }
  try {
    await connectDB();
    const result = await dispatchDueMessages(20);
    // Mondays (Tuesday as catch-up): tell last week's teacher and student of the week
    const stars = await announceAllStars().catch((error) => ({ error: error.message }));
    // Backstop for WhatsApp alerts (cron-job.org normally runs the queue every 5 minutes)
    const fees = await planFeeReminders({ timeBudgetMs: 8_000 }).catch((error) => ({ error: error.message }));
    const whatsapp = await processQueue({ limit: 40, timeBudgetMs: 15_000 }).catch((error) => ({ error: error.message }));
    const push = await runPushQueue({ timeBudgetMs: 8_000 });
    return NextResponse.json({ success: true, ...result, stars, whatsapp, fees, push });
  } catch (error) {
    console.error("[Cron dispatch-messages error]", error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}
