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

// Phone notifications to the KiddiesCheck phone app (Expo push). No database here.
const P = await import("../src/utils/push.ts");
const { createExpoProvider, createMockProvider, createRoutingProvider, mockSent, EXPO_PUSH_URL } = await import("../src/app/server/lib/push/provider.ts");

const TOKEN = "ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]";
const payload = P.buildPayload({ title: "Absence alert", body: "Tolu was marked absent today.", url: "/dashboard/my-children?child=1", kind: "absence", id: "n1", badge: 3 });

test("only real Expo push tokens are accepted", () => {
  assert.equal(P.cleanExpoToken(TOKEN), TOKEN);
  assert.equal(P.cleanExpoToken(`  ${TOKEN} `), TOKEN, "spaces trimmed");
  assert.equal(P.cleanExpoToken("ExpoPushToken[abcdefgh_123-XYZ]"), "ExpoPushToken[abcdefgh_123-XYZ]");
  for (const bad of ["", null, 42, "ExponentPushToken[]", "ExponentPushToken[short]", "https://fcm.googleapis.com/x", "ExponentPushToken[abc def ghi]", `ExponentPushToken[${"a".repeat(201)}]`, `${TOKEN}x`, "ExponentPushToken[abcdefgh]]"]) {
    assert.equal(P.cleanExpoToken(bad), null, String(bad));
  }
});

test("phone type and device name", () => {
  assert.equal(P.cleanPlatform("android"), "android");
  assert.equal(P.cleanPlatform("ios"), "ios");
  assert.equal(P.cleanPlatform("web"), null);
  assert.equal(P.cleanPlatform("iOS"), null);
  assert.equal(P.appDeviceLabel("android"), "KiddiesCheck app on Android");
  assert.equal(P.appDeviceLabel("ios"), "KiddiesCheck app on iPhone");
});

test("the Expo message carries the same short, safe text and the page to open", () => {
  const m = P.expoMessage(TOKEN, payload, { ttlSeconds: 3600.7, urgency: "high" });
  assert.deepEqual(m, {
    to: TOKEN,
    title: "Absence alert",
    body: "Tolu was marked absent today.",
    data: { url: "/dashboard/my-children?child=1", kind: "absence", tag: "absence", id: "n1" },
    badge: 3,
    sound: "default",
    priority: "high",
    ttl: 3600,
    channelId: "default",
  });
  const plain = P.expoMessage(TOKEN, P.buildPayload({ title: "Hi", body: "x", url: "https://evil.example", kind: "messages" }), { ttlSeconds: -5, urgency: "normal" });
  assert.equal(plain.priority, "default");
  assert.equal(plain.ttl, 0);
  assert.equal(plain.data.url, "/dashboard", "outside links never reach the app");
  assert.ok(!("badge" in plain) && !("id" in plain.data));
});

test("Expo's answers: accepted, gone, retry, keys problem, refused", () => {
  const c = P.classifyExpoResult;
  assert.equal(c(200, { data: { status: "ok", id: "abc" } }).outcome, "accepted");
  assert.equal(c(200, { data: [{ status: "ok", id: "abc" }] }).outcome, "accepted", "a list of tickets");
  assert.equal(c(200, { data: { status: "error", message: "not registered", details: { error: "DeviceNotRegistered" } } }).outcome, "gone");
  assert.equal(c(200, { data: { status: "error", details: { error: "MessageRateExceeded" } } }).outcome, "retry");
  assert.equal(c(200, { data: { status: "error", details: { error: "InvalidCredentials" } } }).outcome, "config");
  const big = c(200, { data: { status: "error", message: "Too big", details: { error: "MessageTooBig" } } });
  assert.equal(big.outcome, "failed");
  assert.match(big.message, /MessageTooBig/);
  assert.equal(c(undefined, null).outcome, "retry", "no connection");
  assert.equal(c(429, null).outcome, "retry");
  assert.equal(c(502, null).outcome, "retry");
  assert.equal(c(401, null).outcome, "config");
  assert.equal(c(403, null).outcome, "config");
  assert.equal(c(400, { errors: [{ code: "VALIDATION_ERROR", message: "bad" }] }).outcome, "failed");
  assert.equal(c(200, {}).outcome, "failed", "no ticket at all");
});

