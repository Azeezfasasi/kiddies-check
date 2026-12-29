import { test } from "node:test";
import assert from "node:assert/strict";

const A = await import("../src/utils/admissions.ts");
const E = await import("../src/app/server/templates/admissionEmailTemplates.ts");

let n = 0;
const newId = () => `new${n++}`;
const CLASSES = [
  { id: "c1", name: "Primary 1" },
  { id: "c2", name: "Primary 2" },
];
const good = () => ({
  childFirstName: "Ada",
  childLastName: "Obi",
  dateOfBirth: "2019-03-04",
  gender: "Female",
  classWanted: "c2",
  parentName: "Ngozi Obi",
  parentEmail: "Ngozi@Example.com",
  parentPhone: "+234 801 234 5678",
});
const today = new Date("2026-12-28T12:00:00Z");

test("old statuses move to the new steps", () => {
  assert.equal(A.normalStatus("pending"), "applied");
  assert.equal(A.normalStatus("approved"), "enrolled");
  assert.equal(A.normalStatus("rejected"), "not-admitted");
  assert.equal(A.normalStatus("waiting"), "waiting");
  assert.equal(A.normalStatus("nonsense"), "applied");
});

test("the family's progress shows the waiting list only when they're on it", () => {
  const keys = (s) => A.progressSteps(s).map((x) => x.key);
  assert.deepEqual(keys("applied"), ["applied", "interview", "interviewed", "admitted", "enrolled"]);
  assert.deepEqual(keys("waiting"), ["applied", "interview", "interviewed", "waiting", "admitted", "enrolled"]);
  assert.deepEqual(A.progressSteps("interviewed").map((x) => x.state), ["done", "done", "current", "todo", "todo"]);
  assert.ok(A.progressSteps("enrolled").every((x) => x.state === "done"));
  assert.deepEqual(A.progressSteps("not-admitted"), []);
});

test("a school can turn default questions off, but not the ones it needs to reply", () => {
  const qs = A.defaultQuestions().map((q) => ({ ...q, enabled: false, required: false }));
  const out = A.readQuestions(qs, newId);
  for (const key of ["childFirstName", "childLastName", "parentName", "parentEmail"]) {
    const q = out.find((x) => x.id === key);
    assert.equal(q.enabled, true, key);
    assert.equal(q.required, true, key);
  }
  assert.equal(out.find((x) => x.id === "homeAddress").enabled, false);
  assert.equal(out.find((x) => x.id === "dateOfBirth").required, false);
});

test("default questions keep their kind of answer; wording can change", () => {
  const qs = A.defaultQuestions().map((q) => (q.id === "dateOfBirth" ? { ...q, type: "short", label: "  Child's birthday  " } : q));
  const q = A.readQuestions(qs, newId).find((x) => x.id === "dateOfBirth");
  assert.equal(q.type, "date");
  assert.equal(q.label, "Child's birthday");
});

test("a default question left out of the list comes back, turned off unless it's required", () => {
  const out = A.readQuestions(A.defaultQuestions().filter((q) => q.id !== "homeAddress" && q.id !== "parentEmail"), newId);
  assert.equal(out.length, A.defaultQuestions().length);
  assert.equal(out.find((x) => x.id === "homeAddress").enabled, false);
  assert.equal(out.find((x) => x.id === "parentEmail").enabled, true);
});

test("a school's own questions are checked", () => {
  const base = A.defaultQuestions();
  const add = (q) => A.readQuestions([...base, q], newId);
  assert.throws(() => add({ label: "Siblings?", type: "choice", options: ["Yes"] }), /at least two choices/);
  assert.throws(() => add({ label: "Siblings?", type: "file" }), /Pick what kind/);
  assert.throws(() => add({ label: "   ", type: "short" }), /needs a title/);
  const out = add({ id: "parentEmail", label: "Religion", type: "choice", options: ["Christian", "Muslim", "christian", "Other"], required: true });
  const q = out.find((x) => x.label === "Religion");
  assert.notEqual(q.id, "parentEmail", "a question can't take a default question's id");
  assert.deepEqual(q.options, ["Christian", "Muslim", "Other"], "repeated choices are dropped");
  assert.equal(q.section, "other");
  const many = Array.from({ length: A.LIMITS.questions + 1 }, (_, i) => ({ label: `Q${i}`, type: "short" }));
  assert.throws(() => A.readQuestions([...base, ...many], newId), /up to 40/);
});

test("a family's answers are read into the application", () => {
  const extra = { id: "q1", label: "Any siblings here?", type: "yesno", required: true, enabled: true, section: "other" };
  const multi = { id: "q2", label: "Clubs", type: "checkboxes", options: ["Chess", "Music"], required: false, enabled: true, section: "other" };
  const qs = [...A.defaultQuestions(), extra, multi];
  const { fields, answers } = A.readApplication(qs, { ...good(), q1: "no", q2: ["Music", "Bogus", "Music"] }, CLASSES, today);
  assert.equal(fields.firstName, "Ada");
  assert.equal(fields.parentEmail, "ngozi@example.com");
  assert.equal(fields.gender, "female");
  assert.equal(fields.classId, "c2");
  assert.equal(fields.className, "Primary 2");
  assert.equal(fields.dateOfBirth.toISOString().slice(0, 10), "2019-03-04");
  assert.deepEqual(answers, [
    { questionId: "q1", label: "Any siblings here?", type: "yesno", value: false },
    { questionId: "q2", label: "Clubs", type: "checkboxes", value: ["Music"] },
  ]);
  assert.equal(A.answerText(answers[0]), "No");
  assert.equal(A.answerText(answers[1]), "Music");
});

