import ExamAttempt from "@/app/server/models/ExamAttempt";
import Assessment from "@/app/server/models/Assessment";
import { getSchoolScoring } from "@/app/server/lib/schoolScoring";
import { gradeFromPercent } from "@/utils/assessmentScoring";

export function examAssessmentRemarks(examTitle: string) {
  return `Auto-graded CBT exam: ${examTitle}`;
}

export const isTheory = (q: { type?: string }) => q.type === "theory";

function isoWeek(date: Date) {
  const target = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNumber = (target.getUTCDay() + 6) % 7;
  target.setUTCDate(target.getUTCDate() - dayNumber + 3);
  const firstThursday = new Date(Date.UTC(target.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((Number(target) - Number(firstThursday)) / 86400000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
}

type AnswerLike = { question: { toString(): string }; selectedOptionId?: { toString(): string } | null; text?: string | null; marksAwarded?: number | null };
type QuestionLike = { _id: { toString(): string }; type?: string; marks: number; options: { _id: { toString(): string }; isCorrect?: boolean }[] };

/**
 * Scores an attempt against the exam's current questions. Objective questions are marked
 * automatically. A theory question counts once a teacher has given it a mark; a blank theory
 * answer scores 0 without needing a teacher. `pendingTheory` is how many answers still need marking.
 */
export function scoreAttempt(attempt: { answers: AnswerLike[] }, questions: QuestionLike[]) {
  const answerByQuestion = new Map(attempt.answers.map((a) => [a.question.toString(), a]));
  let objectiveScore = 0;
  let objectiveMax = 0;
  let theoryScore = 0;
  let theoryMax = 0;
  let pendingTheory = 0;

  for (const q of questions) {
    const answer = answerByQuestion.get(q._id.toString());
    if (isTheory(q)) {
      theoryMax += q.marks;
      if (!answer?.text?.trim()) continue; // blank: 0, nothing to mark
      if (answer.marksAwarded == null) pendingTheory++;
      else theoryScore += Math.min(answer.marksAwarded, q.marks);
      continue;
    }
    objectiveMax += q.marks;
    const selected = answer?.selectedOptionId?.toString();
    const correct = q.options.find((o) => o.isCorrect);
    if (selected && correct && correct._id.toString() === selected) objectiveScore += q.marks;
  }

  const score = objectiveScore + theoryScore;
  const maxScore = objectiveMax + theoryMax;
  const percentageScore = maxScore > 0 ? Math.round((score / maxScore) * 10000) / 100 : 0;
  return { score, maxScore, percentageScore, objectiveScore, objectiveMax, theoryScore, theoryMax, pendingTheory, hasTheory: theoryMax > 0 };
}

type ExamLike = { _id: unknown; title: string; subject: unknown; class: unknown; school: unknown; createdBy?: unknown };
type AttemptDoc = InstanceType<typeof ExamAttempt>;

/**
 * Brings an attempt's score and status up to date (after submitting, marking, or an answer-key
 * correction). When every answer has a mark the attempt is "graded" and its report-card
 * Assessment is written or updated; until then it stays "submitted" and parents don't see it.
 * `previousTitle` finds Assessments written before they were linked to their attempt.
 */
export async function finishAttempt(attempt: AttemptDoc, exam: ExamLike, questions: QuestionLike[], previousTitle?: string) {
  const result = scoreAttempt(attempt, questions);
  attempt.score = result.score;
  attempt.maxScore = result.maxScore;
  attempt.objectiveScore = result.hasTheory ? result.objectiveScore : null;
  attempt.objectiveMax = result.hasTheory ? result.objectiveMax : null;
  attempt.theoryScore = result.hasTheory ? result.theoryScore : null;
  attempt.theoryMax = result.hasTheory ? result.theoryMax : null;
  const complete = result.pendingTheory === 0;
  attempt.status = complete ? "graded" : "submitted";
  if (complete && result.hasTheory && !attempt.markedAt) attempt.markedAt = new Date();
  await attempt.save();

  if (complete) {
    const when = attempt.submittedAt ? new Date(attempt.submittedAt) : new Date();
    const gradeLevel = gradeFromPercent(result.percentageScore, (await getSchoolScoring(exam.school)).gradeScale);
    const existing =
      (await Assessment.findOne({ examAttempt: attempt._id })) ||
      (previousTitle
        ? await Assessment.findOne({
            student: attempt.student,
            school: exam.school,
            subject: exam.subject,
            assessmentType: "exam",
            remarks: examAssessmentRemarks(previousTitle),
            date: attempt.submittedAt,
          })
        : null);
    if (existing) {
      existing.set({
        examAttempt: attempt._id,
        score: result.percentageScore,
        percentage: result.percentageScore,
        gradeLevel,
        remarks: examAssessmentRemarks(exam.title),
        updatedAt: new Date(),
      });
      await existing.save();
    } else {
      await Assessment.create({
        student: attempt.student,
        subject: exam.subject,
        class: exam.class,
        school: exam.school,
        week: isoWeek(when),
        year: when.getFullYear(),
        date: when,
        score: result.percentageScore,
        maxScore: 100,
        gradeLevel,
        remarks: examAssessmentRemarks(exam.title),
        assessmentType: "exam",
        teacher: exam.createdBy,
        examAttempt: attempt._id,
      });
    }
  } else {
    // Re-opened for marking (e.g. a question became theory-marked again): hide the old result
    await Assessment.deleteOne({ examAttempt: attempt._id });
  }
  return { ...result, complete };
}

/**
 * Re-scores every submitted attempt after the answer key or marks were corrected, keeping the
 * matching report-card Assessment in step. Returns how many scores changed.
 */
export async function regradeExamAttempts(exam: ExamLike, questions: QuestionLike[], previousTitle: string) {
  const attempts = await ExamAttempt.find({ exam: exam._id, status: { $in: ["submitted", "graded"] } });
  let regraded = 0;
  for (const attempt of attempts) {
    const before = `${attempt.score}/${attempt.maxScore}/${attempt.status}`;
    const r = scoreAttempt(attempt, questions);
    const after = `${r.score}/${r.maxScore}/${r.pendingTheory ? "submitted" : "graded"}`;
    if (before === after && previousTitle === exam.title) continue;
    await finishAttempt(attempt, exam, questions, previousTitle);
    if (before !== after) regraded++;
  }
  return regraded;
}
