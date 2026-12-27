import { test } from "node:test";
import assert from "node:assert/strict";

const H = await import("../src/utils/health.ts");
const F = await import("../src/utils/schoolFeatures.ts");

test("health records are a School Features switch, on for every school by default", () => {
  assert.ok(F.SCHOOL_FEATURE_KEYS.includes("health-records"));
  assert.equal(F.ALL_ON["health-records"], "on");
  assert.equal(F.featureForPath("/dashboard/health-records"), "health-records");
});

test("emergency phone numbers: landlines and foreign numbers are fine, junk is not", () => {
  for (const ok of ["08031234567", "+234 803 123 4567", "(01) 234-5678", "01 2345678"]) assert.ok(H.isContactPhone(ok), ok);
  for (const bad of ["", "12345", "call mum", "0803-abc-4567", "1".repeat(21)]) assert.ok(!H.isContactPhone(bad), bad);
  assert.equal(H.telHref("+234 (803) 123-4567"), "tel:+2348031234567");
});

test("reading a record: tidies text, drops empty rows, checks lists", () => {
  const r = H.readHealthRecord({
    allergies: [{ name: "  Peanuts ", severity: "severe", reaction: "Swelling", action: "EpiPen" }, { name: "", reaction: "" }, { name: "Dust", severity: "nonsense" }],
    conditions: [{ name: "Asthma" }],
    medicines: [{ name: "Inhaler", atSchool: true }, { name: "Vitamin C", atSchool: "yes" }],
    contacts: [{ name: "Mrs Ade", relationship: "Mother", phone: "0803 123 4567", canPickUp: true }],
    bloodGroup: "o+",
    genotype: "as",
    doctor: { name: "Dr Bello", phone: "" },
    notes: "  Wears glasses  ",
  });
  assert.deepEqual(r.allergies.map((a) => [a.name, a.severity]), [["Peanuts", "severe"], ["Dust", "mild"]]);
  assert.equal(r.medicines[1].atSchool, false, "only true counts");
  assert.equal(r.bloodGroup, "O+");
  assert.equal(r.genotype, "AS");
  assert.equal(r.notes, "Wears glasses");
  assert.equal(r.doctor.clinic, "");

  assert.throws(() => H.readHealthRecord({ contacts: [{ name: "Uncle", phone: "123" }] }), /phone number for Uncle/);
  assert.throws(() => H.readHealthRecord({ contacts: [{ phone: "08031234567" }] }), /name/);
  assert.throws(() => H.readHealthRecord({ bloodGroup: "Z" }), /blood group/);
  assert.throws(() => H.readHealthRecord({ genotype: "XY" }), /genotype/);
  assert.throws(() => H.readHealthRecord({ doctor: { phone: "abc" } }), /doctor/);
  assert.throws(() => H.readHealthRecord({ contacts: Array.from({ length: 7 }, (_, i) => ({ name: `C${i}`, phone: "08031234567" })) }), /up to 6/);
  assert.throws(() => H.readHealthRecord({ allergies: "peanuts" }), /list/);
  assert.deepEqual(H.readHealthRecord({}), H.emptyHealthRecord());
});

test("health level and list highlights", () => {
  assert.equal(H.healthLevel(null), "none");
  assert.equal(H.healthLevel(H.emptyHealthRecord()), "none");
  assert.equal(H.healthLevel({ medicines: [{ name: "Vitamins", atSchool: false }] }), "none", "home medicine alone isn't a flag");
  assert.equal(H.healthLevel({ medicines: [{ name: "Inhaler", atSchool: true }] }), "alert");
  assert.equal(H.healthLevel({ dietary: "No pork" }), "alert");
  assert.equal(H.healthLevel({ allergies: [{ name: "Dust", severity: "mild" }, { name: "Peanuts", severity: "severe" }] }), "severe");

  const r = { allergies: [{ name: "Dust", severity: "mild" }, { name: "Peanuts", severity: "severe" }], conditions: [{ name: "Asthma" }], medicines: [{ name: "Inhaler", atSchool: true }], dietary: "No pork" };
  assert.deepEqual(H.healthHighlights(r, 10), ["Severe allergy: Peanuts", "Allergy: Dust", "Asthma", "Medicine at school: Inhaler", "Dietary needs"]);
  assert.deepEqual(H.healthHighlights(r, 3), ["Severe allergy: Peanuts", "Allergy: Dust", "+3 more"]);
});

test("changed fields name what changed, ignoring stored extras", () => {
  const after = H.readHealthRecord({ allergies: [{ name: "Peanuts", severity: "severe" }], notes: "x" });
  assert.deepEqual(H.changedFields(null, after), ["allergies", "notes"]);
  const stored = { ...after, allergies: [{ _id: "abc", action: "", reaction: "", severity: "severe", name: "Peanuts" }], doctor: { clinic: "", name: "", phone: "" } };
  assert.deepEqual(H.changedFields(stored, after), []);
  assert.deepEqual(H.changedFields(stored, { ...after, genotype: "AA", contacts: [{ name: "A", relationship: "", phone: "08031234567", canPickUp: false }] }), ["genotype", "contacts"]);
  assert.equal(H.listOfFields(["allergies", "contacts", "notes"]), "allergies, emergency contacts and notes");
  assert.equal(H.listOfFields(["bloodGroup"]), "blood group");
});
