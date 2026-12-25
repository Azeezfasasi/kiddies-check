import { after, type NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { connectDB } from "@/utils/db";
import { verifySignature } from "@/utils/whatsappDelivery";
import { processEvent, saveEvent } from "@/app/server/lib/whatsapp/webhook";

export const dynamic = "force-dynamic";

/**
 * Meta's WhatsApp webhook. No sign-in: Meta proves itself with the verify token (set-up) and the
 * X-Hub-Signature-256 signature (every event). There is no middleware in this app, so nothing else
 * stands in front of this route.
 */

const same = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** GET: Meta's set-up check. Answers with the challenge, as plain text, when the token matches. */
export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const expected = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
  if (!expected) return new NextResponse("Webhook verify token isn't set on the server", { status: 503 });
  if (p.get("hub.mode") === "subscribe" && same(p.get("hub.verify_token") || "", expected)) {
    return new NextResponse(p.get("hub.challenge") || "", { status: 200, headers: { "Content-Type": "text/plain" } });
  }
  return new NextResponse("Forbidden", { status: 403 });
}

/** POST: an event from Meta. Checked, saved, answered at once; processed just after. */
export async function POST(req: NextRequest) {
  const raw = await req.text();
  if (!process.env.META_APP_SECRET) {
    console.error("[WhatsApp webhook] META_APP_SECRET isn't set, so events can't be checked");
    return new NextResponse("Not configured", { status: 503 });
  }
  if (!verifySignature(raw, req.headers.get("x-hub-signature-256"), process.env.META_APP_SECRET)) {
    return new NextResponse("Invalid signature", { status: 401 });
  }
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return new NextResponse("Bad request", { status: 400 });
  }
  try {
    await connectDB();
    const id = await saveEvent(raw, payload);
    // A repeated delivery of the same event: already saved, nothing more to do
    if (id) after(() => processEvent(id));
    return new NextResponse("EVENT_RECEIVED", { status: 200 });
  } catch (error) {
    // Not saved: a non-200 makes Meta send it again later
    console.error("[WhatsApp webhook save]", (error as Error)?.message);
    return new NextResponse("Try again", { status: 500 });
  }
}
