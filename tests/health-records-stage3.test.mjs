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

const SB = await import("../src/utils/sickBay.ts");
const P = await import("../src/utils/push.ts");

const NOW = new Date("2026-12-27T11:00:00Z");

test("a visit needs what was wrong; times can't be in the future or over a week old", () => {
  assert.throws(() => SB.readSickBayEntry({ kind: "visit" }, NOW), /Say what was wrong/);
  assert.throws(() => SB.readSickBayEntry({ complaint: "Headache", at: "2026-12-27T12:00:00Z" }, NOW), /in the future/);
  assert.throws(() => SB.readSickBayEntry({ complaint: "Headache", at: "2026-12-10T10:00:00Z" }, NOW), /more than a week ago/);
  assert.throws(() => SB.readSickBayEntry({ complaint: "Headache", at: "soon" }, NOW), /Check the time/);
  const e = SB.readSickBayEntry({ complaint: "  Headache  ", at: "2026-12-27T10:15:00Z", temperature: "37,84", outcome: "rested", tellParent: false }, NOW);
  assert.deepEqual({ ...e }, {
    kind: "visit", at: "2026-12-27T10:15:00.000Z", complaint: "Headache", temperature: 37.8, action: "", medicines: [], outcome: "rested", notes: "", tellParent: false,
  });
  assert.equal(SB.readSickBayEntry({ complaint: "x", outcome: "nonsense" }, NOW).outcome, "class");
});

test("temperatures are checked", () => {
  for (const bad of ["hot", "29.9", "45.1"]) assert.throws(() => SB.readSickBayEntry({ complaint: "x", temperature: bad }, NOW), /temperature/, bad);
  assert.equal(SB.readSickBayEntry({ complaint: "x", temperature: "" }, NOW).temperature, null);
});

test("medicine entries need a medicine, and the parent is always told about medicine or leaving school", () => {
  assert.throws(() => SB.readSickBayEntry({ kind: "medicine", medicines: [{ name: " " }] }, NOW), /Add the medicine/);
  const m = SB.readSickBayEntry({ kind: "medicine", medicines: [{ name: "Inhaler", dose: "2 puffs" }], tellParent: false, outcome: "home" }, NOW);
  assert.equal(m.tellParent, true);
  assert.equal(m.outcome, "class", "a medicine entry has no outcome");
  assert.equal(m.medicines[0].at, NOW.toISOString(), "a dose defaults to the entry's time");
  assert.equal(SB.readSickBayEntry({ complaint: "x", outcome: "home", tellParent: false }, NOW).tellParent, true);
  assert.equal(SB.readSickBayEntry({ complaint: "x", medicines: [{ name: "Paracetamol" }], tellParent: false }, NOW).tellParent, true);
  assert.throws(() => SB.readSickBayEntry({ kind: "medicine", medicines: Array.from({ length: 11 }, () => ({ name: "A" })) }, NOW), /up to 10/);
});

test("warnings: a medicine like an allergy, or the same medicine again within 4 hours", () => {
  const allergies = [{ name: "Penicillin", severity: "severe" }, { name: "Peanuts", severity: "mild" }];
  const recent = [{ name: "Paracetamol syrup", at: "2026-12-27T09:00:00Z", by: "Mrs Ade" }, { name: "Ibuprofen", at: "2026-12-27T05:30:00Z" }];
  const w = SB.medicineWarnings({ firstName: "Ada", medicines: [{ name: "Penicillin V", at: "2026-12-27T11:00:00Z" }, { name: "Paracetamol 5ml", at: "2026-12-27T11:00:00Z" }, { name: "Ibuprofen", at: "2026-12-27T11:00:00Z" }], allergies, recent, timeZone: "Africa/Lagos" });
  assert.deepEqual(w, ["Ada is allergic to Penicillin (severe). Check before giving Penicillin V.", "Paracetamol syrup was already given at 10:00 by Mrs Ade."]);
  assert.deepEqual(SB.medicineWarnings({ firstName: "Ada", medicines: [{ name: "Inhaler" }], allergies, recent: [] }), []);
  assert.equal(SB.medicineKey("Paracetamol 500mg"), SB.medicineKey("paracetamol"));
  // Two staff giving the same dose a minute apart is exactly the case to catch
  assert.equal(SB.medicineWarnings({ firstName: "Ada", medicines: [{ name: "Paracetamol", at: "2026-12-27T09:00:30Z" }], allergies: [], recent: [{ name: "Paracetamol", at: "2026-12-27T09:00:00Z" }] }).length, 1);
});

test("parent alerts never name the illness or the medicine", () => {
  const visit = SB.sickBayAlertText({ kind: "visit", outcome: "class", firstName: "Ada Adeyemi", time: "10:15" });
  assert.deepEqual(visit, { title: "Sick bay visit", body: "Ada visited the sick bay at 10:15 and is back in class. Tap for details." });
  assert.equal(SB.sickBayAlertText({ kind: "medicine", outcome: "class", firstName: "Ada", time: "12:30" }).body, "Ada was given medicine at school at 12:30. Tap for details.");
  assert.equal(SB.sickBayAlertText({ kind: "visit", outcome: "home", firstName: "Ada", time: "" }).title, "Please call the school");
  assert.equal(SB.sickBayAlertText({ kind: "visit", outcome: "hospital", firstName: "Ada", time: "" }).body, "Please call the school about Ada now. Tap for details.");
  assert.match(SB.leftSchoolText({ outcome: "home", firstName: "Ada Adeyemi" }).body, /^Ada is going home unwell/);
  assert.equal(SB.clock("2026-12-27T09:05:00Z", "Africa/Lagos"), "10:05");
});

test("only parents and teachers can choose sick bay alerts", () => {
  for (const role of ["parent", "teacher", "learning-specialist"]) assert.equal(P.wantsPush(null, role, "sick-bay"), true, role);
  for (const role of ["school-leader", "admin", "bursar"]) assert.equal(P.wantsPush(null, role, "sick-bay"), false, role);
});

test("a one-line summary for lists", () => {
  assert.equal(SB.entrySummary({ kind: "visit", complaint: "Headache", temperature: 37.8, medicines: [{ name: "Paracetamol", dose: "5ml", at: "" }], outcome: "home" }), "Headache · 37.8°C · Paracetamol 5ml · Sent home");
  assert.equal(SB.entrySummary({ kind: "medicine", complaint: "", temperature: null, medicines: [{ name: "Inhaler", dose: "", at: "" }], outcome: "class" }), "Inhaler");
});
