import { type NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { processQueue } from "@/app/server/lib/whatsapp/queue";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * GET or POST /api/whatsapp/queue/run: sends the WhatsApp messages that are due.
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
    const result = await processQueue({ limit: 60, timeBudgetMs: 45_000 });
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    console.error("[WhatsApp queue run]", (error as Error)?.message);
    return NextResponse.json({ success: false, message: "The WhatsApp queue couldn't run" }, { status: 500 });
  }
}

export const GET = run;
export const POST = run;
