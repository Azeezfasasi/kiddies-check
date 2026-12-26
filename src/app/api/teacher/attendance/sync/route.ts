import { after, type NextRequest } from "next/server";
import { withAudit } from "@/app/server/lib/audit";
import { markActivityLogged } from "@/app/server/lib/auditContext";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { featureGateFor } from "@/app/server/lib/schoolFeatures";
import { ATTENDANCE_STATUSES, canMarkAttendance, cleanMarkedAt, emailParent, isValidId, saveMark, type MarkInput } from "@/app/server/lib/attendanceMarking";
import ActivityLog from "@/app/server/models/ActivityLog";
import School from "@/app/server/models/School";
import Student from "@/app/server/models/Student";
import type { PopulatedUser } from "@/types/populated";

export const maxDuration = 60;

/** Marks per request: a class or two, small enough for a weak connection. */
const MAX_MARKS = 100;

type IncomingMark = { id?: unknown; studentId?: unknown; date?: unknown; status?: unknown; markedVia?: unknown; markedAt?: unknown };
type Result = { id: string; result: "saved" | "unchanged" | "kept-newer" | "rejected"; message?: string; status?: string; correctionAvailable?: boolean };

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * POST /api/teacher/attendance/sync { schoolId, marks: [{ id, studentId, date, status, markedVia, markedAt }] }
 *
 * Attendance marked on a phone without signal, sent in one go when the signal comes back. Same
 * rules as marking one child: who may mark, School Features, newest mark wins, repeats are
 * harmless. Each mark gets its own result, so the phone knows which ones it can forget:
 *   saved / unchanged / kept-newer → done;  rejected → won't ever work (shown to the teacher).
 * Parents are emailed (after the response) only for today's marks.
 */
async function postHandler(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const user = auth.user;
    const body = (await req.json().catch(() => ({}))) as { schoolId?: unknown; marks?: unknown };
    const schoolId = body.schoolId;
    if (!isValidId(schoolId)) return json({ error: "Choose a school first" }, 400);
    if (!Array.isArray(body.marks) || !body.marks.length) return json({ error: "No marks to send" }, 400);
    if (body.marks.length > MAX_MARKS) return json({ error: `Send at most ${MAX_MARKS} marks at a time` }, 400);
    if (!(await canMarkAttendance(user, schoolId))) return json({ error: "You can't mark attendance at this school" }, 403);
    const locked = await featureGateFor(req, user, schoolId, "student-attendance");
    if (locked) return locked;

    const marks = body.marks as IncomingMark[];
    const studentIds = [...new Set(marks.map((m) => m.studentId).filter(isValidId))];
    const students = await Student.find({ _id: { $in: studentIds }, school: schoolId })
      .select("firstName lastName picture parent")
      .populate<{ parent: PopulatedUser | null }>("parent", "firstName email")
      .lean();
    const studentById = new Map(students.map((s) => [String(s._id), s]));

    const results: Result[] = [];
    const toEmail: MarkInput[] = [];
    const logs: Record<string, unknown>[] = [];
    // In the order they were made, so the newest mark for a child is applied last
    const ordered = marks.map((m, i) => ({ m, i, at: cleanMarkedAt(m.markedAt) })).sort((a, b) => (a.at?.getTime() || 0) - (b.at?.getTime() || 0) || a.i - b.i);
    for (const { m, at } of ordered) {
      const id = String(m.id || "").slice(0, 64);
      const reject = (message: string) => results.push({ id, result: "rejected", message });
      if (!id) continue;
      if (!at) {
        reject("Marked more than 60 days ago");
        continue;
      }
      if (typeof m.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(m.date)) {
        reject("The date is missing");
        continue;
      }
      if (!(ATTENDANCE_STATUSES as readonly string[]).includes(String(m.status))) {
        reject("Status must be present, absent or late");
        continue;
      }
      const student = studentById.get(String(m.studentId));
      if (!student) {
        reject("This student isn't at this school any more");
        continue;
      }
      try {
        const input: MarkInput = {
          schoolId,
          student,
          date: m.date,
          status: m.status as MarkInput["status"],
          markedVia: m.markedVia === "qr-scan" ? "qr-scan" : "manual",
          markedAt: at,
          userId: String(user._id),
        };
        const outcome = await saveMark(input);
        results.push({ id, result: outcome.result, status: outcome.attendance?.status, correctionAvailable: outcome.whatsapp.correctionAvailable || undefined });
        if (outcome.notify) toEmail.push(input);
        if (outcome.result === "saved") {
          logs.push({
            user: user._id,
            email: user.email,
            firstName: user.firstName,
            lastName: user.lastName,
            userRole: user.role,
            school: schoolId,
            action: "mark-attendance",
            entityType: "attendance",
            entityId: String(outcome.attendance?._id),
            entityName: `${student.firstName} ${student.lastName}`,
            description: `Marked attendance for ${student.firstName} ${student.lastName} as ${m.status}${at.getTime() < Date.now() - 120_000 ? " (marked offline, sent later)" : ""}`,
            changes: { before: null, after: { status: m.status, date: m.date, markedVia: input.markedVia, markedAt: at } },
            status: "success",
          });
        }
      } catch (error) {
        console.error("[Attendance sync mark]", (error as Error)?.message);
        // Not marked as rejected: the phone keeps it and tries again
      }
    }

    if (logs.length) {
      try {
        await ActivityLog.insertMany(logs, { ordered: false });
      } catch (logError) {
        console.warn("[Attendance sync log]", (logError as Error)?.message);
      }
    }
    markActivityLogged();

    if (toEmail.length) {
      after(async () => {
        const name = (await School.findById(schoolId).select("name").lean<{ name?: string } | null>())?.name || "School";
        for (const m of toEmail) await emailParent(m, name);
      });
    }
    return json({ success: true, results });
  } catch (error) {
    console.error("[Attendance sync]", (error as Error)?.message);
    return json({ error: "The marks couldn't be saved. They're still on your phone and will be sent again." }, 500);
  }
}

export const POST = withAudit(postHandler);
