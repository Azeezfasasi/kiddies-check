import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

// Let Node's TypeScript support follow "./x" imports to "./x.ts" (the app's bundler does this itself)
register(
  "data:text/javascript," +
    encodeURIComponent(
      "export async function resolve(s, c, n) { try { return await n(s, c); } catch (e) { if (/^\\.\\.?\\//.test(s) && !/\\.[cm]?[jt]s$/.test(s)) return n(s + '.ts', c); throw e; } }"
    ),
  import.meta.url
);

const A = await import("../src/utils/pushAlerts.ts");
const P = await import("../src/utils/push.ts");

// Lock screen: never a score, an amount (₦ or digits with a currency) or a surname
const noPrivateBits = (t) => {
  assert.doesNotMatch(t.body + t.title, /₦|NGN|\bscore\b|%/i);
  assert.ok(t.title.length <= 60 && t.body.length <= 140, `too long: ${t.title} / ${t.body}`);
};

test("report card alerts: first names only, brothers and sisters together", () => {
  assert.deepEqual(A.reportCardAlertText(["Tolu Adeyemi"]), { title: "Report card ready", body: "Tolu's report card is ready. Tap to view it." });
  assert.equal(A.reportCardAlertText(["Tolu", "Ade"]).body, "Report cards for Tolu and Ade are ready. Tap to view them.");
  assert.equal(A.reportCardAlertText(["Ada Ike", "Ada Ali"]).body, "Report cards for 2 of your children are ready. Tap to view them.");
  noPrivateBits(A.reportCardAlertText(["Tolu"]));
});

test("CBT alerts name the exam, never the score; long titles are cut", () => {
  assert.deepEqual(A.cbtAlertText(["Tolu"], "Maths Test"), { title: "CBT result ready", body: "Tolu's result for Maths Test is ready. Tap to view it." });
  assert.equal(A.cbtAlertText(["Tolu", "Ade"], "Maths Test").body, "Results for Tolu and Ade are ready: Maths Test. Tap to view them.");
  assert.equal(A.cbtAlertText(["Tolu"], "").body, "Tolu's result for a CBT exam is ready. Tap to view it.");
  const long = A.cbtAlertText(["Tolu"], "A very long exam title that goes on and on and on forever");
  assert.match(long.body, /…/);
  noPrivateBits(long);
});

test("fee reminders: when it's due, never the amount", () => {
  const today = "2026-12-28";
  assert.deepEqual(A.feeAlertText(["Tolu"], ["2027-01-04"], today), { title: "School fees reminder", body: "Tolu's school fees are due on 4 Jan. Tap to view the bill." });
  assert.equal(A.feeAlertText(["Tolu"], [today], today).body, "Tolu's school fees are due today. Tap to view the bill.");
  assert.equal(A.feeAlertText(["Tolu"], ["2026-12-21"], today).body, "Tolu's school fees were due on 21 Dec. Tap to view the bill.");
  assert.equal(A.feeAlertText(["Tolu", "Ade"], ["2027-01-04", "2027-01-04"], today).body, "School fees for Tolu and Ade are due on 4 Jan. Tap to view the bills.");
  assert.equal(A.feeAlertText(["Tolu", "Ade"], ["2027-01-04", "2026-12-28"], today).body, "School fees for Tolu and Ade are due. Tap to view the bills.");
  noPrivateBits(A.feeAlertText(["Tolu"], ["2027-01-04"], today));
});

test("parent alerts open that child's panel (several children: the children page)", () => {
  assert.equal(A.childLink(["abc"], "report-cards"), "/dashboard/my-children?child=abc&view=report-cards");
  assert.equal(A.childLink(["abc"], "results"), "/dashboard/my-children?child=abc&view=results");
  assert.equal(A.childLink(["a", "b"], "fees"), "/dashboard/my-children?view=fees");
  assert.equal(A.childAttendanceLink(["abc"]), "/dashboard/my-children?child=abc&view=attendance");
  // Every link stays on our own site
  for (const url of [A.childLink(["abc"], "fees"), A.feedbackLink("abc"), "/dashboard/staff-attendance"]) assert.equal(P.safeLink(url), url);
});

test("feedback replies: the pupil's first name, never the reply; several combine", () => {
  assert.deepEqual(A.feedbackReplyText(1, "Tolu Adeyemi"), { title: "Feedback reply", body: "New reply on feedback about Tolu. Tap to read it." });
  assert.equal(A.feedbackReplyText(3, "Tolu").body, "3 new replies on feedback about Tolu. Tap to read them.");
  assert.equal(A.feedbackLink("abc"), "/dashboard/all-students?student=abc&view=feedback");
});

test("staff reminders and summaries", () => {
  assert.equal(A.signInReminderText("Example School").body, "You haven't signed in at Example School yet today. Tap to sign in.");
  assert.equal(A.signInSummaryText(1).body, "1 teacher hasn't signed in yet today. Tap to see who.");
  assert.equal(A.signInSummaryText(4).body, "4 teachers haven't signed in yet today. Tap to see who.");
  assert.equal(A.attendanceReminderText(["Primary 2 A"]).body, "Attendance for Primary 2 A isn't marked yet today. Tap to mark it.");
  assert.equal(A.attendanceReminderText(["P1", "P2"]).body, "Attendance for 2 classes isn't marked yet today. Tap to mark it.");
  assert.equal(A.attendanceSummaryText(1).body, "1 class hasn't marked attendance yet today. Tap to see the register.");
  assert.equal(A.attendanceSummaryText(3).body, "3 classes haven't marked attendance yet today. Tap to see the register.");
});

test("stars and admin alerts carry no names", () => {
  assert.equal(A.teacherOfWeekText("Example School").title, "You're Teacher of the week!");
  assert.equal(A.starsOutText("Example School").body, "This week's stars are out at Example School. Tap to see them.");
  assert.equal(A.schoolOfWeekText().body, "School of the week is out. Tap to see it.");
  assert.equal(A.registrationAlertText(1).title, "New registration");
  assert.equal(A.registrationAlertText(2).body, "2 new registrations are waiting for approval. Tap to review them.");
  assert.equal(A.demoRequestText(1).body, "A school asked for a demo. Tap to view the request.");
  assert.equal(A.demoRequestText(3).title, "New demo requests");
});

test("each stage 4 alert goes only to the roles that can choose it", () => {
  assert.equal(P.wantsPush({}, "parent", "report-cards"), true);
  assert.equal(P.wantsPush({}, "teacher", "report-cards"), false);
  assert.equal(P.wantsPush({}, "teacher", "feedback"), true);
  assert.equal(P.wantsPush({}, "parent", "feedback"), false);
  assert.equal(P.wantsPush({}, "teacher", "sign-in-reminder"), true);
  assert.equal(P.wantsPush({}, "school-leader", "staff-summary"), true);
  assert.equal(P.wantsPush({}, "teacher", "staff-summary"), false);
  assert.equal(P.wantsPush({}, "admin", "registrations"), true);
  assert.equal(P.wantsPush({}, "school-leader", "registrations"), false);
  assert.equal(P.wantsPush({ alerts: { fees: false } }, "parent", "fees"), false, "the person's own choice");
  assert.equal(P.wantsPush({ enabled: false }, "parent", "cbt"), false);
});

test("results wait 10 minutes and expire after three days", () => {
  assert.equal(A.RESULT_WAIT_MS, 10 * 60_000);
  assert.equal(A.RESULT_TTL_MS, 3 * 86_400_000);
});
