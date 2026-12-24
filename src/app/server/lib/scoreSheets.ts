import mongoose, { Types } from "mongoose";
import Assessment from "@/app/server/models/Assessment";
import ScoreSheet from "@/app/server/models/ScoreSheet";
import Topic from "@/app/server/models/Topic";
import Student from "@/app/server/models/Student";
import Class from "@/app/server/models/Class";
import ActivityLog from "@/app/server/models/ActivityLog";
import { markActivityLogged } from "@/app/server/lib/auditContext";
import { refreshTrend } from "@/app/server/lib/assessmentTrends";
import { getSchoolScoring } from "@/app/server/lib/schoolScoring";
import { subjectOfSchool, topicsForAssessment } from "@/app/server/lib/topics";
import { ASSESSMENT_TYPES, cleanMaxScore, gradeFromPercent, percentOf } from "@/utils/assessmentScoring";
import { isoWeek } from "@/utils/bulkImport";
import { parseScoreCell, SHEET_MAX_STUDENTS, SHEET_REMARK_MAX, SHEET_TITLE_MAX, sheetTitleKey } from "@/utils/scoreSheet";

/**
 * Class score sheets: one assessment for a whole class, entered on one screen and saved as one
 * group. Scores are ordinary Assessment records (scoreSheet = the sheet's id); absent and blank
 * students are kept on the sheet only. Saving is all or nothing, safe to retry, and refused when
 * someone else saved the sheet in the meantime.
 */

type Id = string | Types.ObjectId;
const isId = (v: unknown): v is string => (typeof v === "string" || v instanceof Types.ObjectId) && mongoose.isValidObjectId(v);
const oid = (v: Id) => (typeof v === "string" ? new Types.ObjectId(v) : v);
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const dayOf = (d: Date) => d.toISOString().slice(0, 10);
const nameOf = (s: { firstName?: string; lastName?: string }) => [s.firstName, s.lastName].filter(Boolean).join(" ") || "Student";

type StudentLean = { _id: Types.ObjectId; firstName?: string; lastName?: string; enrollmentNo?: string; class?: Types.ObjectId };
type SheetLean = {
  _id: Types.ObjectId;
  school: Types.ObjectId;
  class: Types.ObjectId;
  subject: Types.ObjectId;
  topics?: Types.ObjectId[];
  assessmentType: string;
  title?: string;
  titleKey?: string;
  date: Date;
  maxScore: number;
  others?: { student: Types.ObjectId; status: "absent" | "blank"; remark?: string }[];
  version: number;
  lastSaveId?: string;
  createdBy?: Types.ObjectId;
  updatedBy?: Types.ObjectId;
  createdAt?: Date;
  updatedAt?: Date;
};

/** Active students of a class at this school, by name. */
export async function classRoster(schoolId: Id, classId: Id) {
  const list = await Student.find({ school: schoolId, class: classId, isActive: { $ne: false } })
    .select("firstName lastName enrollmentNo")
    .sort({ firstName: 1, lastName: 1 })
    .limit(SHEET_MAX_STUDENTS)
    .lean<StudentLean[]>();
  return list.map((s) => ({ _id: String(s._id), name: nameOf(s), enrollmentNo: s.enrollmentNo || "" }));
}

export const sheetHeader = (s: SheetLean, people: Map<string, string> = new Map()) => ({
  _id: String(s._id),
  classId: String(s.class),
  subjectId: String(s.subject),
  topicIds: (s.topics || []).map(String),
  assessmentType: s.assessmentType,
  title: s.title || "",
  date: dayOf(new Date(s.date)),
  maxScore: s.maxScore,
  version: s.version,
  createdBy: s.createdBy ? people.get(String(s.createdBy)) || "" : "",
  updatedBy: s.updatedBy ? people.get(String(s.updatedBy)) || "" : "",
  updatedAt: s.updatedAt || null,
});

async function peopleNames(ids: unknown[]) {
  const wanted = [...new Set(ids.filter(Boolean).map(String))];
  if (!wanted.length) return new Map<string, string>();
  const users = await mongoose.model("User").find({ _id: { $in: wanted } }).select("firstName lastName").lean<{ _id: Types.ObjectId; firstName?: string; lastName?: string }[]>();
  return new Map(users.map((u) => [String(u._id), nameOf(u)]));
}

