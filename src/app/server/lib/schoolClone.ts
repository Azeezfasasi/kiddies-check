import mongoose, { Types } from "mongoose";
import School from "@/app/server/models/School";
import Class from "@/app/server/models/Class";
import Subject from "@/app/server/models/Subject";
import AssessmentSettings from "@/app/server/models/AssessmentSettings";
import ReportCardSettings from "@/app/server/models/ReportCardSettings";

/**
 * Copies a school's set-up (classes, subjects, the links between them, scoring and grading,
 * report card layout) to another school, usually one that has just joined. Teachers, students
 * and records are never copied. Anything the target already has (same name) is skipped, so
 * running it twice adds nothing new.
 */

export class CloneError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

const isId = (v: unknown): v is string => typeof v === "string" && Types.ObjectId.isValid(v);
const key = (s?: string | null) => String(s ?? "").trim().toLowerCase().replace(/\s+/g, " ");
const classKey = (c: { name?: string; section?: string | null }) => `${key(c.name)}|${key(c.section)}`;
const classLabel = (c: { name?: string; section?: string | null }) => (c.section ? `${c.name} ${c.section}` : String(c.name));
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { numeric: true });
const REPORT_CARD_TYPES = ["nursery", "primary", "secondary"] as const;

type Lean<T> = T & { _id: Types.ObjectId };
type ClassDoc = Lean<{ name: string; section?: string; level: string; description?: string; subjects?: Types.ObjectId[] }>;
type SubjectDoc = Lean<{ name: string; code?: string; description?: string; creditHours?: number; curriculum?: string; assessmentType?: string; classes?: Types.ObjectId[] }>;

async function schoolSetup(schoolId: string) {
  const [classes, subjects, scoring, reportCards] = await Promise.all([
    Class.find({ school: schoolId, isActive: { $ne: false } }).select("name section level description subjects").lean<ClassDoc[]>(),
    Subject.find({ school: schoolId, isActive: { $ne: false } }).select("name code description creditHours curriculum assessmentType classes").lean<SubjectDoc[]>(),
    AssessmentSettings.findOne({ school: schoolId }).lean<{ maxScores?: unknown; gradeScale?: unknown[] | null } | null>(),
    ReportCardSettings.findOne({ school: schoolId }).lean<Record<string, unknown> | null>(),
  ]);
  const hasScoring = !!scoring && (Object.keys((scoring.maxScores as object) || {}).length > 0 || (Array.isArray(scoring.gradeScale) && scoring.gradeScale.length > 0));
  const hasReportCards = !!reportCards && REPORT_CARD_TYPES.some((t) => reportCards[t]);
  return { classes, subjects, scoring, reportCards, hasScoring, hasReportCards };
}

/** Schools with how much set-up each has, for the pickers. */
export async function cloneSchools() {
  const schools = await School.find({ isActive: { $ne: false } }).select("name location").sort({ name: 1 }).lean();
  const ids = schools.map((s) => s._id);
  const [classCounts, subjectCounts] = await Promise.all([
    Class.aggregate([{ $match: { school: { $in: ids }, isActive: { $ne: false } } }, { $group: { _id: "$school", n: { $sum: 1 } } }]),
    Subject.aggregate([{ $match: { school: { $in: ids }, isActive: { $ne: false } } }, { $group: { _id: "$school", n: { $sum: 1 } } }]),
  ]);
  const count = (rows: { _id: Types.ObjectId; n: number }[]) => new Map(rows.map((r) => [String(r._id), r.n]));
  const cc = count(classCounts);
  const sc = count(subjectCounts);
  return schools.map((s) => ({ id: String(s._id), name: s.name, location: s.location || "", classes: cc.get(String(s._id)) ?? 0, subjects: sc.get(String(s._id)) ?? 0 }));
}

