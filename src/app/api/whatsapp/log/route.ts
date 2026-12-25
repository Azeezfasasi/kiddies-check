import { type NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { featureGate } from "@/app/server/lib/schoolFeatures";
import { canActOnSchool, canManageMembers } from "@/app/server/lib/schoolMembers";
import WhatsAppMessage from "@/app/server/models/WhatsAppMessage";
import "@/app/server/models/User";
import "@/app/server/models/School";
import "@/app/server/models/Student";
import { maskPhone } from "@/utils/phone";
import { hasAllSchoolAccess } from "@/utils/roles";
import { MESSAGE_STATUSES } from "@/utils/whatsappDelivery";

const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });
const PAGE = 20;
const PROBLEMS = ["failed", "unknown", "skipped", "cancelled"];

type Row = {
  _id: unknown;
  kind: string;
  status: string;
  phone: string;
  skipReason?: string;
  lastError?: { message?: string; code?: number };
  attempts?: number;
  createdAt: Date;
  nextAttemptAt?: Date;
  sentAt?: Date;
  deliveredAt?: Date;
  readAt?: Date;
  failedAt?: Date;
  parent?: { firstName?: string; lastName?: string } | null;
  school?: { name?: string } | null;
  students?: { firstName?: string }[];
  related?: { kind?: string };
  combinedInto?: unknown;
};

/**
 * GET /api/whatsapp/log?schoolId&status&kind&page: the school's WhatsApp delivery log.
 * Platform admins can pass all=1 for every school. Phone numbers are always masked.
 */
export async function GET(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const user = auth.user;
    const q = req.nextUrl.searchParams;
    const all = q.get("all") === "1";
    const filter: Record<string, unknown> = {};

    if (all) {
      if (user.role !== "admin") return fail("Only platform admins can see every school's WhatsApp log", 403);
    } else {
      const schoolId = q.get("schoolId");
      if (!schoolId || !mongoose.isValidObjectId(schoolId)) return fail("Choose a school first", 400);
      if (!(canManageMembers(user.role) || hasAllSchoolAccess(user.role)) || !(await canActOnSchool(user, schoolId))) {
        return fail("Only school leaders can see the WhatsApp delivery log", 403);
      }
      const locked = await featureGate(user, schoolId, "whatsapp-alerts", "read");
      if (locked) return locked;
      filter.school = new mongoose.Types.ObjectId(schoolId);
    }

    const status = q.get("status");
    if (status === "problems") filter.status = { $in: PROBLEMS };
    else if (status && (MESSAGE_STATUSES as readonly string[]).includes(status)) filter.status = status;
    const kind = q.get("kind");
    if (kind && ["absence", "fees", "results", "cbt", "test"].includes(kind)) filter.kind = kind;
    // Admin test messages belong to no school: only platform admins see them
    if (!all) filter.kind = filter.kind && filter.kind !== "test" ? filter.kind : { $ne: "test" };

    const page = Math.max(1, Math.min(500, Number(q.get("page")) || 1));
    const [rows, total] = await Promise.all([
      WhatsAppMessage.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * PAGE)
        .limit(PAGE)
        .select("kind status phone skipReason lastError attempts createdAt nextAttemptAt sentAt deliveredAt readAt failedAt parent school students related combinedInto")
        .populate("parent", "firstName lastName")
        .populate("school", "name")
        .populate("students", "firstName")
        .lean<Row[]>(),
      WhatsAppMessage.countDocuments(filter),
    ]);

    return NextResponse.json({
      success: true,
      page,
      pageSize: PAGE,
      total,
      rows: rows.map((r) => ({
        id: String(r._id),
        kind: r.kind,
        correction: r.related?.kind === "absence-correction",
        children: (r.students || []).map((s) => s?.firstName).filter(Boolean),
        status: r.status,
        phone: maskPhone(r.phone),
        parentName: r.parent ? `${r.parent.firstName || ""} ${r.parent.lastName || ""}`.trim() : r.kind === "test" ? "Test message" : "",
        schoolName: all ? r.school?.name || "" : undefined,
        reason: r.status === "failed" || r.status === "unknown" ? r.lastError?.message || "" : r.skipReason || (r.status === "queued" && r.lastError?.message ? `Retrying: ${r.lastError.message}` : ""),
        attempts: r.attempts || 0,
        createdAt: r.createdAt,
        nextAttemptAt: r.status === "queued" ? r.nextAttemptAt : null,
        sentAt: r.sentAt || null,
        deliveredAt: r.deliveredAt || null,
        readAt: r.readAt || null,
      })),
    });
  } catch (error) {
    console.error("[WhatsApp log error]", (error as Error)?.message);
    return fail("The WhatsApp delivery log couldn't be loaded", 500);
  }
}
