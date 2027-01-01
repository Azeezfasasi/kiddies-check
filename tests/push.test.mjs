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

const P = await import("../src/utils/push.ts");
const { classifyStatus, createMockProvider, mockSent } = await import("../src/app/server/lib/push/provider.ts");

test("each role gets its own alert choices", () => {
  const keys = (r) => P.alertsForRole(r).map((a) => a.key).sort();
  assert.deepEqual(keys("parent"), ["absence", "cbt", "fees", "health-updates", "meetings", "messages", "report-cards", "sick-bay"]);
  assert.deepEqual(keys("teacher"), ["attendance-reminder", "feedback", "health-updates", "meetings", "messages", "payslips", "sick-bay", "sign-in-reminder", "stars"]);
  assert.deepEqual(keys("school-leader"), ["admissions", "health-updates", "messages", "payslips", "staff-summary", "stars"]);
  assert.deepEqual(keys("admin"), ["demo-requests", "messages", "registrations", "school-of-week"]);
  assert.deepEqual(keys("bursar"), ["messages", "payslips"]);
});

test("an alert goes only if the person wants it and their role gets it", () => {
  assert.equal(P.wantsPush(null, "parent", "absence"), true, "on unless turned off");
  assert.equal(P.wantsPush({ alerts: { absence: false } }, "parent", "absence"), false);
  assert.equal(P.wantsPush({ enabled: false }, "parent", "messages"), false, "the main switch wins");
  assert.equal(P.wantsPush(null, "teacher", "absence"), false, "a teacher never gets a parent's absence alert");
  assert.equal(P.wantsPush(null, "parent", "registrations"), false);
  assert.equal(P.wantsPush({ enabled: false }, "parent", "test"), true, "'Send me a test' always goes");
});

test("links only ever point inside our own site", () => {
  assert.equal(P.safeLink("/dashboard/my-children?child=1&view=fees"), "/dashboard/my-children?child=1&view=fees");
  for (const bad of ["https://evil.example/x", "//evil.example/x", "/\\evil.example", "javascript:alert(1)", "dashboard", "", null, "/x\u0000y", " /\t/evil.example"]) {
    assert.equal(P.safeLink(bad), "/dashboard", String(bad));
  }
  assert.equal(P.openLink("/dashboard/messages"), "/open?to=%2Fdashboard%2Fmessages");
  assert.equal(P.openLink("https://evil.example"), "/open?to=%2Fdashboard");
});

test("lock screen text is short, plain, and uses first names only", () => {
  assert.equal(P.firstNameOnly("Tolulope Adeyemi-Bello"), "Tolulope");
  assert.equal(P.firstNameOnly("  "), "");
  const p = P.buildPayload({ title: "<b>Attendance</b> alert", body: "x".repeat(300), url: "https://evil.example", kind: "absence" });
  assert.equal(p.title, "Attendance alert");
  assert.equal(p.body.length, 140);
  assert.ok(p.body.endsWith("…"));
  assert.equal(p.url, "/dashboard");
  assert.equal(p.tag, "absence");
});

test("device names from the browser", () => {
  assert.equal(P.deviceLabel("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36"), "Chrome on Android");
  assert.equal(P.deviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Version/17.4 Mobile/15E148 Safari/604.1"), "Safari on iPhone");
  assert.equal(P.deviceLabel("Mozilla/5.0 (Linux; Android 13; SM-A536B) AppleWebKit/537.36 SamsungBrowser/23.0 Chrome/115.0 Mobile Safari/537.36"), "Samsung Internet on Android");
  assert.equal(P.deviceLabel(""), "Browser on Device");
});

test("test mode: live only in production when asked, never on the demo database", () => {
  assert.equal(P.pushMode({ requested: "live", production: true, dbName: "kiddies" }), "live");
  assert.equal(P.pushMode({ requested: "live", production: false, dbName: "kiddies" }), "test");
  assert.equal(P.pushMode({ requested: undefined, production: true, dbName: "kiddies" }), "test");
  assert.equal(P.pushMode({ requested: "live", production: true, dbName: "kiddies-demo" }), "test", "the demo always uses test mode");
  assert.deepEqual(P.parseTestEmails(" A@x.com, b@y.org;nope "), ["a@x.com", "b@y.org"]);
});

test("only real push subscriptions are accepted", () => {
  const good = { endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) } };
  assert.deepEqual(P.cleanSubscription(good), good);
  assert.equal(P.cleanSubscription({ ...good, endpoint: "http://insecure/x" }), null);
  assert.equal(P.cleanSubscription({ ...good, keys: { p256dh: "short", auth: "a".repeat(22) } }), null);
  assert.equal(P.cleanSubscription({ ...good, keys: { p256dh: "B".repeat(87), auth: "<script>" } }), null);
  assert.equal(P.cleanSubscription(null), null);
});

test("'Not now' hides the card for 14 days", () => {
  const now = Date.now();
  assert.equal(P.promptSnoozed(now - 13 * 86_400_000, now), true);
  assert.equal(P.promptSnoozed(now - 15 * 86_400_000, now), false);
  assert.equal(P.promptSnoozed(null, now), false);
});

test("push service answers: accepted, gone (delete the device), retry, failed", () => {
  assert.equal(classifyStatus(201, "").outcome, "accepted");
  assert.equal(classifyStatus(404, "").outcome, "gone");
  assert.equal(classifyStatus(410, "").outcome, "gone");
  assert.equal(classifyStatus(429, "").outcome, "retry");
  assert.equal(classifyStatus(503, "").outcome, "retry");
  assert.equal(classifyStatus(undefined, "ECONNRESET").outcome, "retry", "no connection: try again");
  assert.equal(classifyStatus(403, "").outcome, "config");
  assert.equal(classifyStatus(400, "").outcome, "failed");
});

test("the mock push service acts out each case by endpoint", async () => {
  const send = createMockProvider();
  const keys = { p256dh: "x", auth: "y" };
  const payload = P.buildPayload({ title: "T", body: "B", url: "/dashboard", kind: "test" });
  assert.equal((await send({ endpoint: "https://push.example/ok", keys }, payload, { ttlSeconds: 60, urgency: "normal" })).outcome, "accepted");
  assert.equal((await send({ endpoint: "https://push.example/gone", keys }, payload, { ttlSeconds: 60, urgency: "normal" })).outcome, "gone");
  assert.equal((await send({ endpoint: "https://push.example/busy", keys }, payload, { ttlSeconds: 60, urgency: "normal" })).outcome, "retry");
  assert.ok(mockSent.length >= 3);
});
