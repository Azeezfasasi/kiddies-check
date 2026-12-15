import { withAudit } from "@/app/server/lib/audit";
import { verifiedUserId } from "@/app/server/lib/requireAccess";
import type { NextRequest } from "next/server";
import mongoose from "mongoose";
import Class from "@/app/server/models/Class";
import Subject from "@/app/server/models/Subject";
import User from "@/app/server/models/User";
import SchoolMember from "@/app/server/models/SchoolMember";
import FeeStructure from "@/app/server/models/FeeStructure";
import AcademicCalendar from "@/app/server/models/AcademicCalendar";
import { connectDB } from "@/utils/db";
import { canUseAcademics } from "@/app/server/lib/schoolAccess";
import { canManageFees } from "@/app/server/lib/billing";
import { allowedAt, schoolFeatureLevels } from "@/app/server/lib/schoolFeatures";
import { isPlatformRole } from "@/utils/roles";

const isId = (v: unknown): v is string => typeof v === "string" && mongoose.isValidObjectId(v);
const fail = (message: string, status: number) => Response.json({ success: false, message }, { status });
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const TERM_LABEL: Record<string, string> = { first: "First Term", second: "Second Term", third: "Third Term" };

type FeeDoc = { academicSession: string; term: string; items: { name: string; amount: number }[]; dueDate?: Date | null; notes?: string };

/**
 * POST /api/teacher/classes/[id]/duplicate
 * { schoolId, name, section, description?, classTeacher?, subjectIds: string[], copyFees?: boolean }
 *
 * Makes a new stream of a class (e.g. Primary 4 → Primary 4 B) in the same school. The new class
 * is linked to the chosen subjects (the same subject records, so teachers, report cards and the
 * question bank stay shared). Students and records are never copied. When asked, and when the
 * person may set fees, the original's fees for the current term are copied too.
 */
async function postHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const userId = await verifiedUserId(req);
    const body = await req.json().catch(() => ({}));
    const { schoolId } = body;
    if (!userId) return fail("Please sign in again", 401);
    if (!isId(id) || !isId(schoolId)) return fail("schoolId and a class are required", 400);

    await connectDB();
    const user = await User.findById(userId);
    // The people who can add and edit classes on the Classes page
    const manager = user && (user.role === "admin" || isPlatformRole(user.role) || ["school-leader", "learning-specialist"].includes(user.role));
    if (!manager || !(await canUseAcademics(user, schoolId))) {
      return fail("Only school leaders, learning specialists and admins can duplicate classes", 403);
    }

    const source = await Class.findOne({ _id: id, school: schoolId, isActive: { $ne: false } }).lean<{
      _id: mongoose.Types.ObjectId;
      name: string;
      level: string;
      section?: string;
      description?: string;
    } | null>();
    if (!source) return fail("Class not found", 404);

    const name = String(body.name ?? "").trim().slice(0, 100);
    const section = String(body.section ?? "").trim().slice(0, 20);
    if (!name) return fail("Give the new class a name", 400);
    if (await Class.exists({ school: schoolId, name: { $regex: `^${escapeRegex(name)}$`, $options: "i" } })) {
      return fail(`There is already a class called ${name}. Choose another name.`, 409);
    }

    // Only this school's subjects, and only an active staff member of this school as class teacher
    const wanted = Array.isArray(body.subjectIds) ? [...new Set(body.subjectIds.filter(isId))] : [];
    const subjects = wanted.length ? await Subject.find({ _id: { $in: wanted }, school: schoolId }).select("_id").lean<{ _id: mongoose.Types.ObjectId }[]>() : [];
    const subjectIds = subjects.map((s) => s._id);

    let classTeacher: string | null = null;
    if (body.classTeacher) {
      if (!isId(body.classTeacher)) return fail("Choose a class teacher from the list", 400);
      const member = await SchoolMember.exists({ school: schoolId, user: body.classTeacher, status: "active", role: { $ne: "parent" } });
      if (!member) return fail("That class teacher isn't on this school's staff", 400);
      classTeacher = body.classTeacher;
    }

    const created = await Class.create({
      school: schoolId,
      name,
      level: source.level,
      section: section || undefined,
      classTeacher,
      description: body.description !== undefined ? String(body.description).trim().slice(0, 500) : source.description,
      subjects: subjectIds,
      createdBy: userId,
    });
    // Subjects keep their own list of classes too
    if (subjectIds.length) await Subject.updateMany({ _id: { $in: subjectIds } }, { $addToSet: { classes: created._id } });

    // Fees for the current term (or the latest the original has, when no term is marked current)
    let fees: { copied: boolean; label?: string; reason?: string } = { copied: false };
    if (body.copyFees) {
      const levels = await schoolFeatureLevels(schoolId);
      if (!canManageFees(user) || !allowedAt(user, "billing", levels.billing, "write")) {
        fees = { copied: false, reason: "You can't set school fees, so ask the bursar to set this class's fees in Fee Setup." };
      } else {
        const current = await AcademicCalendar.findOne({ isCurrent: true }).select("session term").lean<{ session: string; term: string } | null>();
        const fee = current
          ? await FeeStructure.findOne({ school: schoolId, class: source._id, academicSession: current.session, term: current.term }).lean<FeeDoc | null>()
          : await FeeStructure.findOne({ school: schoolId, class: source._id }).sort({ createdAt: -1 }).lean<FeeDoc | null>();
        if (fee) {
          await FeeStructure.create({
            school: schoolId,
            class: created._id,
            academicSession: fee.academicSession,
            term: fee.term,
            items: fee.items.map((i) => ({ name: i.name, amount: i.amount })),
            dueDate: fee.dueDate ?? undefined,
            notes: fee.notes,
            createdBy: userId,
            updatedBy: userId,
          });
          fees = { copied: true, label: `${TERM_LABEL[fee.term] || fee.term}, ${fee.academicSession}` };
        } else {
          fees = { copied: false, reason: `${source.name} has no fees set for ${current ? `${TERM_LABEL[current.term] || current.term}, ${current.session}` : "any term"} yet.` };
        }
      }
    }

    return Response.json(
      { success: true, class: { _id: String(created._id), name: created.name, section: created.section }, subjects: subjectIds.length, fees },
      { status: 201 }
    );
  } catch (error) {
    console.error("[Class duplicate error]", error);
    return fail("Couldn't duplicate the class. Please try again.", 500);
  }
}

export const POST = withAudit(postHandler);