test("the Expo sender posts one message, adds the access token only when set, and never throws", async () => {
  const calls = [];
  const fake = (answer) => async (url, init) => {
    calls.push({ url, init });
    if (answer instanceof Error) throw answer;
    return { status: answer.status, json: async () => answer.body };
  };
  const before = process.env.EXPO_ACCESS_TOKEN;
  try {
    delete process.env.EXPO_ACCESS_TOKEN;
    let r = await createExpoProvider(fake({ status: 200, body: { data: { status: "ok", id: "t1" } } }))({ endpoint: TOKEN, type: "app" }, payload, { ttlSeconds: 60, urgency: "normal" });
    assert.equal(r.outcome, "accepted");
    assert.equal(calls[0].url, EXPO_PUSH_URL);
    assert.equal(calls[0].init.method, "POST");
    assert.equal(calls[0].init.headers.Authorization, undefined);
    assert.equal(JSON.parse(calls[0].init.body).to, TOKEN);

    process.env.EXPO_ACCESS_TOKEN = "test-value";
    r = await createExpoProvider(fake({ status: 200, body: { data: { status: "error", details: { error: "DeviceNotRegistered" } } } }))({ endpoint: TOKEN, type: "app" }, payload, { ttlSeconds: 60, urgency: "normal" });
    assert.equal(r.outcome, "gone");
    assert.equal(calls[1].init.headers.Authorization, "Bearer test-value");

    r = await createExpoProvider(fake(new Error("getaddrinfo ENOTFOUND exp.host")))({ endpoint: TOKEN, type: "app" }, payload, { ttlSeconds: 60, urgency: "normal" });
    assert.equal(r.outcome, "retry");
    assert.doesNotMatch(r.message, /ExponentPushToken/, "the token is never in the message");
  } finally {
    if (before === undefined) delete process.env.EXPO_ACCESS_TOKEN;
    else process.env.EXPO_ACCESS_TOKEN = before;
  }
});

test("each device goes to its own push service", async () => {
  const seen = [];
  const web = async (t) => (seen.push(["web", t.endpoint]), { outcome: "accepted", statusCode: 201 });
  const app = async (t) => (seen.push(["app", t.endpoint]), { outcome: "accepted", statusCode: 200 });
  const send = createRoutingProvider(web, app);
  const o = { ttlSeconds: 60, urgency: "normal" };
  await send({ endpoint: TOKEN, type: "app" }, payload, o);
  await send({ endpoint: "https://push.example/a", keys: { p256dh: "k", auth: "a" }, type: "web" }, payload, o);
  await send({ endpoint: "https://push.example/old", keys: { p256dh: "k", auth: "a" } }, payload, o);
  assert.deepEqual(seen, [["app", TOKEN], ["web", "https://push.example/a"], ["web", "https://push.example/old"]], "devices saved before the app are browsers");
});

test("the mock acts out app cases too, and records which kind of device", async () => {
  const send = createMockProvider();
  const o = { ttlSeconds: 60, urgency: "normal" };
  assert.equal((await send({ endpoint: "ExponentPushToken[qa-phone]", type: "app" }, payload, o)).outcome, "accepted");
  assert.equal((await send({ endpoint: "ExponentPushToken[qa-gone]", type: "app" }, payload, o)).outcome, "gone");
  assert.equal((await send({ endpoint: "ExponentPushToken[qa-busy]", type: "app" }, payload, o)).outcome, "retry");
  assert.equal((await send({ endpoint: "https://push.example/gone", keys: { p256dh: "k", auth: "a" } }, payload, o)).outcome, "gone");
  assert.equal(mockSent.at(-1).type, "web");
  assert.equal(mockSent.at(-2).type, "app");
});