/** What a school has, for the "choose what to copy" step, marked against the target school. */
export async function cloneSource(fromId: unknown, toId: unknown) {
  if (!isId(fromId)) throw new CloneError("Choose the school to copy from");
  const from = await schoolSetup(fromId);
  const to = isId(toId) ? await schoolSetup(toId) : null;
  const toClassKeys = new Set(to?.classes.map(classKey));
  const toSubjectKeys = new Set(to?.subjects.map((s) => key(s.name)));
  const subjectIds = new Set(from.subjects.map((s) => String(s._id)));

  return {
    classes: from.classes
      .map((c) => ({
        id: String(c._id),
        name: classLabel(c),
        level: c.level,
        subjectIds: (c.subjects || []).map(String).filter((id) => subjectIds.has(id)),
        exists: toClassKeys.has(classKey(c)),
      }))
      .sort(byName),
    subjects: from.subjects.map((s) => ({ id: String(s._id), name: s.name, code: s.code || "", exists: toSubjectKeys.has(key(s.name)) })).sort(byName),
    scoring: { available: from.hasScoring, targetHasOwn: !!to?.hasScoring },
    reportCards: { available: from.hasReportCards, targetHasOwn: !!to?.hasReportCards },
    target: to ? { classes: to.classes.length, subjects: to.subjects.length } : null,
  };
}

type CloneInput = {
  fromSchoolId?: unknown;
  toSchoolId?: unknown;
  classIds?: unknown;
  subjectIds?: unknown;
  scoring?: unknown;
  reportCards?: unknown;
};

const idList = (v: unknown) => (Array.isArray(v) ? v.filter(isId).map(String) : []);

