import mongoose from "mongoose";
import Assessment from "@/app/server/models/Assessment";
import AcademicCalendar from "@/app/server/models/AcademicCalendar";
import Class from "@/app/server/models/Class";
import School from "@/app/server/models/School";
import Student from "@/app/server/models/Student";
import Subject from "@/app/server/models/Subject";
import Topic from "@/app/server/models/Topic";
import { canUseAcademics } from "@/app/server/lib/schoolAccess";
import { featureGate } from "@/app/server/lib/schoolFeatures";
import { allowedOptions } from "@/app/server/ai/teaching/accessRules";
import { summarizeTopicPerformance, type RosterStudent, type TopicSummary } from "@/utils/topicPerformance";

/**
 * Topic performance for one class and subject: the data the AI teaching assistant will read
 * (not wired into the chat yet). Same rules as the rest of the class data:
 *  - who is asking comes from the signed-in session (the caller passes that user, never ids from a message);
 *  - staff of the school only (admins and platform academic roles everywhere);
 *  - teachers only for subjects they are set as teacher of (Subject.teacher), like the AI chat;
 *  - "Learning data" set to Off locks it; View only still allows reading;
 *  - only records of this school, class and subject; blank and absent are never scores.
 */

export class TopicPerformanceError extends Error {
  status: number;
  code: string;
  constructor(message: string, status: number, code: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export type TopicPerformanceInput = { schoolId: unknown; classId: unknown; subjectId: unknown; topicId?: unknown; termId?: unknown };
export type TopicPerformanceUser = { _id?: unknown; role?: string; schoolId?: { toString(): string } | null; managedSchools?: { toString(): string }[] | null };

export type TopicPerformance = TopicSummary & {
  school: { id: string; name: string };
  class: { id: string; name: string };
  subject: { id: string; name: string };
  /** null: every assessment in the subject, with or without topics */
  topic: { id: string; name: string; archived: boolean } | null;
  /** null: every recorded date */
  term: { id: string; label: string; from: string; to: string } | null;
};

const isId = (v: unknown): v is string => typeof v === "string" && mongoose.isValidObjectId(v);
const day = (d: Date) => new Date(d).toISOString().slice(0, 10);
const nameOf = (s: { firstName?: string; lastName?: string }) => [s.firstName, s.lastName].filter(Boolean).join(" ") || "Student";
const TERM_LABEL: Record<string, string> = { first: "First term", second: "Second term", third: "Third term" };
const fail = (message: string, status: number, code: string) => new TopicPerformanceError(message, status, code);

type StudentLean = { _id: unknown; firstName?: string; lastName?: string; enrollmentNo?: string };

export async function getTopicPerformance(input: TopicPerformanceInput, user: TopicPerformanceUser | null | undefined): Promise<TopicPerformance> {
  const { schoolId, classId, subjectId, topicId, termId } = input;
  if (!user) throw fail("Sign in first", 401, "UNAUTHENTICATED");
  if (!isId(schoolId) || !isId(classId) || !isId(subjectId)) throw fail("Choose a school, class and subject", 400, "BAD_INPUT");
  if (topicId != null && topicId !== "" && !isId(topicId)) throw fail("That topic isn't valid", 400, "BAD_INPUT");
  if (termId != null && termId !== "" && !isId(termId)) throw fail("That term isn't valid", 400, "BAD_INPUT");

  if (!(await canUseAcademics(user, schoolId, "view"))) throw fail("Only staff of this school can see its class data", 403, "FORBIDDEN");
  const locked = await featureGate(user, schoolId, "learning-data", "read");
  if (locked) throw fail("Learning data is turned off for this school", 403, "FEATURE_OFF");

  const [school, cls, subject] = await Promise.all([
    School.findById(schoolId).select("name").lean<{ name?: string } | null>(),
    Class.findOne({ _id: classId, school: schoolId }).select("name section school classTeacher subjects").lean<{ _id: unknown; name: string; section?: string; school: unknown; classTeacher?: unknown; subjects?: unknown[] } | null>(),
    Subject.findOne({ _id: subjectId, school: schoolId }).select("name school teacher classes").lean<{ _id: unknown; name: string; school: unknown; teacher?: unknown; classes?: unknown[] } | null>(),
  ]);
  if (!school) throw fail("School not found", 404, "NOT_FOUND");
  if (!cls) throw fail("That class isn't in this school", 404, "NOT_FOUND");
  if (!subject) throw fail("That subject isn't in this school", 404, "NOT_FOUND");

  // The same rule as the AI teaching assistant: the class and subject must be one this user may see
  const str = (v: unknown) => (v == null ? null : String(v));
  const options = allowedOptions(
    { id: String(user._id), reach: user.role === "teacher" ? "teacher" : "school", schoolIds: [schoolId], allSchools: false },
    [{ id: classId, name: cls.name, school: schoolId, classTeacher: str(cls.classTeacher), subjects: (cls.subjects || []).map(String) }],
    [{ id: subjectId, name: subject.name, school: schoolId, teacher: str(subject.teacher), classes: (subject.classes || []).map(String) }]
  );
  if (!options.some((o) => o.classId === classId && o.subjects.some((s) => s.id === subjectId))) {
    throw fail(
      user.role === "teacher" ? "You can only see subjects you are set as the teacher of" : `${subject.name} isn't taught in ${cls.name}`,
      403,
      "NOT_ASSIGNED"
    );
  }

  // The topic, following a merge to the topic it now lives in
  let topic: TopicPerformance["topic"] = null;
  let topicIds: mongoose.Types.ObjectId[] = [];
  if (isId(topicId)) {
    let t = await Topic.findOne({ _id: topicId, school: schoolId, subject: subjectId }).select("name archived mergedInto").lean<{ _id: mongoose.Types.ObjectId; name: string; archived?: boolean; mergedInto?: mongoose.Types.ObjectId | null } | null>();
    for (let hops = 0; t?.mergedInto && hops < 5; hops++) {
      t = await Topic.findOne({ _id: t.mergedInto, school: schoolId, subject: subjectId }).select("name archived mergedInto").lean<typeof t>();
    }
    if (!t) throw fail("That topic isn't in this subject", 404, "NOT_FOUND");
    topic = { id: String(t._id), name: t.name, archived: !!t.archived };
    // Topics merged into it, in case a record still points at one
    const merged = await Topic.find({ school: schoolId, subject: subjectId, mergedInto: t._id }).select("_id").lean<{ _id: mongoose.Types.ObjectId }[]>();
    topicIds = [t._id, ...merged.map((m) => m._id)];
  }

  let term: TopicPerformance["term"] = null;
  if (isId(termId)) {
    const t = await AcademicCalendar.findById(termId).select("session term startDate endDate").lean<{ _id: unknown; session: string; term: string; startDate: Date; endDate: Date } | null>();
    if (!t) throw fail("Term not found", 404, "NOT_FOUND");
    term = { id: String(t._id), label: `${TERM_LABEL[t.term] || t.term} ${t.session}`, from: day(t.startDate), to: day(t.endDate) };
  }

  const filter: Record<string, unknown> = { school: schoolId, class: classId, subject: subjectId };
  if (topicIds.length) filter.topics = { $in: topicIds };
  if (term) filter.date = { $gte: new Date(`${term.from}T00:00:00.000Z`), $lte: new Date(`${term.to}T23:59:59.999Z`) };

  // Two reads for the whole class, never one per student
  const [rosterDocs, records] = await Promise.all([
    Student.find({ school: schoolId, class: classId, isActive: { $ne: false } }).select("firstName lastName enrollmentNo").sort({ firstName: 1, lastName: 1 }).lean<StudentLean[]>(),
    Assessment.find(filter).select("student score maxScore date assessmentType title").lean<{ student: unknown; score: number; maxScore?: number; date: Date; assessmentType?: string; title?: string }[]>(),
  ]);
  const roster: RosterStudent[] = rosterDocs.map((s) => ({ id: String(s._id), name: nameOf(s), enrollmentNo: s.enrollmentNo || "" }));

  // Students scored here who have since left the class, still at this school
  const inClass = new Set(roster.map((s) => s.id));
  const leftIds = [...new Set(records.map((r) => String(r.student)).filter((id) => !inClass.has(id)))];
  const left = leftIds.length
    ? await Student.find({ _id: { $in: leftIds }, school: schoolId }).select("firstName lastName enrollmentNo").lean<StudentLean[]>()
    : [];
  const others = new Map(left.map((s) => [String(s._id), { id: String(s._id), name: nameOf(s), enrollmentNo: s.enrollmentNo || "" }]));

  const summary = summarizeTopicPerformance(
    roster,
    records.map((r) => ({ student: String(r.student), score: r.score, maxScore: r.maxScore ?? 100, date: day(r.date), type: r.assessmentType, title: r.title })),
    others
  );

  return {
    school: { id: schoolId, name: school.name || "" },
    class: { id: classId, name: [cls.name, cls.section].filter(Boolean).join(" ") },
    subject: { id: subjectId, name: subject.name },
    topic,
    term,
    ...summary,
  };
}