test("missing and wrong answers are refused with a clear message", () => {
  const qs = A.defaultQuestions();
  const read = (patch) => A.readApplication(qs, { ...good(), ...patch }, CLASSES, today);
  assert.throws(() => read({ childFirstName: " " }), /Child's first name/);
  assert.throws(() => read({ parentEmail: "ngozi@" }), /email address/);
  assert.throws(() => read({ parentPhone: "call me" }), /phone number/);
  assert.throws(() => read({ dateOfBirth: "2019-02-30" }), /real date/);
  assert.throws(() => read({ dateOfBirth: "2027-01-05" }), /future/);
  assert.throws(() => read({ dateOfBirth: "1990-01-01" }), /check the date of birth/);
  assert.throws(() => read({ classWanted: "c9" }), /Pick one of the classes/);
  assert.throws(() => read({ gender: "Robot" }), /Pick one of the choices/);
  // A question the school turned off is ignored, even if sent
  const off = qs.map((q) => (q.id === "parentPhone" ? { ...q, enabled: false } : q));
  assert.equal(A.readApplication(off, { ...good(), parentPhone: "bad" }, CLASSES, today).fields.parentPhone, undefined);
});

test("long answers are trimmed to size", () => {
  const { fields } = A.readApplication(A.defaultQuestions(), { ...good(), homeAddress: "12 Main St\r\n\r\n\r\n\r\nIkeja " + "x".repeat(3000) }, CLASSES, today);
  assert.ok(fields.homeAddress.startsWith("12 Main St\n\nIkeja"));
  assert.equal(fields.homeAddress.length, A.LIMITS.long);
});

test("web address names", () => {
  assert.equal(A.slugify("Holy Kids School"), "holy-kids-school");
  assert.equal(A.slugify("  St. Mary's & Co. Académie "), "st-mary-s-and-co-academie");
  assert.equal(A.slugify("!!!"), "school");
  assert.ok(A.isSlug("holy-kids-school"));
  for (const bad of ["Holy", "-holy", "holy-", "ho--ly", "", "a".repeat(61), "holy kids"]) assert.equal(A.isSlug(bad), false, bad);
});

test("documents are checked by what's inside, not their name", () => {
  const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]);
  const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2]);
  const exe = new Uint8Array([0x4d, 0x5a, 0x90, 0]);
  assert.equal(A.fileProblem("birthCertificate", pdf), null);
  assert.equal(A.fileProblem("birthCertificate", jpg), null);
  assert.match(A.fileProblem("photo", pdf), /JPG, PNG or WebP/);
  assert.match(A.fileProblem("birthCertificate", exe), /PDF, JPG/);
  assert.match(A.fileProblem("photo", new Uint8Array(0)), /empty/);
  const big = new Uint8Array(A.FILE_MAX_BYTES + 1);
  big.set(jpg);
  assert.match(A.fileProblem("photo", big), /4 MB/);
});

test("references avoid letters that look like numbers", () => {
  let i = 0;
  const seq = [0, 1, 2, 30, 31, 5];
  assert.equal(A.makeReference(() => seq[i++]), "KC-234YZ7");
  for (let k = 0; k < 200; k++) assert.match(A.makeReference((m) => Math.floor(Math.random() * m)), /^KC-[2-9A-HJ-NP-Z]{6}$/);
});

