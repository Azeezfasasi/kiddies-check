import { test } from "node:test";
import assert from "node:assert/strict";
import { TEMPLATES, cleanParam, joinNames, renderTemplate, sampleText, shortDate, termLabel } from "../src/utils/whatsappTemplates.ts";
import { WHATSAPP_ALERTS } from "../src/utils/whatsapp.ts";
import { isHolidayOn, isWeekend } from "../src/utils/whatsappDelivery.ts";

test("templates follow Meta's rules and ours", () => {
  for (const [key, t] of Object.entries(TEMPLATES)) {
    assert.match(t.name, /^[a-z0-9_]+$/, `${key}: Meta template names are lower case with underscores`);
    assert.equal(t.category, "UTILITY", key);
    assert.ok(t.body.startsWith("Kiddies Check:"), `${key}: says who it's from`);
    assert.ok(t.body.length <= 1024, key);
    const nums = [...t.body.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]));
    assert.deepEqual([...new Set(nums)].sort(), t.params.map((_p, i) => i + 1), `${key}: placeholders 1..n, each described`);
    assert.ok(!/^\{\{|\}\}[.!]?$/.test(t.body), `${key}: Meta refuses a placeholder at the very start or end`);
    assert.ok(t.params.some((p) => p.label === "School"), `${key}: the school's name is in every message`);
    if (t.button) assert.ok(t.button.path.startsWith("/dashboard"), `${key}: links go to pages that need a sign-in`);
  }
});

test("results and CBT messages never carry scores or grades", () => {
  for (const key of ["results", "cbt"]) {
    const text = TEMPLATES[key].body + JSON.stringify(TEMPLATES[key].params);
    assert.doesNotMatch(text, /score|grade|mark|percent|%|position|passed|failed/i, key);
  }
});

test("the settings page previews say exactly what the templates say", () => {
  const preview = (key) => WHATSAPP_ALERTS.find((a) => a.key === key).preview;
  const fill = (s, v) => s.replace("{school}", v.school).replace("{date}", v.date).replace("{child}", v.child).replace("{term}", v.term).replace("{exam}", v.exam);
  const v = { school: "Holy Kids School", date: "Mon 12 Jan", child: "Ada", term: "First Term 2026/2027", exam: "Maths test" };
  assert.equal(fill(preview("absence"), v), renderTemplate("absence", [v.school, v.date, v.child]));
  assert.equal(fill(preview("results"), v), renderTemplate("results", [v.school, v.term, v.child]));
  assert.equal(fill(preview("cbt"), v), renderTemplate("cbt", [v.school, v.exam, v.child]));
  assert.match(sampleText("absence"), /Holy Kids School/);
});

test("brothers and sisters are named in one message", () => {
  assert.equal(joinNames(["Ada"]), "Ada");
  assert.equal(joinNames(["Ada", "Tolu"]), "Ada and Tolu");
  assert.equal(joinNames(["Ada", "Tolu", "Kemi"]), "Ada, Tolu and Kemi");
  assert.equal(joinNames(["Ada", "Ada", " "]), "Ada", "each child once");
  assert.equal(joinNames([]), "your child");
  assert.equal(renderTemplate("absence", ["Holy Kids", "Mon 12 Jan", joinNames(["Ada", "Tolu"])]), "Kiddies Check: today's attendance at Holy Kids (Mon 12 Jan) shows Ada and Tolu as absent. If this is unexpected, please contact the school.");
});

test("template values are made safe for Meta", () => {
  assert.equal(cleanParam("Holy\nKids\t  School"), "Holy Kids School");
  assert.equal(cleanParam(""), "-", "Meta refuses empty values");
  assert.equal(cleanParam(null), "-");
  const long = cleanParam("x".repeat(100), 20);
  assert.equal(long.length, 20);
  assert.ok(long.endsWith("…"));
});

test("dates and terms read naturally", () => {
  assert.equal(shortDate("2027-01-12"), "Tue 12 Jan");
  assert.equal(termLabel("first", "2026/2027"), "First Term 2026/2027");
  assert.equal(termLabel("Second Term", "2026/2027"), "Second Term 2026/2027");
  assert.equal(termLabel("", ""), "this term");
});

test("no absence alerts at weekends or on holidays", () => {
  assert.equal(isWeekend("2026-12-26"), true, "Saturday");
  assert.equal(isWeekend("2026-12-27"), true, "Sunday");
  assert.equal(isWeekend("2026-12-28"), false, "Monday");
  // Holiday saved as midnight UTC, or as midnight Lagos time (11pm UTC the day before)
  assert.equal(isHolidayOn("2026-12-25", [new Date("2026-12-25T00:00:00Z")]), true);
  assert.equal(isHolidayOn("2026-12-25", [new Date("2026-12-24T23:00:00Z")]), true);
  assert.equal(isHolidayOn("2026-12-24", [new Date("2026-12-24T23:00:00Z")]), false, "the day before isn't a holiday");
  assert.equal(isHolidayOn("2026-12-28", [new Date("2026-12-25T00:00:00Z"), null, "bad"]), false);
});
