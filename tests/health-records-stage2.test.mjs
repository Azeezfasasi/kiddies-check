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

const H = await import("../src/utils/health.ts");
const S = await import("../src/utils/healthSheet.ts");
const P = await import("../src/utils/push.ts");
const A = await import("../src/utils/pushAlerts.ts");

const record = (over = {}) => ({ ...H.emptyHealthRecord(), ...over });

test("parents and the staff who see records can choose health alerts; others can't", () => {
  for (const role of ["parent", "teacher", "learning-specialist", "school-leader"]) {
    assert.ok(P.alertsForRole(role).some((a) => a.key === "health-updates"), role);
    assert.equal(P.wantsPush(null, role, "health-updates"), true, `${role}: on unless turned off`);
  }
  for (const role of ["admin", "bursar", "staff"]) assert.equal(P.wantsPush(null, role, "health-updates"), false, role);
  assert.equal(P.wantsPush({ alerts: { "health-updates": false } }, "teacher", "health-updates"), false);
});

test("health alerts never say what changed, and use the first name only", () => {
  const one = A.healthUpdateText(1, "Ada Adeyemi");
  assert.deepEqual(one, { title: "Health record updated", body: "Ada's health record has changed. Tap to see it." });
  assert.equal(A.healthUpdateText(1, "Ada Adeyemi", true).body, "Ada's parent updated their health record. Tap to see it.");
  assert.equal(A.healthUpdateText(3, "Ada").body, "Ada's health record has changed (3 updates). Tap to see it.");
  assert.equal(A.healthUpdateText(1, "").body, "A pupil's health record has changed. Tap to see it.");
  for (const t of [one, A.healthUpdateText(2, "Ada", true)]) assert.ok(!/Adeyemi|allerg|asthma|medic/i.test(t.title + t.body));
  assert.equal(A.healthLink("6b0a74fafb38bd65b5a03844"), "/dashboard/health-records?pupil=6b0a74fafb38bd65b5a03844");
  assert.equal(P.safeLink(A.healthLink("6b0a74fafb38bd65b5a03844")), A.healthLink("6b0a74fafb38bd65b5a03844"));
});

test("a sheet row lists severe allergies first, then the rest, with contacts", () => {
  const row = S.sheetRow({
    name: "Ada Adeyemi",
    record: record({
      allergies: [
        { name: "Dust", severity: "mild", reaction: "", action: "" },
        { name: "Peanuts", severity: "severe", reaction: "Swelling", action: "EpiPen in bag, call 112" },
      ],
      conditions: [{ name: "Asthma", notes: "", action: "Inhaler" }],
      medicines: [{ name: "Inhaler", dose: "2 puffs", when: "when wheezy", atSchool: true, notes: "" }],
      dietary: "No pork",
      bloodGroup: "O+",
      genotype: "AS",
      contacts: [
        { name: "Bola", relationship: "Mum", phone: "08030000001", canPickUp: true },
        { name: "Tunde", relationship: "Dad", phone: "08030000002", canPickUp: false },
        { name: "Aunty", relationship: "Aunt", phone: "08030000003", canPickUp: false },
      ],
    }),
    guardian: { name: "G", relationship: "Guardian", phone: "0800" },
  });
  assert.equal(row.level, "severe");
  assert.deepEqual(row.lines, [
    "Allergy: Peanuts (severe). Reaction: Swelling; What to do: EpiPen in bag, call 112",
    "Allergy: Dust (mild)",
    "Condition: Asthma. What to do: Inhaler",
    "Medicine at school: Inhaler (2 puffs, when wheezy)",
    "Diet: No pork",
    "Blood group O+, genotype AS",
  ]);
  assert.equal(row.contacts, "Mum 08030000001   Dad 08030000002", "two contacts at most; the guardian only when there are none");
});

test("pupils with nothing recorded are still on the sheet, with the guardian's phone", () => {
  assert.deepEqual(S.sheetRow({ name: "Kemi", record: null, guardian: { name: "Mrs K", relationship: "Mother", phone: "0801" } }), {
    name: "Kemi",
    level: "none",
    lines: [],
    contacts: "Mother 0801",
  });
  assert.equal(S.sheetRow({ name: "Lone", record: null, guardian: null }).contacts, "No emergency contact");
  const notes = S.sheetRow({ name: "N", record: record({ notes: "x".repeat(400) }), guardian: null });
  assert.equal(notes.lines[0].length, "Notes: ".length + 300, "long notes are clipped");
});

test("the sheet sorts by need, then name, and sums up the class", () => {
  const sheet = S.healthSheetSections({
    school: "More Home School",
    className: "JSS 1",
    printedAt: new Date("2026-12-27T10:00:00Z"),
    pupils: [
      { name: "Zara", record: null, guardian: null },
      { name: "Bayo", record: record({ dietary: "Halal" }), guardian: null },
      { name: "Chi", record: record({ allergies: [{ name: "Bees", severity: "severe", reaction: "", action: "" }] }), guardian: null },
      { name: "Ade", record: record(), guardian: null },
    ],
  });
  assert.deepEqual(sheet.rows.map((r) => r.name), ["Chi", "Bayo", "Ade", "Zara"]);
  assert.equal(sheet.title, "Class health sheet: JSS 1");
  assert.equal(sheet.subtitle, "Printed 27 December 2026 · 4 pupils · 1 with a severe allergy · 2 with health needs");
  assert.match(sheet.footer, /Confidential/);
  assert.equal(S.healthSheetFileName("JSS 1 / Gold", new Date("2026-12-27T10:00:00Z")), "Health-sheet-JSS-1-Gold-2026-12-27.pdf");
});
