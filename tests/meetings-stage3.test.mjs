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

const M = await import("../src/utils/meetings.ts");
const E = await import("../src/app/server/templates/meetingEmailTemplates.ts");

test("a meeting record: whether the family came, and tidied notes", () => {
  assert.deepEqual(M.readRecord({ outcome: "attended" }), { outcome: "attended" });
  assert.deepEqual(M.readRecord({ outcome: "no-show", notes: "" }), { outcome: "no-show", notes: "" });
  assert.deepEqual(M.readRecord({ outcome: "" }), { outcome: "" });
  assert.deepEqual(M.readRecord({ notes: "  Reading is improving.  \r\n\r\n\r\n\r\nPractise spelling at home.   " }), { notes: "Reading is improving.\n\nPractise spelling at home." });
  assert.deepEqual(M.readRecord({ notes: null }), { notes: "" });
  assert.throws(() => M.readRecord({ outcome: "late" }), /Say whether the family came/);
  assert.throws(() => M.readRecord({ notes: 42 }), /Notes must be text/);
  assert.throws(() => M.readRecord({ notes: "x".repeat(M.NOTES_MAX + 1) }), /up to 2000 characters/);
  assert.equal(M.readRecord({ notes: "x".repeat(M.NOTES_MAX) }).notes.length, M.NOTES_MAX);
  assert.throws(() => M.readRecord({}), /Nothing to save/);
  assert.throws(() => M.readRecord(null), /Nothing to save/);
  assert.deepEqual(M.OUTCOME_LABELS, { attended: "Attended", "no-show": "Didn't come" });
});

test("the parent is told notes are ready, without the notes themselves", () => {
  assert.deepEqual(M.notesText({ teacher: "Mrs Bello", child: "Ada Adeyemi", date: "2027-01-15" }), {
    title: "Notes from your meeting",
    body: "Mrs Bello wrote notes from your meeting about Ada on Fri 15 Jan. Tap to read them.",
  });
  const e = E.notesEmail({ schoolName: "Holy <Kids>", parentName: "Mrs Adeyemi", title: "Spring PTA", dateLabel: "Friday 15 January", teacher: "Mrs Bello", child: "Ada Adeyemi", url: "https://example.com/dashboard/meetings?day=1" });
  assert.equal(e.subject, "Notes from your meeting with Mrs Bello");
  assert.match(e.html, /Holy &lt;Kids&gt;/);
  assert.match(e.text, /Read the notes: https:\/\/example\.com\/dashboard\/meetings\?day=1/);
  assert.match(e.text, /Sign in to KiddiesCheck to read them/);
});
