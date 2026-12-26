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

const N = await import("../src/utils/notifications.ts");
const ID = "6b09fb3ec6f3761da48951f2";

test("read ids: only valid ones, no repeats, at most 100", () => {
  assert.deepEqual(N.cleanIds([ID, ID.toUpperCase(), "nope", { $ne: 1 }, 5, null]), [ID]);
  assert.deepEqual(N.cleanIds("not a list"), []);
  assert.deepEqual(N.cleanIds({ $in: [ID] }), []);
  const many = Array.from({ length: 150 }, (_, i) => i.toString(16).padStart(24, "0"));
  assert.equal(N.cleanIds(many).length, 100);
});

test("paging date: a real date or none", () => {
  assert.equal(N.cleanBefore("2026-12-26T10:00:00.000Z")?.toISOString(), "2026-12-26T10:00:00.000Z");
  assert.equal(N.cleanBefore("garbage"), null);
  assert.equal(N.cleanBefore(""), null);
  assert.equal(N.cleanBefore({ $gt: "" }), null);
});

test("a bell entry is read or unread, and its link stays on our site", () => {
  const unread = N.bellItem({ _id: ID, kind: "messages", title: "New message", body: "From Example School.", url: "/dashboard/my-messages", count: 3, readAt: null, lastAt: new Date("2026-12-26T09:00:00Z") });
  assert.deepEqual(unread, { id: ID, kind: "messages", title: "New message", body: "From Example School.", url: "/dashboard/my-messages", count: 3, read: false, at: "2026-12-26T09:00:00.000Z" });
  assert.equal(N.bellItem({ _id: ID, readAt: new Date() }).read, true);
  assert.equal(N.bellItem({ _id: ID, url: "https://evil.example/x" }).url, "/dashboard");
  assert.equal(N.bellItem({ _id: ID, url: "//evil.example" }).url, "/dashboard");
  assert.equal(N.bellItem({ _id: ID, count: 0 }).count, 1);
});

test("a notification tap goes through /open, with the entry to mark read", () => {
  assert.equal(N.openPath("/dashboard/my-messages", ID), `/open?to=%2Fdashboard%2Fmy-messages&n=${ID}`);
  assert.equal(N.openPath("https://evil.example", "x"), "/open?to=%2Fdashboard");
});

test("time labels", () => {
  const now = new Date("2026-12-26T12:00:00Z").getTime();
  assert.equal(N.timeAgo(new Date(now - 20_000), now), "Just now");
  assert.equal(N.timeAgo(new Date(now - 5 * 60_000), now), "5 min ago");
  assert.equal(N.timeAgo(new Date(now - 3 * 3_600_000), now), "3 h ago");
  assert.equal(N.timeAgo(new Date(now - 30 * 3_600_000), now), "Yesterday");
  assert.equal(N.timeAgo("2026-12-01T12:00:00Z", now), "1 Dec");
  assert.equal(N.timeAgo("2025-12-01T12:00:00Z", now), "1 Dec 2025");
});

test("the number on the bell: unread plus what's waiting (admins)", () => {
  assert.equal(N.bellCount(2), 2);
  assert.equal(N.bellCount(2, 5), 7);
  assert.equal(N.bellCount(-1, 0), 0);
  assert.equal(N.badgeText(9), "9");
  assert.equal(N.badgeText(10), "9+");
});
