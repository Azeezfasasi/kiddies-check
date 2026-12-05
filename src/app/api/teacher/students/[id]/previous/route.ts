import { type NextRequest, NextResponse } from "next/server";
import { Types } from "mongoose";
import { verifiedUserId } from "@/app/server/lib/requireAccess";
import { canUseAcademics } from "@/app/server/lib/schoolAccess";
import { connectDB } from "@/utils/db";
import Student from "@/app/server/models/Student";
import User from "@/app/server/models/User";
import School from "@/app/server/models/School";
import ReportCard from "@/app/server/models/ReportCard";
import Attendance from "@/app/server/models/Attendance";
import Assessment from "@/app/server/models/Assessment";

/**
 * GET /api/teacher/students/:id/previous?schoolId=
 * A transferred student's records from their previous school(s), read-only: published report
 * cards, an attendance summary and subject averages. Staff of the student's current school can
 * read it; nothing here can change the old school's records.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const schoolId = req.nextUrl.searchParams.get("schoolId");
    const userId = await verifiedUserId(req);
    if (!userId || !schoolId || !Types.ObjectId.isValid(id) || !Types.ObjectId.isValid(schoolId)) {
      return NextResponse.json({ success: false, message: "Student and school are required" }, { status: 400 });
    }
    await connectDB();
    const user = await User.findById(userId);
    if (!(await canUseAcademics(user, schoolId, "view"))) {
      return NextResponse.json({ success: false, message: "Access denied" }, { status: 403 });
    }

    const current = await Student.findOne({ _id: id, school: schoolId }).select("firstName lastName transferredIn").lean();
    if (!current) return NextResponse.json({ success: false, message: "Student not found" }, { status: 404 });

    // Follow the chain back through every school the student came from (bounded)
    const previous = [];
    let link = current.transferredIn;
    for (let hop = 0; link?.student && hop < 5; hop++) {
      const old = await Student.findById(link.student).select("firstName lastName enrollmentNo class school admissionDate transferredIn transferredOut").populate("class", "name").lean();
      if (!old) break;
      const [school, reportCards, attendance, assessments] = await Promise.all([
        School.findById(old.school).select("name logo").lean(),
        ReportCard.find({ student: old._id, status: "published" })
          .select("cardType term academicYear nurseryData primaryData secondaryData fieldConfig signoff class createdAt")
          .populate("class", "name")
          .sort({ createdAt: -1 })
          .lean(),
        Attendance.aggregate([{ $match: { student: old._id } }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
        Assessment.aggregate([
          { $match: { student: old._id } },
          { $group: { _id: "$subject", average: { $avg: "$percentage" }, count: { $sum: 1 }, last: { $max: "$date" } } },
          { $lookup: { from: "subjects", localField: "_id", foreignField: "_id", as: "subject" } },
          { $project: { _id: 0, subject: { $ifNull: [{ $arrayElemAt: ["$subject.name", 0] }, "Subject"] }, average: { $round: ["$average", 0] }, count: 1, last: 1 } },
          { $sort: { subject: 1 } },
        ]),
      ]);
      const att = Object.fromEntries(attendance.map((a) => [a._id, a.n]));
      previous.push({
        school: { id: String(old.school), name: school?.name || "Previous school", logo: school?.logo || "" },
        enrolment: old.enrollmentNo || null,
        class: (old.class as { name?: string } | null)?.name || null,
        from: old.admissionDate || null,
        to: old.transferredOut?.at || link.at || null,
        attendance: { present: att.present || 0, late: att.late || 0, absent: att.absent || 0 },
        subjects: assessments,
        reportCards,
      });
      link = old.transferredIn;
    }

    return NextResponse.json({ success: true, student: { name: `${current.firstName} ${current.lastName}`.trim() }, previous }, { status: 200 });
  } catch (error) {
    console.error("[Previous school records error]", error);
    return NextResponse.json({ success: false, message: "Couldn't load previous school records" }, { status: 500 });
  }
}
