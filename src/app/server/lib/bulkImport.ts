import crypto from "crypto";
import { Types } from "mongoose";
import Student from "@/app/server/models/Student";
import Class from "@/app/server/models/Class";
import Subject from "@/app/server/models/Subject";
import Assessment from "@/app/server/models/Assessment";
import User from "@/app/server/models/User";
import SchoolMember from "@/app/server/models/SchoolMember";
import { refreshTrend } from "@/app/server/lib/assessmentTrends";
import { linkImportedStudents } from "@/app/server/lib/parentLinking";
import { getSchoolScoring } from "@/app/server/lib/schoolScoring";
import { gradeFromPercent } from "@/utils/assessmentScoring";
import { findOrCreateTopic, topicByName } from "@/app/server/lib/topics";
import { splitTopicNames } from "@/utils/topics";
import {
  ASSESSMENT_TYPES,
  CLASS_LEVELS,
  GENDERS,
  SUBJECT_ASSESSMENT_TYPES,
  cellText,
  isoWeek,
  normName,
  parseDateCell,
  pickOption,
  type BulkResult,
  type RowIssue,
} from "@/utils/bulkImport";

export interface BulkContext {
  schoolId: string;
  userId: string;
  dryRun: boolean;
}

type Rec = { row: number; values: Record<string, unknown> };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const text = (v: unknown, max = 200) => cellText(v).slice(0, max);

function result(ctx: BulkContext, ready: number, created: number, skipped: RowIssue[], errors: RowIssue[]): BulkResult {
  return { success: true, dryRun: ctx.dryRun, ready, created, skipped, errors };
}

/** Staff at this school, found by email (for class teachers and subject teachers). */
async function staffByEmail(schoolId: string, emails: string[]) {
  const wanted = [...new Set(emails.map((e) => e.toLowerCase()).filter(Boolean))];
  if (!wanted.length) return new Map<string, Types.ObjectId>();
  const users = await User.find({ email: { $in: wanted }, role: { $in: ["teacher", "school-leader", "learning-specialist"] } }).select("_id email schoolId").lean();
  const members = new Set(
    (await SchoolMember.find({ school: schoolId, user: { $in: users.map((u) => u._id) }, status: "active" }).select("user").lean()).map((m) => String(m.user))
  );
  const map = new Map<string, Types.ObjectId>();
  for (const u of users) {
    if (String(u.schoolId || "") === schoolId || members.has(String(u._id))) map.set(String(u.email).toLowerCase(), u._id as Types.ObjectId);
  }
  return map;
}

// ---------------------------------------------------------------------------
// Students

