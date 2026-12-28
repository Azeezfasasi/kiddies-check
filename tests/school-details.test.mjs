import { test } from "node:test";
import assert from "node:assert/strict";

const D = await import("../src/utils/schoolDetails.ts");
const png = (bytes) => `data:image/png;base64,${Buffer.alloc(bytes, 1).toString("base64")}`;

test("a new school needs a name and a valid email; fields are tidied", () => {
  assert.throws(() => D.readSchoolDetails({ email: "a@b.co" }, { creating: true }), /Enter the school's name/);
  assert.throws(() => D.readSchoolDetails({ name: "X", email: "not-an-email" }, { creating: true }), /valid school email/);
  const d = D.readSchoolDetails({ name: "  Holy   Kids  ", email: " Office@HolyKids.NG ", website: "holykids.ng", numberOfStudents: "250", numberOfTeachers: "", model: "both", schoolType: "my-childs-school" }, { creating: true });
  assert.deepEqual(d, { name: "Holy Kids", email: "office@holykids.ng", model: "both", schoolType: "my-childs-school", website: "https://holykids.ng", numberOfTeachers: 0, numberOfStudents: 250 });
});

test("an edit changes only what was sent, and refuses bad values", () => {
  assert.deepEqual(D.readSchoolDetails({ phone: " 0803 " }, { creating: false }), { phone: "0803" });
  assert.deepEqual(D.readSchoolDetails({ website: "" }, { creating: false }), { website: "" });
  assert.throws(() => D.readSchoolDetails({ name: "  " }, { creating: false }), /Enter the school's name/);
  assert.throws(() => D.readSchoolDetails({ model: "university" }, { creating: false }), /school model/);
  assert.throws(() => D.readSchoolDetails({ schoolType: "boarding" }, { creating: false }), /school type/);
  assert.throws(() => D.readSchoolDetails({ website: "javascript:alert(1)" }, { creating: false }), /valid website/);
  assert.throws(() => D.readSchoolDetails({ website: "https://localhost" }, { creating: false }), /valid website/);
  assert.throws(() => D.readSchoolDetails({ numberOfStudents: "-3" }, { creating: false }), /whole number/);
  assert.throws(() => D.readSchoolDetails({ numberOfStudents: 2.5 }, { creating: false }), /whole number/);
  assert.throws(() => D.readSchoolDetails({ numberOfTeachers: 100001 }, { creating: false }), /whole number/);
  assert.throws(() => D.readSchoolDetails({ description: "x".repeat(2001) }, { creating: false }), /up to 2000 characters/);
  assert.throws(() => D.readSchoolDetails({ phone: { $gt: "" } }, { creating: false }), /must be text/);
});

test("logos: a picture file up to 2 MB, removed with an empty value, unchanged if the same", () => {
  assert.equal(D.readSchoolDetails({ logo: png(1000) }, { creating: false }).logo, png(1000));
  assert.equal(D.readSchoolDetails({ logo: "" }, { creating: false }).logo, "");
  assert.deepEqual(D.readSchoolDetails({ logo: "https://res.cloudinary.com/x/logo.png" }, { creating: false, currentLogo: "https://res.cloudinary.com/x/logo.png" }), {});
  assert.throws(() => D.readSchoolDetails({ logo: "https://evil.example/logo.png" }, { creating: false, currentLogo: "" }), /Choose a picture file/);
  assert.throws(() => D.readSchoolDetails({ logo: "data:image/svg+xml;base64,PHN2Zz4=" }, { creating: false }), /PNG, JPEG or WebP/);
  assert.throws(() => D.readSchoolDetails({ logo: "data:text/html;base64,PGI+" }, { creating: false }), /Choose a picture file/);
  assert.equal(D.dataUrlBytes(png(D.LOGO_MAX_BYTES)), D.LOGO_MAX_BYTES);
  assert.ok(D.readSchoolDetails({ logo: png(D.LOGO_MAX_BYTES) }, { creating: false }).logo);
  assert.throws(() => D.readSchoolDetails({ logo: png(D.LOGO_MAX_BYTES + 1) }, { creating: false }), /2 MB or smaller/);
});
