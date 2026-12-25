import { type NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { withAudit } from "@/app/server/lib/audit";
import { markActivityLogged } from "@/app/server/lib/auditContext";
import ActivityLog from "@/app/server/models/ActivityLog";
import WhatsAppMessage from "@/app/server/models/WhatsAppMessage";
import WhatsAppState from "@/app/server/models/WhatsAppState";
import WhatsAppTemplate from "@/app/server/models/WhatsAppTemplate";
import { whatsappConfig } from "@/app/server/lib/whatsapp/config";
import { enqueue, getProvider, getState, processQueue } from "@/app/server/lib/whatsapp/queue";
import { maskPhone, normalizePhone } from "@/utils/phone";
import { onTestList } from "@/utils/whatsappDelivery";

const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });

async function adminOnly(req: NextRequest) {
  const auth = await authenticateRequest(req);
  if ("response" in auth) return { response: auth.response };
  if (auth.user.role !== "admin") return { response: fail("Only platform admins can manage WhatsApp", 403) };
  return { user: auth.user };
}

/** GET /api/whatsapp/admin: connection set-up (never the secrets themselves), queue and templates. */
export async function GET(req: NextRequest) {
  try {
    const a = await adminOnly(req);
    if ("response" in a) return a.response;
    const cfg = whatsappConfig();
    const since = new Date(Date.now() - 30 * 86_400_000);
    const [state, counts, templates] = await Promise.all([
      getState(),
      WhatsAppMessage.aggregate<{ _id: string; n: number }>([{ $match: { createdAt: { $gte: since } } }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
      WhatsAppTemplate.find().sort({ name: 1 }).select("name language status category paused pausedReason lastEventAt").lean(),
    ]);
    return NextResponse.json({
      success: true,
      config: {
        graphVersion: cfg.graphVersion,
        phoneNumberId: cfg.phoneNumberId,
        businessAccountId: cfg.businessAccountId,
        hasAccessToken: cfg.hasAccessToken,
        hasAppSecret: cfg.hasAppSecret,
        hasVerifyToken: cfg.hasVerifyToken,
        hasCronSecret: !!process.env.CRON_SECRET,
        provider: cfg.provider,
        mode: cfg.mode,
        liveRequestedOutsideProduction: cfg.liveRequestedOutsideProduction,
        testNumbers: cfg.testNumbers.map(maskPhone),
        testTemplate: cfg.testTemplate,
        dailyRecipientLimit: cfg.dailyRecipientLimit,
      },
      state: {
        emergencyStop: !!state.emergencyStop,
        authError: state.authError?.message ? { message: state.authError.message, at: state.authError.at } : null,
        lastRunAt: state.lastRunAt || null,
        lastRun: state.lastRun || null,
      },
      counts: Object.fromEntries(counts.map((c) => [c._id, c.n])),
      templates,
    });
  } catch (error) {
    console.error("[WhatsApp admin GET]", (error as Error)?.message);
    return fail("The WhatsApp status couldn't be loaded", 500);
  }
}

/**
 * POST /api/whatsapp/admin
 *   { action: "check" }               asks Meta whether the token and number work
 *   { action: "test", phone }         sends the test template, only to an approved test number
 */
async function postHandler(req: NextRequest) {
  try {
    const a = await adminOnly(req);
    if ("response" in a) return a.response;
    const user = a.user;
    const body = (await req.json().catch(() => ({}))) as { action?: string; phone?: string };
    const cfg = whatsappConfig();

    if (body.action === "check") {
      const r = await getProvider(cfg).checkConnection();
      if (r.ok) await WhatsAppState.updateOne({ key: "global" }, { $unset: { authError: "" } });
      else if ("kind" in r && (r.kind === "auth" || r.kind === "config")) await WhatsAppState.updateOne({ key: "global" }, { $set: { authError: { message: r.message, at: new Date() } } }, { upsert: true });
      return NextResponse.json({ success: true, connection: r });
    }

    if (body.action === "test") {
      const p = normalizePhone(body.phone || "");
      if (p.status !== "valid" || !p.e164) return fail(p.issue ? `Check the number: ${p.issue}.` : "Enter a phone number.", 400);
      if (!onTestList(p.e164, cfg.testNumbers)) {
        return fail("That number isn't on the approved test list (WHATSAPP_TEST_NUMBERS). Test messages only go to approved numbers.", 400);
      }
      const recent = await WhatsAppMessage.countDocuments({ kind: "test", createdBy: user._id, createdAt: { $gte: new Date(Date.now() - 20_000) } });
      if (recent) return fail("Please wait a few seconds between test messages.", 429);

      const { message } = await enqueue({ kind: "test", dedupeKey: `test:${String(user._id)}:${Date.now()}`, phone: p.e164, template: cfg.testTemplate, createdBy: user._id });
      const run = await processQueue({ onlyId: String(message._id), limit: 1 });
      const after = await WhatsAppMessage.findById(message._id).select("status skipReason lastError waMessageId").lean<{ status: string; skipReason?: string; lastError?: { message?: string } } | null>();

      await ActivityLog.create({
        user: user._id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        userRole: user.role,
        action: "send",
        entityType: "whatsapp-test",
        entityId: String(message._id),
        entityName: maskPhone(p.e164),
        description: `WhatsApp test message to ${maskPhone(p.e164)}: ${after?.status || "queued"}`,
      });
      markActivityLogged();

      const status = after?.status || "queued";
      const reason = after?.lastError?.message || after?.skipReason || run.stoppedBy || "";
      return NextResponse.json({ success: true, status, reason, sent: ["sent", "delivered", "read"].includes(status) });
    }

    return fail("Unknown action", 400);
  } catch (error) {
    console.error("[WhatsApp admin POST]", (error as Error)?.message);
    return fail("That didn't work. Please try again.", 500);
  }
}

export const POST = withAudit(postHandler);