export async function importStudents(ctx: BulkContext, records: Rec[]): Promise<BulkResult> {
  const { schoolId, userId } = ctx;
  const classes = await Class.find({ school: schoolId, isActive: { $ne: false } }).select("_id name").lean();
  const classByName = new Map(classes.map((c) => [normName(c.name), c._id]));

  const existing = await Student.find({ school: schoolId }).select("firstName lastName class enrollmentNo isActive").lean();
  const seenPeople = new Set(existing.filter((s) => s.isActive !== false).map((s) => `${normName(s.firstName)}|${normName(s.lastName)}|${s.class}`));
  const usedEnrolment = new Set(existing.map((s) => String(s.enrollmentNo || "").toUpperCase()).filter(Boolean));
  let nextNumber = 1 + Math.max(0, ...existing.map((s) => Number(String(s.enrollmentNo || "").match(/^KIDSTU-(\d+)$/i)?.[1] || 0)));

  const skipped: RowIssue[] = [];
  const errors: RowIssue[] = [];
  const docs = [];

  for (const { row, values: v } of records) {
    const firstName = text(v.firstName, 80);
    const lastName = text(v.lastName, 80);
    const className = text(v.className, 80);
    const problems: string[] = [];
    if (!firstName) problems.push("first name is missing");
    if (!lastName) problems.push("last name is missing");
    const classId = classByName.get(normName(className));
    if (!className) problems.push("class is missing");
    else if (!classId) problems.push(`there's no class called "${className}"`);

    const genderRaw = text(v.gender, 20);
    const gender = pickOption(genderRaw, GENDERS);
    if (genderRaw && !gender) problems.push(`gender "${genderRaw}" should be Male or Female`);

    const dobRaw = v.dateOfBirth;
    const dateOfBirth = parseDateCell(dobRaw);
    if (cellText(dobRaw) && !dateOfBirth) problems.push(`date of birth "${cellText(dobRaw)}" isn't a date (use 2018-04-21 or 21/04/2018)`);
    else if (dateOfBirth && (dateOfBirth > new Date().toISOString().slice(0, 10) || dateOfBirth < "1990-01-01")) problems.push("date of birth looks wrong");

    const email = text(v.email, 120).toLowerCase();
    if (email && !EMAIL.test(email)) problems.push(`student email "${email}" isn't valid`);
    const guardianEmail = text(v.guardianEmail, 120).toLowerCase();
    if (guardianEmail && !EMAIL.test(guardianEmail)) problems.push(`guardian email "${guardianEmail}" isn't valid`);

    let enrollmentNo = text(v.enrollmentNo, 40).toUpperCase();
    if (enrollmentNo && /^\d+$/.test(enrollmentNo)) enrollmentNo = `KIDSTU-${enrollmentNo.padStart(6, "0")}`;
    if (enrollmentNo && usedEnrolment.has(enrollmentNo)) problems.push(`enrolment number ${enrollmentNo} is already used`);

    if (problems.length) {
      errors.push({ row, message: problems.join("; ") });
      continue;
    }

    const personKey = `${normName(firstName)}|${normName(lastName)}|${classId}`;
    if (seenPeople.has(personKey)) {
      skipped.push({ row, message: `${firstName} ${lastName} is already in ${className}` });
      continue;
    }
    seenPeople.add(personKey);

    if (!enrollmentNo) {
      while (usedEnrolment.has(`KIDSTU-${String(nextNumber).padStart(6, "0")}`)) nextNumber++;
      enrollmentNo = `KIDSTU-${String(nextNumber).padStart(6, "0")}`;
      nextNumber++;
    }
    usedEnrolment.add(enrollmentNo);

    const _id = new Types.ObjectId();
    const guardian = { name: text(v.guardianName, 120), phone: text(v.guardianPhone, 40), email: guardianEmail, relationship: text(v.guardianRelationship, 40) };
    const address = { street: text(v.street, 200), city: text(v.city, 80), state: text(v.state, 80) };
    docs.push({
      _id,
      firstName,
      lastName,
      email: email || undefined,
      enrollmentNo,
      dateOfBirth: dateOfBirth ? new Date(`${dateOfBirth}T00:00:00Z`) : undefined,
      gender: gender ? gender.toLowerCase() : undefined,
      class: classId,
      school: schoolId,
      guardian: Object.values(guardian).some(Boolean) ? guardian : undefined,
      address: Object.values(address).some(Boolean) ? address : undefined,
      medicalInfo: text(v.medicalInfo, 500) || undefined,
      admissionDate: new Date(),
      createdBy: userId,
      qrCode: `KC-STU-${schoolId}-${_id}-${crypto.randomBytes(4).toString("hex")}`.toUpperCase(),
    });
  }

  if (!ctx.dryRun && docs.length) await Student.insertMany(docs, { ordered: true });
  const out = result(ctx, docs.length, ctx.dryRun ? 0 : docs.length, skipped, errors);
  // Children whose parent / guardian email belongs to a parent account are linked to it.
  // Parents without an account aren't invited from an upload; they're linked when they join.
  if (!ctx.dryRun && docs.some((d) => d.guardian?.email)) {
    try {
      const actor = await User.findById(userId).select("firstName lastName email role schoolName").lean<{ _id: unknown } | null>();
      if (actor) out.parentsLinked = await linkImportedStudents(schoolId, docs.filter((d) => d.guardian?.email).map((d) => d._id), actor);
    } catch (e) {
      console.error("[Bulk parent link error]", e);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Classes

export async function importClasses(ctx: BulkContext, records: Rec[]): Promise<BulkResult> {
  const { schoolId, userId } = ctx;
  const existing = new Set((await Class.find({ school: schoolId, isActive: { $ne: false } }).select("name").lean()).map((c) => normName(c.name)));
  const teachers = await staffByEmail(schoolId, records.map((r) => text(r.values.teacherEmail, 120)));
  const skipped: RowIssue[] = [];
  const errors: RowIssue[] = [];
  const docs = [];

  for (const { row, values: v } of records) {
    const name = text(v.name, 80);
    const levelRaw = text(v.level, 20);
    const level = pickOption(levelRaw, CLASS_LEVELS) || (/^(nursery|creche|kg|kindergarten|pre)/i.test(levelRaw) ? "Primary" : "");
    const teacherEmail = text(v.teacherEmail, 120).toLowerCase();
    const problems: string[] = [];
    if (!name) problems.push("class name is missing");
    if (!levelRaw) problems.push("level is missing");
    else if (!level) problems.push(`level "${levelRaw}" should be Primary or Secondary`);
    if (teacherEmail && !teachers.has(teacherEmail)) problems.push(`no teacher at your school uses ${teacherEmail}`);
    if (problems.length) {
      errors.push({ row, message: problems.join("; ") });
      continue;
    }
    if (existing.has(normName(name))) {
      skipped.push({ row, message: `${name} already exists` });
      continue;
    }
    existing.add(normName(name));
    docs.push({
      school: schoolId,
      name,
      level: level.toLowerCase(),
      section: text(v.section, 20) || "A",
      classTeacher: teacherEmail ? teachers.get(teacherEmail) : undefined,
      description: text(v.description, 500),
      subjects: [],
      createdBy: userId,
    });
  }

  if (!ctx.dryRun && docs.length) await Class.insertMany(docs, { ordered: true });
  return result(ctx, docs.length, ctx.dryRun ? 0 : docs.length, skipped, errors);
}

// ---------------------------------------------------------------------------
// Subjects

export async function importSubjects(ctx: BulkContext, records: Rec[]): Promise<BulkResult> {
  const { schoolId, userId } = ctx;
  const existing = new Set((await Subject.find({ school: schoolId, isActive: { $ne: false } }).select("name").lean()).map((s) => normName(s.name)));
  const classes = await Class.find({ school: schoolId, isActive: { $ne: false } }).select("_id name").lean();
  const classByName = new Map(classes.map((c) => [normName(c.name), c._id]));
  const teachers = await staffByEmail(schoolId, records.map((r) => text(r.values.teacherEmail, 120)));
  const skipped: RowIssue[] = [];
  const errors: RowIssue[] = [];
  const docs = [];

  for (const { row, values: v } of records) {
    const name = text(v.name, 120);
    const teacherEmail = text(v.teacherEmail, 120).toLowerCase();
    const typeRaw = text(v.assessmentType, 20);
    const assessmentType = typeRaw ? pickOption(typeRaw, SUBJECT_ASSESSMENT_TYPES) : "Formative";
    const classText = text(v.classNames, 1000);
    const problems: string[] = [];
    if (!name) problems.push("subject name is missing");
    if (typeRaw && !assessmentType) problems.push(`assessment type "${typeRaw}" should be Formative, Summative or Both`);
    if (teacherEmail && !teachers.has(teacherEmail)) problems.push(`no teacher at your school uses ${teacherEmail}`);

    let classIds = [];
    if (/^all( classes)?$/i.test(classText.trim())) classIds = classes.map((c) => c._id);
    else if (classText) {
      const names = classText.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean);
      const unknown = names.filter((n) => !classByName.has(normName(n)));
      if (unknown.length) problems.push(`no class called ${unknown.map((n) => `"${n}"`).join(", ")}`);
      classIds = [...new Set(names.map((n) => classByName.get(normName(n))).filter(Boolean).map(String))].map((id) => new Types.ObjectId(id));
    }

    if (problems.length) {
      errors.push({ row, message: problems.join("; ") });
      continue;
    }
    if (existing.has(normName(name))) {
      skipped.push({ row, message: `${name} already exists` });
      continue;
    }
    existing.add(normName(name));
    docs.push({
      school: schoolId,
      name,
      code: text(v.code, 20),
      description: text(v.description, 500),
      classes: classIds,
      teacher: teacherEmail ? teachers.get(teacherEmail) : undefined,
      assessmentType: assessmentType.toLowerCase(),
      createdBy: userId,
    });
  }

  if (!ctx.dryRun && docs.length) await Subject.insertMany(docs, { ordered: true });
  return result(ctx, docs.length, ctx.dryRun ? 0 : docs.length, skipped, errors);
}

// ---------------------------------------------------------------------------
// Learning data (score sheet for one class)

export interface ScoreSheet {
  classId: string;
  assessmentType: string;
  date: string;
  maxScore: number;
  /** Subject column headers, in sheet order. */
  subjects: string[];
  /** Optional topics for each subject column (same order), from the sheet's "Topic" row. Older files have none. */
  topics?: string[];
  rows: { row: number; enrollmentNo: string; studentName: string; scores: string[] }[];
}

export async function importAssessments(ctx: BulkContext, sheet: ScoreSheet): Promise<BulkResult> {
  const { schoolId, userId } = ctx;
  const fail = (message: string): BulkResult => ({ success: false, dryRun: ctx.dryRun, ready: 0, created: 0, skipped: [], errors: [], message });

  const type = pickOption(sheet.assessmentType, ASSESSMENT_TYPES);
  if (!type) return fail("Choose the assessment type");
  const date = parseDateCell(sheet.date);
  if (!date) return fail("Choose the assessment date");
  const maxScore = Number(sheet.maxScore);
  if (!Number.isFinite(maxScore) || maxScore <= 0 || maxScore > 1000) return fail("The maximum score should be a number above 0");
  if (!Types.ObjectId.isValid(sheet.classId)) return fail("Choose a class");
  const schoolClass = await Class.findOne({ _id: sheet.classId, school: schoolId }).select("_id name subjects").lean();
  if (!schoolClass) return fail("That class isn't at this school");

  // Subjects: by name, anywhere at the school
  const schoolSubjects = await Subject.find({ school: schoolId, isActive: { $ne: false } }).select("_id name").lean();
  const subjectByName = new Map(schoolSubjects.map((s) => [normName(s.name), s._id]));
  const columnSubjects = sheet.subjects.map((h) => subjectByName.get(normName(h)) || null);
  const unknown = sheet.subjects.filter((h, i) => h && !columnSubjects[i]);
  if (unknown.length) return fail(`These columns don't match a subject at your school: ${unknown.join(", ")}`);
  if (!sheet.subjects.length) return fail("The sheet has no subject columns");

  // Topics from the optional "Topic" row: existing ones are used, new names are added to the subject's list
  const notes: string[] = [];
  const columnTopics: Types.ObjectId[][] = [];
  for (let i = 0; i < sheet.subjects.length; i++) {
    const names = splitTopicNames(sheet.topics?.[i]);
    const ids: Types.ObjectId[] = [];
    for (const name of names) {
      const found = await topicByName(schoolId, columnSubjects[i]!, name);
      if (found?.archived && !found.mergedInto) return fail(`Topic row, ${sheet.subjects[i]}: "${found.name}" was archived by your school leader. Remove it or choose another topic.`);
      if (found) {
        const { topic } = await findOrCreateTopic({ schoolId, subjectId: columnSubjects[i]!, name: found.name });
        ids.push(topic._id);
        continue;
      }
      notes.push(`New topic for ${sheet.subjects[i]}: ${name}`);
      if (!ctx.dryRun) ids.push((await findOrCreateTopic({ schoolId, subjectId: columnSubjects[i]!, name, userId })).topic._id);
    }
    columnTopics[i] = ids;
  }

  const students = await Student.find({ school: schoolId, isActive: { $ne: false } }).select("_id firstName lastName enrollmentNo class").lean();
  const byEnrolment = new Map(students.map((s) => [String(s.enrollmentNo || "").toUpperCase(), s]));
  const inClassByName = new Map(students.filter((s) => String(s.class) === String(schoolClass._id)).map((s) => [normName(`${s.firstName} ${s.lastName}`), s]));

  const { week, year } = isoWeek(date);
  const { gradeScale } = await getSchoolScoring(schoolId);
  const dayStart = new Date(`${date}T00:00:00Z`);
  const dayEnd = new Date(dayStart.getTime() + 86400000);
  const existing = new Set(
    (
      await Assessment.find({ school: schoolId, class: schoolClass._id, assessmentType: type.toLowerCase(), date: { $gte: dayStart, $lt: dayEnd } })
        .select("student subject")
        .lean()
    ).map((a) => `${a.student}|${a.subject}`)
  );

  const skipped: RowIssue[] = [];
  const errors: RowIssue[] = [];
  const docs = [];

  for (const r of sheet.rows) {
    const enrol = String(r.enrollmentNo || "").trim().toUpperCase();
    const student = (enrol && byEnrolment.get(enrol)) || (!enrol ? inClassByName.get(normName(r.studentName)) : undefined);
    const filled = r.scores.map((s, i) => ({ raw: cellText(s), i })).filter((s) => s.raw !== "");
    if (!filled.length) continue; // nothing entered for this student
    if (!student) {
      errors.push({ row: r.row, message: enrol ? `no student with enrolment number ${enrol}` : `couldn't find "${r.studentName}" in ${schoolClass.name}` });
      continue;
    }
    if (String(student.class) !== String(schoolClass._id)) {
      errors.push({ row: r.row, message: `${student.firstName} ${student.lastName} isn't in ${schoolClass.name}` });
      continue;
    }
    const bad = filled.filter(({ raw }) => !/^\d+(\.\d+)?$/.test(raw) || Number(raw) > maxScore);
    if (bad.length) {
      errors.push({
        row: r.row,
        message: bad.map(({ raw, i }) => `${sheet.subjects[i]}: "${raw}" should be a number from 0 to ${maxScore}`).join("; "),
      });
      continue;
    }
    let skippedHere = 0;
    for (const { raw, i } of filled) {
      const subjectId = columnSubjects[i];
      if (existing.has(`${student._id}|${subjectId}`)) {
        skippedHere++;
        continue;
      }
      existing.add(`${student._id}|${subjectId}`);
      const score = Number(raw);
      docs.push({
        student: student._id,
        subject: subjectId,
        class: schoolClass._id,
        school: schoolId,
        week,
        year,
        date: dayStart,
        score,
        maxScore,
        percentage: parseFloat(((score / maxScore) * 100).toFixed(2)),
        gradeLevel: gradeFromPercent((score / maxScore) * 100, gradeScale),
        assessmentType: type.toLowerCase(),
        teacher: userId,
        updatedBy: userId,
        ...(columnTopics[i]?.length ? { topics: columnTopics[i] } : {}),
      });
    }
    if (skippedHere) skipped.push({ row: r.row, message: `${skippedHere} score${skippedHere === 1 ? "" : "s"} for ${student.firstName} ${student.lastName} already recorded for this ${type.toLowerCase()} on this date` });
  }

  if (!ctx.dryRun && docs.length) {
    await Assessment.insertMany(docs, { ordered: true });
    // Refresh each student's subject trend, a few at a time
    const pairs = [...new Map(docs.map((d) => [`${d.student}|${d.subject}`, d])).values()];
    for (let i = 0; i < pairs.length; i += 10) {
      await Promise.all(
        pairs.slice(i, i + 10).map((d) => refreshTrend({ studentId: d.student, subjectId: d.subject, schoolId, classId: d.class, year }))
      );
    }
  }
  return { ...result(ctx, docs.length, ctx.dryRun ? 0 : docs.length, skipped, errors), ...(notes.length ? { notes } : {}) };
}