/** Works out the copy; with dryRun false, does it in one transaction. */
export async function cloneSetup(input: CloneInput, admin: { _id: unknown }, dryRun: boolean) {
  const { fromSchoolId, toSchoolId } = input;
  if (!isId(fromSchoolId) || !isId(toSchoolId)) throw new CloneError("Choose both schools");
  if (fromSchoolId === toSchoolId) throw new CloneError("Choose two different schools");
  const [fromSchool, toSchool] = await Promise.all([School.findById(fromSchoolId).select("name").lean(), School.findById(toSchoolId).select("name").lean()]);
  if (!fromSchool || !toSchool) throw new CloneError("School not found", 404);

  const from = await schoolSetup(fromSchoolId);
  const to = await schoolSetup(toSchoolId);

  const wantClasses = new Set(idList(input.classIds));
  const wantSubjects = new Set(idList(input.subjectIds));
  const classes = from.classes.filter((c) => wantClasses.has(String(c._id)));
  const subjects = from.subjects.filter((s) => wantSubjects.has(String(s._id)));
  if (!classes.length && !subjects.length && !input.scoring && !input.reportCards) throw new CloneError("Choose something to copy");

  // Match against what the target already has
  const toClassByKey = new Map(to.classes.map((c) => [classKey(c), c]));
  const toSubjectByKey = new Map(to.subjects.map((s) => [key(s.name), s]));
  const newClasses = classes.filter((c) => !toClassByKey.has(classKey(c)));
  const newSubjects = subjects.filter((s) => !toSubjectByKey.has(key(s.name)));
  const skippedClasses = classes.filter((c) => toClassByKey.has(classKey(c))).map(classLabel);
  const skippedSubjects = subjects.filter((s) => toSubjectByKey.has(key(s.name))).map((s) => s.name);

  // Source id → target id (new ids for new records, the existing record otherwise)
  const classMap = new Map<string, Types.ObjectId>();
  for (const c of classes) classMap.set(String(c._id), toClassByKey.get(classKey(c))?._id ?? new Types.ObjectId());
  const subjectMap = new Map<string, Types.ObjectId>();
  for (const s of subjects) subjectMap.set(String(s._id), toSubjectByKey.get(key(s.name))?._id ?? new Types.ObjectId());

  // Links between chosen classes and chosen subjects, as the source school has them
  const links: { cls: Types.ObjectId; subj: Types.ObjectId }[] = [];
  const seen = new Set<string>();
  const addLink = (c: string, s: string) => {
    const cls = classMap.get(c);
    const subj = subjectMap.get(s);
    if (!cls || !subj || seen.has(`${cls}|${subj}`)) return;
    seen.add(`${cls}|${subj}`);
    links.push({ cls, subj });
  };
  for (const c of classes) for (const s of c.subjects || []) addLink(String(c._id), String(s));
  for (const s of subjects) for (const c of s.classes || []) addLink(String(c), String(s._id));
  // Links that already exist in the target don't count as new
  const existingPairs = new Set<string>();
  for (const c of to.classes) for (const s of c.subjects || []) existingPairs.add(`${c._id}|${s}`);
  for (const s of to.subjects) for (const c of s.classes || []) existingPairs.add(`${c}|${s._id}`);
  const newLinks = links.filter((l) => !existingPairs.has(`${l.cls}|${l.subj}`));

  const copyScoring = !!input.scoring && from.hasScoring && !to.hasScoring;
  const copyReportCards = !!input.reportCards && from.hasReportCards && !to.hasReportCards;

  const preview = {
    from: fromSchool.name,
    to: toSchool.name,
    classes: { create: newClasses.map(classLabel).sort(), skip: skippedClasses.sort() },
    subjects: { create: newSubjects.map((s) => s.name).sort(), skip: skippedSubjects.sort() },
    links: newLinks.length,
    scoring: !input.scoring ? "not-chosen" : !from.hasScoring ? "source-has-none" : to.hasScoring ? "target-has-own" : "copy",
    reportCards: !input.reportCards ? "not-chosen" : !from.hasReportCards ? "source-has-none" : to.hasReportCards ? "target-has-own" : "copy",
  };
  const nothingToDo = !newClasses.length && !newSubjects.length && !newLinks.length && !copyScoring && !copyReportCards;
  if (dryRun) return { preview, nothingToDo };
  if (nothingToDo) throw new CloneError(`${toSchool.name} already has everything you chose`);

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const subjectsOf = (cls: Types.ObjectId) => links.filter((l) => l.cls.equals(cls)).map((l) => l.subj);
      const classesOf = (subj: Types.ObjectId) => links.filter((l) => l.subj.equals(subj)).map((l) => l.cls);

      if (newSubjects.length) {
        await Subject.insertMany(
          newSubjects.map((s) => {
            const _id = subjectMap.get(String(s._id))!;
            return {
              _id,
              name: s.name,
              code: s.code,
              description: s.description,
              creditHours: s.creditHours,
              curriculum: s.curriculum,
              assessmentType: s.assessmentType,
              school: toSchoolId,
              classes: classesOf(_id),
              isActive: true,
              createdBy: admin._id,
            };
          }),
          { session }
        );
      }
      if (newClasses.length) {
        await Class.insertMany(
          newClasses.map((c) => {
            const _id = classMap.get(String(c._id))!;
            return { _id, name: c.name, section: c.section, level: c.level, description: c.description, school: toSchoolId, subjects: subjectsOf(_id), isActive: true, createdBy: admin._id };
          }),
          { session }
        );
      }
      // Links on records the target already had
      const newClassIds = new Set(newClasses.map((c) => String(classMap.get(String(c._id)))));
      const newSubjectIds = new Set(newSubjects.map((s) => String(subjectMap.get(String(s._id)))));
      const classOps = newLinks.filter((l) => !newClassIds.has(String(l.cls))).map((l) => ({ updateOne: { filter: { _id: l.cls }, update: { $addToSet: { subjects: l.subj } } } }));
      const subjectOps = newLinks.filter((l) => !newSubjectIds.has(String(l.subj))).map((l) => ({ updateOne: { filter: { _id: l.subj }, update: { $addToSet: { classes: l.cls } } } }));
      if (classOps.length) await Class.bulkWrite(classOps, { session });
      if (subjectOps.length) await Subject.bulkWrite(subjectOps, { session });

      if (copyScoring && from.scoring) {
        await AssessmentSettings.findOneAndUpdate(
          { school: toSchoolId },
          { $set: { maxScores: from.scoring.maxScores ?? {}, gradeScale: from.scoring.gradeScale ?? null, updatedBy: admin._id }, $setOnInsert: { school: toSchoolId } },
          { upsert: true, session }
        );
      }
      if (copyReportCards && from.reportCards) {
        // The layout only; the head teacher's sign-off belongs to each school
        const layout = Object.fromEntries(REPORT_CARD_TYPES.map((t) => [t, from.reportCards![t] ?? null]));
        await ReportCardSettings.findOneAndUpdate({ school: toSchoolId }, { $set: { ...layout, updatedBy: admin._id }, $setOnInsert: { school: toSchoolId } }, { upsert: true, session });
      }
    });
  } finally {
    await session.endSession();
  }
  return { preview, nothingToDo: false };
}
