import { test } from "node:test";
import assert from "node:assert/strict";
import { maskPhone, normalizePhone } from "../src/utils/phone.ts";
import { cleanFeeOffsets, consentState, consentWording, parentOptedOut, wantsAlert } from "../src/utils/whatsapp.ts";

test("Nigerian numbers written locally become +234", () => {
  for (const raw of ["08012345678", "0801 234 5678", "0801-234-5678", "(0801) 234 5678", " 08012345678 "]) {
    const r = normalizePhone(raw);
    assert.equal(r.status, "valid", raw);
    assert.equal(r.e164, "+2348012345678", raw);
  }
  assert.equal(normalizePhone("07031234567").e164, "+2347031234567");
  assert.equal(normalizePhone("09061234567").e164, "+2349061234567");
  assert.equal(normalizePhone("0811 234 5678").e164, "+2348112345678");
});

test("numbers already in international form are kept", () => {
  assert.equal(normalizePhone("+2348012345678").e164, "+2348012345678");
  assert.equal(normalizePhone("+234 801 234 5678").e164, "+2348012345678");
  assert.equal(normalizePhone("2348012345678").e164, "+2348012345678");
  assert.equal(normalizePhone("002348012345678").e164, "+2348012345678");
  assert.equal(normalizePhone("+44 7700 900123").e164, "+447700900123");
  assert.equal(normalizePhone("+1 (415) 555-0100").e164, "+14155550100");
});

test("the original text is kept", () => {
  assert.equal(normalizePhone(" 0801 234 5678 ").original, "0801 234 5678");
});

test("anything that would need a guess is flagged as invalid, with the reason", () => {
  const bad = {
    "8012345678": "missing its first 0",
    "+23408012345678": "Remove the 0",
    "0801234567": "country code",
    "080123456789": "country code",
    "01 234 5678": "country code",
    "+2341234567890": "Not a Nigerian mobile",
    "+234801234567": "11 digits",
    "0801abc5678": "letters",
    "0801#2345678": "characters",
    "080+12345678": "+ sign",
    "+0123456789": "doesn't start with 0",
    "+12345": "Too short",
    "7700900123": "country code",
  };
  for (const [raw, why] of Object.entries(bad)) {
    const r = normalizePhone(raw);
    assert.equal(r.status, "invalid", raw);
    assert.equal(r.e164, null, raw);
    assert.ok(r.issue.includes(why), `${raw}: ${r.issue}`);
  }
});

test("no number is missing, not invalid", () => {
  for (const raw of ["", "   ", null, undefined]) assert.equal(normalizePhone(raw).status, "missing");
});

test("masked numbers show only the country code and last two digits", () => {
  assert.equal(maskPhone("+2348012345678"), "+234 ••• ••• ••78");
  assert.equal(maskPhone(""), "");
  assert.ok(!maskPhone("+447700900123").includes("7700900"));
});

const wa = (over = {}) => ({ phone: "+2348012345678", phoneStatus: "valid", consent: { status: "granted", phone: "+2348012345678", source: "profile" }, ...over });

test("consent is never assumed from a number on file", () => {
  assert.deepEqual(consentState({ phone: "+2348012345678", phoneStatus: "valid" }), { status: "none", active: false, reason: "No consent recorded" });
  assert.equal(consentState(null).active, false);
  assert.equal(consentState(undefined).status, "none");
});

test("consent counts only for the number it was given for", () => {
  assert.equal(consentState(wa()).active, true);
  const changed = consentState(wa({ phone: "+2348099999999" }));
  assert.equal(changed.active, false);
  assert.match(changed.reason, /changed/);
  assert.equal(consentState(wa({ phone: "", phoneStatus: "invalid" })).active, false);
});

test("opting out always wins", () => {
  const off = wa({ consent: { status: "withdrawn", phone: "+2348012345678", source: "stop-reply" } });
  assert.equal(consentState(off).active, false);
  assert.equal(parentOptedOut(off), true);
  assert.equal(parentOptedOut(wa({ consent: { status: "withdrawn", source: "profile" } })), true);
  // Staff recording a stop request doesn't lock the parent out of turning it back on later
  assert.equal(parentOptedOut(wa({ consent: { status: "withdrawn", source: "staff" } })), false);
});

test("alert choices default to on, and off when the parent turns them off", () => {
  assert.equal(wantsAlert(wa(), "absence"), true);
  assert.equal(wantsAlert(wa({ alerts: { absence: false } }), "absence"), false);
  assert.equal(wantsAlert(wa({ alerts: { absence: false } }), "fees"), true);
});

test("consent wording names Kiddies Check and the school", () => {
  assert.match(consentWording("Holy Kids School"), /Kiddies Check.*Holy Kids School/);
  assert.match(consentWording(["A School", "B School"]), /A School and B School/);
  assert.match(consentWording(["A", "B", "C"]), /A, B and C/);
  assert.match(consentWording(null), /my child's school/);
  assert.match(consentWording("X"), /STOP/);
});

test("fee reminder days are checked", () => {
  assert.deepEqual(cleanFeeOffsets([7, -7, 0, 0]), [-7, 0, 7]);
  assert.equal(cleanFeeOffsets([]), null);
  assert.equal(cleanFeeOffsets([1, 2, 3, 4, 5, 6]), null);
  assert.equal(cleanFeeOffsets([31]), null);
  assert.equal(cleanFeeOffsets([1.5]), null);
  assert.equal(cleanFeeOffsets("7"), null);
});
