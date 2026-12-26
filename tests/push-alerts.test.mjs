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

const T = await import("../src/utils/alertTiming.ts");
const A = await import("../src/utils/pushAlerts.ts");
const D = await import("../src/utils/whatsappDelivery.ts");

// Lagos is UTC+1: 09:00 Lagos = 08:00Z
const lagos = (ymd, hh, mm = 0) => new Date(Date.parse(`${ymd}T00:00:00Z`) - 3_600_000 + (hh * 60 + mm) * 60_000);
const DAY = "2026-12-28";

test("absence waits 15 minutes before it can go", () => {
  assert.equal(T.absenceSendAt(lagos(DAY, 9), DAY).toISOString(), lagos(DAY, 9, 15).toISOString());
});

test("absence never goes between 8pm and 7am: early marks wait for 7am, late ones are dropped", () => {
  assert.equal(T.absenceSendAt(lagos(DAY, 6, 30), DAY).toISOString(), lagos(DAY, 7).toISOString());
  assert.equal(T.absenceSendAt(lagos(DAY, 6, 50), DAY).toISOString(), lagos(DAY, 7, 5).toISOString());
  assert.equal(T.absenceSendAt(lagos(DAY, 19, 40), DAY).toISOString(), lagos(DAY, 19, 55).toISOString());
  assert.equal(T.absenceSendAt(lagos(DAY, 19, 50), DAY), null);
  assert.equal(T.absenceSendAt(lagos(DAY, 21), DAY), null);
  assert.equal(T.absenceExpiresAt(DAY).toISOString(), lagos(DAY, 20).toISOString());
});

test("messages: the phone notification is held until 7am at night, sent straight away by day", () => {
  assert.equal(T.pushHeldUntil(lagos(DAY, 14)), null);
  assert.equal(T.pushHeldUntil(lagos(DAY, 21)).toISOString(), lagos("2026-12-29", 7).toISOString());
  assert.equal(T.pushHeldUntil(lagos(DAY, 5)).toISOString(), lagos(DAY, 7).toISOString());
  assert.equal(T.pushHeldUntil(lagos(DAY, 7)), null);
  assert.equal(T.pushHeldUntil(lagos(DAY, 20)).toISOString(), lagos("2026-12-29", 7).toISOString());
});

test("absence wording: first names only, brothers and sisters together", () => {
  assert.deepEqual(A.absenceAlertText(["Tolu"]), { title: "Attendance alert", body: "Tolu was marked absent today. Tap for details." });
  assert.deepEqual(A.absenceAlertText(["Tolulope Adeyemi"]).body, "Tolulope was marked absent today. Tap for details.");
  assert.equal(A.absenceAlertText(["Tolu Ade", "Ade Ola"]).body, "Tolu and Ade were marked absent today. Tap for details.");
  assert.equal(A.absenceAlertText(["Tolu", "Ade", "Bisi"]).body, "Tolu, Ade and Bisi were marked absent today. Tap for details.");
  assert.equal(A.absenceAlertText([""]).body, "your child was marked absent today. Tap for details.");
  assert.equal(A.absenceAlertText(["Ada Ike", "Ada Ali"]).body, "2 of your children were marked absent today. Tap for details.");
  assert.deepEqual(A.absenceCorrectionText("Tolu Adeyemi"), { title: "Attendance update", body: "Tolu's record was corrected today." });
});

test("message wording: the school only, never the subject or text; several combine", () => {
  assert.deepEqual(A.messageAlertText(1, "Example School"), { title: "New message from Example School.", body: "Tap to read it in your inbox." });
  assert.deepEqual(A.messageAlertText(3, "Example School"), { title: "3 new messages from Example School.", body: "Tap to read them in your inbox." });
  assert.equal(A.messageAlertText(1, "").title, "New message from your school.");
});

test("an absence alert opens that child's attendance (several children: the children page)", () => {
  assert.equal(A.childAttendanceLink(["6b09fb3ec6f3761da48951f2"]), "/dashboard/my-children?child=6b09fb3ec6f3761da48951f2&view=attendance");
  assert.equal(A.childAttendanceLink(["a", "b"]), "/dashboard/my-children?view=attendance");
  assert.equal(A.childAttendanceLink(["a", "a"]), "/dashboard/my-children?child=a&view=attendance");
});

test("quiet hours are 8pm to 7am Lagos time", () => {
  assert.equal(D.inQuietHours(lagos(DAY, 19, 59)), false);
  assert.equal(D.inQuietHours(lagos(DAY, 20)), true);
  assert.equal(D.inQuietHours(lagos(DAY, 6, 59)), true);
  assert.equal(D.inQuietHours(lagos(DAY, 7)), false);
});