test("family emails escape what families and schools typed", () => {
  const e = E.receivedEmail({ schoolName: "Holy <Kids>", parentName: "Ngozi & Co", childName: "<script>x</script>", className: "Primary 2", reference: "KC-ABC234", url: "https://kiddiescheck.com/apply/track/abc", missingFiles: ["Birth certificate"] });
  assert.ok(!e.html.includes("<script>"));
  assert.ok(e.html.includes("Holy &lt;Kids&gt;"));
  assert.ok(e.html.includes("Ngozi &amp; Co"));
  assert.match(e.subject, /KC-ABC234/);
  assert.match(e.text, /birth certificate on your application's page/);
  const links = E.linksEmail({ schoolName: "S", parentName: "P", applications: [{ childName: "A", reference: "KC-1", url: "u1" }, { childName: "B", reference: "KC-2", url: "u2" }] });
  assert.match(links.text, /A's application: u1/);
  assert.match(links.intro ?? links.text, /links to your applications/);
});

test("what can come next from each step", () => {
  assert.ok(A.canDo("applied", "admit"), "a school that doesn't interview can offer a place straight away");
  assert.ok(A.canDo("interview", "interview"), "a booked interview can be moved");
  assert.ok(A.canDo("waiting", "interview"));
  assert.equal(A.canDo("applied", "interviewed"), false, "can't be interviewed without an interview");
  assert.equal(A.canDo("admitted", "waiting"), false);
  assert.deepEqual(A.NEXT_ACTIONS.enrolled, [], "enrolled is the end");
  assert.deepEqual(A.NEXT_ACTIONS["not-admitted"], ["reopen"]);
  assert.deepEqual(A.NEXT_ACTIONS.withdrawn, ["reopen"]);
});

test("undo goes back to the step before the decision", () => {
  assert.equal(A.reopenTo([{ status: "applied" }, { status: "interview" }, { status: "interviewed" }, { status: "not-admitted" }]), "interviewed");
  assert.equal(A.reopenTo([{ status: "pending" }, { status: "rejected" }]), "applied");
  assert.equal(A.reopenTo([{ status: "applied" }, { status: "withdrawn" }, { status: "applied" }, { status: "waiting" }, { status: "withdrawn" }]), "waiting");
  assert.equal(A.reopenTo([]), "applied");
});

test("step details are checked", () => {
  const today = "2026-12-28";
  const i = A.readStep({ action: "interview", date: "2027-01-06", time: "10:30", minutes: 45, place: "  Head's office ", note: "Bring the report card\r\n" }, today);
  assert.deepEqual(i, { action: "interview", tell: true, note: "Bring the report card", interview: { date: "2027-01-06", time: "10:30", minutes: 45, place: "Head's office" } });
  assert.equal(A.readStep({ action: "interview", date: "2026-12-28", time: "08:00" }, today).interview.minutes, 30, "today is fine; 30 minutes unless chosen");
  assert.throws(() => A.readStep({ action: "interview", date: "2026-12-27", time: "10:00" }, today), /has passed/);
  assert.throws(() => A.readStep({ action: "interview", date: "2028-01-01", time: "10:00" }, today), /next year/);
  assert.throws(() => A.readStep({ action: "interview", date: "2027-01-06", time: "25:00" }, today), /time/);
  assert.throws(() => A.readStep({ action: "interview", date: "2027-01-06", time: "10:00", minutes: 7 }, today), /how long/);
  assert.throws(() => A.readStep({ action: "interview", time: "10:00" }, today), /date/);
  assert.equal(A.readStep({ action: "admit", replyBy: "2027-01-15", tell: false }, today).replyBy, "2027-01-15");
  assert.equal(A.readStep({ action: "admit", tell: false }, today).tell, false, "the school can choose not to email");
  assert.throws(() => A.readStep({ action: "admit", replyBy: "2026-12-01" }, today), /has passed/);
  assert.throws(() => A.readStep({ action: "promote" }, today), /Choose what to do/);
  assert.equal(A.readStep({ action: "waiting", note: "x".repeat(5000) }, today).note.length, A.STEP_LIMITS.note);
});

test("dates and times read the same everywhere", () => {
  assert.equal(A.dateLabel("2027-01-06"), "Wednesday 6 January 2027");
  assert.equal(A.timeLabel("00:05"), "12:05 am");
  assert.equal(A.timeLabel("12:00"), "12:00 pm");
  assert.equal(A.timeLabel("15:30"), "3:30 pm");
  assert.equal(A.dateLabel("nope"), "");
});

test("step emails say what happened and escape what people typed", () => {
  const facts = { schoolName: "Holy <Kids>", parentName: "Ngozi", childName: "Ada", reference: "KC-ABC234", url: "https://x/apply/track/t" };
  const i = E.interviewEmail({ ...facts, when: "Wednesday 6 January 2027 at 10:30 am", minutes: 45, place: "<b>Hall</b>", note: "Bring <it>", changed: false });
  assert.match(i.subject, /^Interview: Ada/);
  assert.ok(i.html.includes("&lt;b&gt;Hall&lt;/b&gt;") && !i.html.includes("<b>Hall"));
  assert.match(i.text, /About 45 minutes/);
  assert.match(i.text, /calendar file is attached/);
  assert.match(E.interviewEmail({ ...facts, when: "x", minutes: 30, changed: true }).subject, /^Interview moved/);
  assert.match(E.interviewEmail({ ...facts, when: "x", minutes: 30, changed: false }).text, /Where: At the school/);
  const o = E.offerEmail({ ...facts, replyBy: "Friday 15 January 2027", note: "Fees: see attached" });
  assert.match(o.subject, /Offer of a place/);
  assert.match(o.text, /Please reply by: Friday 15 January 2027/);
  assert.ok(!E.offerEmail({ ...facts }).text.includes("Please reply by"), "no reply-by row without a date");
  assert.match(E.notAdmittedEmail({ ...facts, note: "Full" }).text, /isn't able to offer Ada a place[\s\S]*Full/);
  assert.match(E.waitingEmail(facts).subject, /waiting list/);
  assert.match(E.withdrawnEmail({ ...facts, byFamily: true }).text, /You've withdrawn/);
  assert.match(E.withdrawnEmail({ ...facts, byFamily: false }).text, /has marked/);
  assert.match(E.interviewedEmail(facts).subject, /Thank you for coming/);
});
