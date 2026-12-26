import { test } from "node:test";
import assert from "node:assert/strict";

const P = await import("../src/utils/push.ts");

test("admin page: emails are masked, never shown in full", () => {
  assert.equal(P.maskEmail("Tolu.Ade@Example.com"), "to…@example.com");
  assert.equal(P.maskEmail("a@x.org"), "a…@x.org");
  assert.equal(P.maskEmail("nobody"), "…");
  assert.equal(P.maskEmail(""), "");
  assert.equal(P.maskEmail(null), "");
});

test("app icon badge: the unread count, 0 clears it, at most 99", () => {
  assert.equal(P.appBadgeCount(3), 3);
  assert.equal(P.appBadgeCount(0), 0);
  assert.equal(P.appBadgeCount(-2), 0);
  assert.equal(P.appBadgeCount(250), 99);
  assert.equal(P.appBadgeCount("7"), 7);
  assert.equal(P.appBadgeCount(undefined), 0);
});

test("every phone notification carries the badge number for the worker", () => {
  const p = P.buildPayload({ title: "Report card ready", body: "Tolu's report card is ready.", url: "/dashboard/my-children", kind: "report-cards", badge: P.appBadgeCount(4) });
  assert.equal(p.badge, 4);
  assert.equal(P.buildPayload({ title: "t", body: "b", url: "/x", kind: "test", badge: 0 }).badge, 0, "0 is sent so the icon clears");
});
