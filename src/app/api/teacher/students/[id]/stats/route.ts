import type { NextRequest } from "next/server";
import Assessment from "@/app/server/models/Assessment";
import Attendance from "@/app/server/models/Attendance";
import "@/app/server/models/Class";
import "@/app/server/models/School";
import "@/app/server/models/Subject";
import { getSchoolScoring } from "@/app/server/lib/schoolScoring";
import { gradeOfAssessment, loadStudentForProfile, mean, pctOfAssessment, round1 } from "@/app/server/lib/studentProfileAccess";
import { gradeBandFor } from "@/utils/assessmentScoring";
import type { PopulatedNamed } from "@/types/populated";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// GET /api/teacher/students/:id/stats?schoolId=  (staff of the school, or the student's parent)
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const loaded = await loadStudentForProfile(req, id);
    if ("response" in loaded) return loaded.response;
    const { student, schoolId } = loaded;

    const [{ gradeScale }, assessments, attendanceRecords] = await Promise.all([
      getSchoolScoring(schoolId),
      Assessment.find({ student: id, school: schoolId }).populate<{ subject: PopulatedNamed | null }>("subject", "name").sort({ date: -1 }).lean(),
      Attendance.find({ student: id, school: schoolId }).select("date status").sort({ date: 1 }).lean(),
    ]);

    // Each subject's average percentage (8/10 and 72/100 count fairly)
    const bySubject = new Map<string, { subject: string; subjectId: string; pcts: number[]; latest?: Date }>();
    for (const a of assessments) {
      const name = a.subject?.name || "Unknown subject";
      const row = bySubject.get(name) ?? { subject: name, subjectId: String(a.subject?._id ?? ""), pcts: [], latest: a.date };
      row.pcts.push(pctOfAssessment(a));
      bySubject.set(name, row);
    }
    const performance = [...bySubject.values()]
      .map((s) => {
        const average = round1(mean(s.pcts));
        const band = gradeBandFor(average, gradeScale);
        return { subject: s.subject, subjectId: s.subjectId, average, score: average, count: s.pcts.length, grade: band.grade, remark: band.remark || "", latest: s.latest };
      })
      .sort((a, b) => b.average - a.average);

    const best = performance[0] ?? null;
    const weakest = performance.length > 1 ? performance[performance.length - 1] : null;
    const average = performance.length ? round1(mean(performance.map((p) => p.average))) : null;

    // Grades across every assessment, on the school's scale (all bands, best first)
    const counts = new Map(gradeScale.map((b) => [b.grade, 0]));
    for (const a of assessments) {
      const g = gradeOfAssessment(a, gradeScale);
      counts.set(g, (counts.get(g) ?? 0) + 1);
    }
    const gradeDistribution = gradeScale.map((b) => ({ grade: b.grade, remark: b.remark || "", min: b.min, count: counts.get(b.grade) ?? 0 }));

    // Attendance: totals and the last six months
    const totals = { present: 0, late: 0, absent: 0 };
    const months = new Map<string, { month: string; present: number; late: number; absent: number }>();
    for (const r of attendanceRecords) {
      const d = new Date(r.date);
      const key = `${d.getFullYear()}-${String(d.getMonth()).padStart(2, "0")}`;
      const m = months.get(key) ?? { month: `${MONTHS[d.getMonth()]} ${d.getFullYear()}`, present: 0, late: 0, absent: 0 };
      if (r.status === "present" || r.status === "late" || r.status === "absent") {
        m[r.status]++;
        totals[r.status]++;
      }
      months.set(key, m);
    }
    const marked = totals.present + totals.late + totals.absent;
    const attendanceRate = marked ? Math.round(((totals.present + totals.late) / marked) * 100) : null;

    const recent = assessments.slice(0, 6).map((a) => ({
      _id: String(a._id),
      subject: a.subject?.name || "Unknown subject",
      type: a.assessmentType,
      score: a.score,
      maxScore: a.maxScore || 100,
      percentage: round1(pctOfAssessment(a)),
      grade: gradeOfAssessment(a, gradeScale),
      date: a.date,
    }));

    return Response.json({
      student: {
        _id: student._id,
        firstName: student.firstName,
        lastName: student.lastName,
        email: student.email,
        enrollmentNo: student.enrollmentNo,
        dateOfBirth: student.dateOfBirth,
        gender: student.gender,
        class: student.class,
        school: student.school,
        phone: student.phone,
        picture: student.picture,
        schoolType: student.schoolType,
      },
      performance,
      stats: {
        average,
        averageGrade: average === null ? null : gradeBandFor(average, gradeScale).grade,
        best: best && { subject: best.subject, average: best.average, grade: best.grade },
        weakest: weakest && { subject: weakest.subject, average: weakest.average, grade: weakest.grade },
        // Kept for older clients
        highest: best?.average ?? null,
        lowest: performance.length ? performance[performance.length - 1].average : null,
        totalSubjects: performance.length,
        totalAssessments: assessments.length,
        attendanceRate,
      },
      gradeScale,
      gradeDistribution,
      attendance: {
        ...totals,
        marked,
        months: [...months.values()].slice(-6),
        // The latest marks, newest first (an absence alert opens here)
        days: attendanceRecords
          .slice(-7)
          .reverse()
          .map((r) => ({ date: new Date(r.date).toISOString(), status: r.status })),
      },
      recent,
    });
  } catch (error) {
    console.error("[Student Stats Error]", error);
    return Response.json({ error: "Couldn't load this student's profile" }, { status: 500 });
  }
}