/** The sheet matching class, subject, type, title and day, if any (excluding `exceptId`). */
export async function findSameSheet(schoolId: Id, q: { classId: Id; subjectId: Id; assessmentType: string; title: string; date: string }, exceptId?: Id) {
  if (!DAY.test(q.date)) return null;
  const found = await ScoreSheet.findOne({
    school: schoolId,
    class: q.classId,
    subject: q.subjectId,
    assessmentType: q.assessmentType,
    titleKey: sheetTitleKey(q.title),
    date: new Date(`${q.date}T00:00:00Z`),
    ...(exceptId ? { _id: { $ne: exceptId } } : {}),
  }).lean<SheetLean>();
  return found ? sheetHeader(found, await peopleNames([found.createdBy, found.updatedBy])) : null;
}

/** Recent sheets of a class (and subject), newest first. */
export async function recentSheets(schoolId: Id, classId: Id, subjectId?: Id | null) {
  const list = await ScoreSheet.find({ school: schoolId, class: classId, ...(subjectId ? { subject: subjectId } : {}) })
    .sort({ date: -1, updatedAt: -1 })
    .limit(10)
    .lean<SheetLean[]>();
  const people = await peopleNames(list.flatMap((s) => [s.createdBy, s.updatedBy]));
  return list.map((s) => sheetHeader(s, people));
}

/** A saved sheet with one row per student: the class's current students plus anyone already scored on it. */
export async function loadSheet(schoolId: Id, sheetId: unknown) {
  if (!isId(sheetId)) return null;
  const sheet = await ScoreSheet.findOne({ _id: sheetId, school: schoolId }).lean<SheetLean>();
  if (!sheet) return null;
  const [roster, records, people] = await Promise.all([
    classRoster(schoolId, sheet.class),
    Assessment.find({ scoreSheet: sheet._id, school: schoolId }).select("student score remarks").lean<{ _id: Types.ObjectId; student: Types.ObjectId; score: number; remarks?: string }[]>(),
    peopleNames([sheet.createdBy, sheet.updatedBy]),
  ]);
  const byStudent = new Map(records.map((r) => [String(r.student), r]));
  const others = new Map((sheet.others || []).map((o) => [String(o.student), o]));
  const inRoster = new Set(roster.map((s) => s._id));
  // Students scored on this sheet who have since left the class are shown, read-only
  const leftIds = [...byStudent.keys()].filter((id) => !inRoster.has(id));
  const left = leftIds.length ? await Student.find({ _id: { $in: leftIds }, school: schoolId }).select("firstName lastName enrollmentNo").lean<StudentLean[]>() : [];
  const rows = [
    ...roster.map((s) => ({ ...s, leftClass: false })),
    ...left.map((s) => ({ _id: String(s._id), name: nameOf(s), enrollmentNo: s.enrollmentNo || "", leftClass: true })),
  ].map((s) => {
    const rec = byStudent.get(s._id);
    const other = others.get(s._id);
    return {
      studentId: s._id,
      name: s.name,
      enrollmentNo: s.enrollmentNo,
      leftClass: s.leftClass,
      score: rec ? String(rec.score) : "",
      absent: !rec && other?.status === "absent",
      remark: rec ? rec.remarks || "" : other?.remark || "",
    };
  });
  const topicDocs = sheet.topics?.length ? await Topic.find({ _id: { $in: sheet.topics } }).select("name").lean<{ _id: Types.ObjectId; name: string }[]>() : [];
  const topics = (sheet.topics || []).map((id) => topicDocs.find((t) => String(t._id) === String(id))).filter(Boolean).map((t) => ({ _id: String(t!._id), name: t!.name }));
  return { sheet: sheetHeader(sheet, people), topics, rows };
}

export type SaveInput = {
  schoolId: string;
  sheetId: unknown;
  baseVersion: unknown;
  saveId: unknown;
  classId: unknown;
  subjectId: unknown;
  topicIds: unknown;
  assessmentType: unknown;
  title: unknown;
  date: unknown;
  maxScore: unknown;
  rows: unknown;
};
type Actor = { _id: unknown; firstName?: string; lastName?: string; email?: string; role?: string };
export type RowError = { studentId: string; message: string };
export type SaveResult =
  | { ok: true; replay?: boolean; sheet: ReturnType<typeof sheetHeader>; counts: { scored: number; absent: number; blank: number; removed: number } }
  | { ok: false; status: number; message: string; rowErrors?: RowError[]; duplicate?: ReturnType<typeof sheetHeader>; conflict?: { updatedBy: string; updatedAt: Date | null; version: number } };

class Conflict extends Error {}

const fail = (status: number, message: string, extra: Partial<Extract<SaveResult, { ok: false }>> = {}): SaveResult => ({ ok: false, status, message, ...extra });

/** Saves a whole sheet: checks every row first, then writes all of it in one transaction, or nothing. */
export async function saveScoreSheet(
  input: SaveInput,
  actor: Actor,
  req?: Request,
  /** Runs follow-up work (trend refresh) after the response is sent; runs it straight away if not given */
  later: (task: () => Promise<void>) => void = (task) => void task()
): Promise<SaveResult> {
  const { schoolId } = input;
  const userId = oid(String(actor._id));

  // --- The sheet's set-up
  if (!isId(input.sheetId)) return fail(400, "The sheet is missing its id. Reload and try again.");
  const saveId = String(input.saveId ?? "").slice(0, 64);
  if (!saveId) return fail(400, "The save is missing its id. Reload and try again.");
  const type = String(input.assessmentType ?? "");
  if (!ASSESSMENT_TYPES.some((t) => t.value === type)) return fail(400, "Choose the type of assessment");
  const title = String(input.title ?? "").trim().replace(/\s+/g, " ").slice(0, SHEET_TITLE_MAX);
  const day = String(input.date ?? "");
  if (!DAY.test(day) || isNaN(new Date(`${day}T00:00:00Z`).getTime())) return fail(400, "Choose the date");
  if (new Date(`${day}T00:00:00Z`).getTime() > Date.now() + 36 * 3600 * 1000) return fail(400, "The date can't be in the future");
  const maxScore = cleanMaxScore(input.maxScore);
  if (!maxScore) return fail(400, "Enter what it's scored out of (1 to 1000)");
  if (!isId(input.classId)) return fail(400, "Choose a class");
  const cls = await Class.findOne({ _id: input.classId, school: schoolId }).select("_id name").lean<{ _id: Types.ObjectId; name: string }>();
  if (!cls) return fail(400, "That class isn't at this school");
  const subject = await subjectOfSchool(schoolId, input.subjectId);
  if (!subject) return fail(400, "That subject isn't at this school");

  // --- New sheet or edit of an existing one
  const sheetId = oid(String(input.sheetId));
  const existing = await ScoreSheet.findById(sheetId).lean<SheetLean>();
  const baseVersion = Number(input.baseVersion) || 0;
  if (existing) {
    if (String(existing.school) !== String(schoolId)) return fail(404, "That sheet isn't at this school");
    // The same save sent again (double click, retry after a lost connection): already done
    if (existing.lastSaveId === saveId) {
      const counts = await countsOf(existing);
      return { ok: true, replay: true, sheet: sheetHeader(existing, await peopleNames([existing.createdBy, existing.updatedBy])), counts };
    }
    if (String(existing.class) !== String(cls._id)) return fail(400, "A sheet's class can't be changed. Start a new sheet for another class.");
    if (existing.version !== baseVersion) return conflictOf(existing);
  } else if (baseVersion > 0) {
    return fail(404, "This sheet has been deleted. Start a new one.");
  }

  const topics = await topicsForAssessment(schoolId, subject._id, input.topicIds ?? [], existing?.topics || []);
  if ("error" in topics) return fail(400, topics.error);

  const same = await findSameSheet(schoolId, { classId: cls._id, subjectId: subject._id, assessmentType: type, title, date: day }, sheetId);
  if (same) return fail(409, "A sheet for this class, subject, type, title and date already exists.", { duplicate: same });

  // --- Every row, checked before anything is saved
  const rawRows = Array.isArray(input.rows) ? input.rows : [];
  if (!rawRows.length) return fail(400, "The sheet has no students");
  if (rawRows.length > SHEET_MAX_STUDENTS) return fail(400, `A sheet can have at most ${SHEET_MAX_STUDENTS} students`);
  const rowErrors: RowError[] = [];
  const seen = new Set<string>();
  const rows: { studentId: string; status: "scored" | "absent" | "blank"; score?: number; remark: string }[] = [];
  for (const r of rawRows as Record<string, unknown>[]) {
    const studentId = String(r?.studentId ?? "");
    if (!isId(studentId)) {
      rowErrors.push({ studentId, message: "Unknown student" });
      continue;
    }
    if (seen.has(studentId)) {
      rowErrors.push({ studentId, message: "This student is on the sheet twice" });
      continue;
    }
    seen.add(studentId);
    const cell = parseScoreCell(r?.score, maxScore, r?.absent === true);
    if (cell.status === "invalid") {
      rowErrors.push({ studentId, message: cell.message || "Not a valid score" });
      continue;
    }
    rows.push({ studentId, status: cell.status, score: cell.score, remark: String(r?.remark ?? "").trim().slice(0, SHEET_REMARK_MAX) });
  }
  // Every student must be at this school and in this class
  const students = await Student.find({ _id: { $in: [...seen].filter(isId) }, school: schoolId }).select("class firstName lastName").lean<StudentLean[]>();
  const found = new Map(students.map((s) => [String(s._id), s]));
  for (const id of seen) {
    const s = found.get(id);
    if (!s) rowErrors.push({ studentId: id, message: "This student isn't at this school" });
    else if (String(s.class) !== String(cls._id)) rowErrors.push({ studentId: id, message: `${nameOf(s)} isn't in ${cls.name}` });
  }
  if (rowErrors.length) {
    return fail(400, `${rowErrors.length} row${rowErrors.length === 1 ? " needs" : "s need"} fixing. Nothing was saved.`, { rowErrors });
  }

  // --- Save it all, or nothing
  const { gradeScale } = await getSchoolScoring(schoolId);
  const { week, year } = isoWeek(day);
  const date = new Date(`${day}T00:00:00Z`);
  const header = {
    subject: subject._id,
    class: cls._id,
    school: oid(schoolId),
    week,
    year,
    date,
    maxScore,
    assessmentType: type,
    ...(title ? { title } : {}),
  };
  const scored = rows.filter((r) => r.status === "scored");
  const notScored = rows.filter((r) => r.status !== "scored");
  let removed = 0;
  let touched: string[] = [];

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      removed = 0;
      const sheetFields = {
        school: oid(schoolId),
        class: cls._id,
        subject: subject._id,
        topics: topics.ids,
        assessmentType: type,
        title,
        titleKey: sheetTitleKey(title),
        date,
        week,
        year,
        maxScore,
        others: notScored.filter((r) => r.status === "absent" || r.remark).map((r) => ({ student: oid(r.studentId), status: r.status, remark: r.remark })),
        lastSaveId: saveId,
        updatedBy: userId,
      };
      if (existing) {
        const res = await ScoreSheet.updateOne({ _id: sheetId, version: baseVersion }, { $set: sheetFields, $inc: { version: 1 } }, { session });
        if (!res.matchedCount) throw new Conflict();
      } else {
        await ScoreSheet.create([{ _id: sheetId, ...sheetFields, version: 1, createdBy: userId }], { session });
      }

      const before = await Assessment.find({ scoreSheet: sheetId }).select("student subject").session(session).lean<{ student: Types.ObjectId; subject: Types.ObjectId }[]>();
      const had = new Set(before.map((a) => String(a.student)));
      // Fields this save leaves empty are removed from the records
      const unset: Record<string, 1> = {};
      if (!topics.ids.length) unset.topics = 1;
      if (!title) unset.title = 1;
      const ops: mongoose.AnyBulkWriteOperation[] = scored.map((r) => {
        const percentage = percentOf(r.score!, maxScore);
        return {
          updateOne: {
            filter: { scoreSheet: sheetId, student: oid(r.studentId) },
            update: {
              $set: {
                ...header,
                score: r.score,
                percentage,
                gradeLevel: gradeFromPercent(percentage, gradeScale),
                remarks: r.remark,
                updatedBy: userId,
                ...(topics.ids.length ? { topics: topics.ids } : {}),
              },
              ...(Object.keys(unset).length ? { $unset: unset } : {}),
              $setOnInsert: { teacher: userId },
            },
            upsert: true,
          },
        };
      });
      // Blank or absent now: the earlier score is removed (blank means not recorded)
      const cleared = notScored.filter((r) => had.has(r.studentId)).map((r) => oid(r.studentId));
      if (cleared.length) ops.push({ deleteMany: { filter: { scoreSheet: sheetId, student: { $in: cleared } } } });
      if (ops.length) await Assessment.bulkWrite(ops, { session, ordered: true });
      removed = cleared.length;

      // Students scored earlier who have since left the class keep their score; the sheet's details follow
      const sent = new Set(rows.map((r) => r.studentId));
      const keptElsewhere = before.filter((a) => !sent.has(String(a.student))).map((a) => a.student);
      if (existing && keptElsewhere.length) {
        await Assessment.updateMany(
          { scoreSheet: sheetId, student: { $in: keptElsewhere } },
          { $set: { ...header, class: existing.class, updatedBy: userId, ...(topics.ids.length ? { topics: topics.ids } : {}) } },
          { session }
        );
      }
      touched = [...new Set([...rows.map((r) => r.studentId), ...keptElsewhere.map(String)])];
    });
  } catch (error) {
    if (error instanceof Conflict) {
      const now = await ScoreSheet.findById(sheetId).lean<SheetLean>();
      return now ? conflictOf(now) : fail(404, "This sheet has been deleted. Start a new one.");
    }
    if ((error as { code?: number })?.code === 11000) {
      // Someone saved the same sheet (or a matching one) at the same moment
      const now = await ScoreSheet.findById(sheetId).lean<SheetLean>();
      if (now?.lastSaveId === saveId) return { ok: true, replay: true, sheet: sheetHeader(now, await peopleNames([now.createdBy, now.updatedBy])), counts: await countsOf(now) };
      const dup = await findSameSheet(schoolId, { classId: cls._id, subjectId: subject._id, assessmentType: type, title, date: day }, sheetId);
      if (dup) return fail(409, "A sheet for this class, subject, type, title and date already exists.", { duplicate: dup });
      if (now) return conflictOf(now);
    }
    throw error;
  } finally {
    await session.endSession();
  }

  // Trends for each student touched (and the old subject, if it changed), after the response
  const subjects = [...new Set([String(subject._id), ...(existing && String(existing.subject) !== String(subject._id) ? [String(existing.subject)] : [])])];
  const pairs = touched.flatMap((s) => subjects.map((sub) => ({ s, sub })));
  later(async () => {
    for (let i = 0; i < pairs.length; i += 10) {
      await Promise.all(pairs.slice(i, i + 10).map((p) => refreshTrend({ studentId: p.s, subjectId: p.sub, schoolId, classId: cls._id, year }).catch(() => {})));
    }
  });

  const saved = await ScoreSheet.findById(sheetId).lean<SheetLean>();
  const counts = { scored: scored.length, absent: rows.filter((r) => r.status === "absent").length, blank: rows.filter((r) => r.status === "blank").length, removed };

  // Who saved which scores, in the activity log (one entry for the whole sheet)
  await ActivityLog.create({
    user: userId,
    email: actor.email,
    firstName: actor.firstName,
    lastName: actor.lastName,
    userRole: actor.role,
    school: oid(schoolId),
    action: existing ? "update" : "create",
    entityType: "score-sheet",
    entityId: String(sheetId),
    entityName: title || `${type} ${day}`,
    description: `${existing ? "Updated" : "Saved"} class score sheet "${title || type}" for ${cls.name}, ${subject.name} (${day}): ${counts.scored} scored, ${counts.absent} absent, ${counts.blank} blank${removed ? `, ${removed} score(s) cleared` : ""}`,
    changes: {
      before: existing ? { version: existing.version } : null,
      after: {
        version: saved?.version,
        maxScore,
        rows: rows.slice(0, 200).map((r) => ({ student: r.studentId, status: r.status, score: r.score ?? null })),
      },
    },
    status: "success",
    method: req?.method,
    path: req ? new URL(req.url).pathname : undefined,
  }).then(markActivityLogged, (e) => console.warn("[Score sheet log error]", e));

  return { ok: true, sheet: sheetHeader(saved!, await peopleNames([saved!.createdBy, saved!.updatedBy])), counts };
}

async function countsOf(sheet: SheetLean) {
  const scored = await Assessment.countDocuments({ scoreSheet: sheet._id });
  const others = sheet.others || [];
  return { scored, absent: others.filter((o) => o.status === "absent").length, blank: others.filter((o) => o.status === "blank").length, removed: 0 };
}

async function conflictOf(sheet: SheetLean): Promise<SaveResult> {
  const people = await peopleNames([sheet.updatedBy]);
  const who = sheet.updatedBy ? people.get(String(sheet.updatedBy)) || "someone" : "someone";
  return fail(409, `${who} saved this sheet while you were editing it. Reload it to see their changes, then enter yours again.`, {
    conflict: { updatedBy: who, updatedAt: sheet.updatedAt || null, version: sheet.version },
  });
}
