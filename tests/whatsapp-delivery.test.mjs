import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { register } from "node:module";

// Let Node's TypeScript support follow "./x" imports to "./x.ts" (the app's bundler does this itself)
register(
  "data:text/javascript," +
    encodeURIComponent(
      "export async function resolve(s, c, n) { try { return await n(s, c); } catch (e) { if (/^\\.\\.?\\//.test(s) && !/\\.[cm]?[jt]s$/.test(s)) return n(s + '.ts', c); throw e; } }"
    ),
  import.meta.url
);

const D = await import("../src/utils/whatsappDelivery.ts");
const { createCloudProvider, createMockProvider, templateBody } = await import("../src/app/server/lib/whatsapp/provider.ts");

const SECRET = "test-app-secret";
const sign = (body, secret = SECRET) => "sha256=" + createHmac("sha256", secret).update(body).digest("hex");

test("webhook signature: the real one passes, fakes and changed bodies fail", () => {
  const body = JSON.stringify({ entry: [{ id: "1" }] });
  assert.equal(D.verifySignature(body, sign(body), SECRET), true);
  assert.equal(D.verifySignature(body, sign(body, "wrong-secret"), SECRET), false);
  assert.equal(D.verifySignature(body + " ", sign(body), SECRET), false);
  assert.equal(D.verifySignature(body, "sha256=deadbeef", SECRET), false);
  assert.equal(D.verifySignature(body, sign(body).replace("sha256=", "sha1="), SECRET), false);
  assert.equal(D.verifySignature(body, null, SECRET), false);
  assert.equal(D.verifySignature(body, sign(body), undefined), false, "no secret set: nothing is trusted");
});

test("statuses never go backwards, so repeated and out-of-order webhooks are harmless", () => {
  assert.equal(D.mergeStatus("sent", "delivered"), "delivered");
  assert.equal(D.mergeStatus("delivered", "read"), "read");
  assert.equal(D.mergeStatus("read", "read"), null, "a repeat changes nothing");
  assert.equal(D.mergeStatus("read", "delivered"), null, "a late 'delivered' doesn't undo 'read'");
  assert.equal(D.mergeStatus("read", "sent"), null);
  assert.equal(D.mergeStatus("sending", "read"), "read", "read can arrive before sent and delivered");
  assert.equal(D.mergeStatus("delivered", "failed"), null, "failed after delivery is ignored");
  assert.equal(D.mergeStatus("sent", "failed"), "failed");
  assert.equal(D.mergeStatus("failed", "failed"), null);
  assert.equal(D.mergeStatus("unknown", "delivered"), "delivered", "an unclear send is cleared up by Meta's report");
  assert.equal(D.mergeStatus("cancelled", "delivered"), null);
  assert.equal(D.mergeStatus("sent", "bogus"), null);
});

test("Meta errors: token, temporary, permanent, paused template and unclear answers", () => {
  const expired = D.classifyMetaError(190);
  assert.equal(expired.kind, "auth");
  assert.match(expired.message, /access token has expired/);
  assert.match(expired.message, /WHATSAPP_ACCESS_TOKEN/);
  assert.equal(D.classifyMetaError(null, 401).kind, "auth");
  assert.equal(D.classifyMetaError(130429).kind, "retryable");
  assert.equal(D.classifyMetaError(131000).kind, "retryable");
  assert.equal(D.classifyMetaError(131026).kind, "permanent");
  assert.match(D.classifyMetaError(131030).message, /allowed list/);
  assert.equal(D.classifyMetaError(132015).kind, "template-paused");
  assert.equal(D.classifyMetaError(132016).kind, "template-paused");
  assert.equal(D.classifyMetaError(999999).kind, "permanent");
  assert.equal(D.classifyMetaError(null, 500).kind, "unknown", "a 5xx might have been sent: never resend");
  assert.equal(D.classifyMetaError(null, 429).kind, "retryable");
});

test("temporary failures are retried up to 3 times, with growing waits", () => {
  assert.equal(D.retryDelayMs(1), 60_000);
  assert.equal(D.retryDelayMs(2), 5 * 60_000);
  assert.equal(D.retryDelayMs(3), 15 * 60_000);
  assert.equal(D.retryDelayMs(4), null, "the 4th try was the last");
  assert.equal(D.MAX_ATTEMPTS, 4);
});

test("quiet hours are 8pm to 7am in Lagos (UTC+1)", () => {
  const at = (iso) => new Date(iso);
  assert.equal(D.inQuietHours(at("2026-12-25T18:59:00Z")), false, "7:59pm Lagos");
  assert.equal(D.inQuietHours(at("2026-12-25T19:00:00Z")), true, "8pm Lagos");
  assert.equal(D.inQuietHours(at("2026-12-25T23:30:00Z")), true, "12:30am Lagos");
  assert.equal(D.inQuietHours(at("2026-12-26T05:59:00Z")), true, "6:59am Lagos");
  assert.equal(D.inQuietHours(at("2026-12-26T06:00:00Z")), false, "7am Lagos");
  assert.equal(D.quietHoursEnd(at("2026-12-25T20:00:00Z")).toISOString(), "2026-12-26T06:00:00.000Z", "9pm → 7am next day");
  assert.equal(D.quietHoursEnd(at("2026-12-26T03:00:00Z")).toISOString(), "2026-12-26T06:00:00.000Z", "4am → 7am same day");
  assert.equal(D.lagosDate(at("2026-12-25T23:30:00Z")), "2026-12-26", "after 11pm UTC it's already tomorrow in Lagos");
});

test("STOP replies are recognised, ordinary messages aren't", () => {
  for (const t of ["STOP", " stop ", "Stop.", "STOP!", "unsubscribe", "STOP ALL", "Opt out", "quit"]) assert.equal(D.isStopMessage(t), true, t);
  for (const t of ["please stop by the school", "stopwatch", "Thanks", "", null, "Don't stop"]) assert.equal(D.isStopMessage(t), false, String(t));
});

test("test mode: only approved numbers", () => {
  const list = D.parseTestNumbers("+2348012345678, 2348099998888; junk, +12");
  assert.deepEqual(list, ["+2348012345678", "+2348099998888"]);
  assert.equal(D.onTestList("+2348012345678", list), true);
  assert.equal(D.onTestList("+2348011111111", list), false);
  assert.deepEqual(D.parseTestNumbers(undefined), []);
  assert.equal(D.metaNumber("+2348012345678"), "2348012345678");
  assert.equal(D.fromMetaNumber("2348012345678"), "+2348012345678");
});

test("webhook parsing: statuses, replies, template changes; junk is skipped, not thrown", () => {
  const payload = {
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            field: "messages",
            value: {
              metadata: { phone_number_id: "PNID" },
              contacts: [{ wa_id: "2348012345678", user_id: "US.123" }],
              statuses: [
                { id: "wamid.A", status: "delivered", timestamp: "1798200000", recipient_id: "2348012345678", pricing: { billable: true, category: "utility" } },
                { id: "wamid.B", status: "failed", timestamp: "1798200001", errors: [{ code: 131026, title: "Undeliverable", error_data: { details: "Not on WhatsApp" } }] },
                { id: "wamid.C", status: "weird" },
                { status: "read" },
              ],
              messages: [{ id: "wamid.IN", from: "2348012345678", timestamp: "1798200002", type: "text", text: { body: "STOP" } }],
            },
          },
          { field: "message_template_status_update", value: { event: "PAUSED", message_template_name: "absence_alert", message_template_language: "en", reason: "LOW_QUALITY" } },
          { field: "template_category_update", value: { message_template_name: "fee_reminder", message_template_language: "en", previous_category: "UTILITY", new_category: "MARKETING" } },
        ],
      },
      "garbage",
      { changes: "nope" },
    ],
  };
  const p = D.parseWebhook(payload);
  assert.deepEqual(p.phoneNumberIds, ["PNID"]);
  assert.equal(p.statuses.length, 2);
  assert.equal(p.statuses[0].status, "delivered");
  assert.equal(p.statuses[0].category, "utility");
  assert.equal(p.statuses[0].at.toISOString(), new Date(1798200000 * 1000).toISOString());
  assert.deepEqual(p.statuses[1].error, { code: 131026, message: "Not on WhatsApp" });
  assert.equal(p.inbound[0].text, "STOP");
  assert.deepEqual(p.links, [{ waId: "2348012345678", userId: "US.123" }]);
  assert.equal(p.templates[0].type, "status");
  assert.equal(p.templates[0].event, "PAUSED");
  assert.equal(p.templates[1].type, "category");
  assert.equal(p.templates[1].newCategory, "MARKETING");
  assert.deepEqual(D.parseWebhook(null), { phoneNumberIds: [], statuses: [], inbound: [], templates: [], links: [] });
  assert.deepEqual(D.parseWebhook({ entry: [{ changes: [{ field: "messages", value: { statuses: [{}], messages: [{}] } }] }] }).statuses, []);
});

// --- The Cloud API provider, against a fake Meta (nothing leaves this machine)

const TOKEN = "EAAG-secret-token-should-never-leak";
function fakeMeta(answer) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return answer(url, init);
  };
  return { calls, fetchImpl };
}
const reply = (status, body) => ({ status, json: async () => body });
const msg = { to: "+2348012345678", template: { name: "hello_world", language: "en_US" } };

test("Cloud API: the request Meta gets, and a successful send", async () => {
  const meta = fakeMeta(() => reply(200, { messages: [{ id: "wamid.OK" }] }));
  const p = createCloudProvider({ token: TOKEN, phoneNumberId: "1555686190958093", graphVersion: "v25.0", fetchImpl: meta.fetchImpl });
  const r = await p.sendTemplate({ ...msg, bodyParams: ["Ada", "Holy Kids"], buttonParam: "report-cards/123" });
  assert.deepEqual(r, { ok: true, id: "wamid.OK" });
  assert.equal(meta.calls[0].url, "https://graph.facebook.com/v25.0/1555686190958093/messages");
  assert.equal(meta.calls[0].init.headers.Authorization, `Bearer ${TOKEN}`);
  const body = JSON.parse(meta.calls[0].init.body);
  assert.equal(body.to, "2348012345678");
  assert.equal(body.template.name, "hello_world");
  assert.deepEqual(body.template.components[0].parameters.map((x) => x.text), ["Ada", "Holy Kids"]);
  assert.equal(body.template.components[1].sub_type, "url");
  assert.equal(JSON.stringify(body).includes(TOKEN), false, "the token is only in the header");
  assert.equal(templateBody(msg).template.components, undefined, "no parameters: no components");
});

test("Cloud API: expired token, refused number, outage and timeouts", async () => {
  const make = (answer) => createCloudProvider({ token: TOKEN, phoneNumberId: "PN", graphVersion: "v25.0", fetchImpl: fakeMeta(answer).fetchImpl, timeoutMs: 50 });

  const expired = await make(() => reply(401, { error: { code: 190, message: "Error validating access token: Session has expired" } })).sendTemplate(msg);
  assert.equal(expired.kind, "auth");
  assert.match(expired.message, /access token has expired/);

  const notAllowed = await make(() => reply(400, { error: { code: 131030, message: "Recipient phone number not in allowed list" } })).sendTemplate(msg);
  assert.equal(notAllowed.kind, "permanent");
  assert.match(notAllowed.message, /allowed list/);

  const busy = await make(() => reply(429, { error: { code: 130429, message: "Rate limit hit" } })).sendTemplate(msg);
  assert.equal(busy.kind, "retryable");

  const outage = await make(() => reply(503, null)).sendTemplate(msg);
  assert.equal(outage.kind, "unknown", "an outage answer might hide a send: don't resend");

  const noNetwork = await make(() => {
    throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ENOTFOUND" } });
  }).sendTemplate(msg);
  assert.equal(noNetwork.kind, "retryable", "never reached Meta: safe to retry");

  const slow = await make((_u, init) => new Promise((_r, reject) => init.signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" }))))).sendTemplate(msg);
  assert.equal(slow.kind, "unknown", "timed out mid-way: may have been sent");

  const noId = await make(() => reply(200, {})).sendTemplate(msg);
  assert.equal(noId.kind, "unknown");

  for (const r of [expired, notAllowed, busy, outage, noNetwork, slow, noId]) assert.equal(JSON.stringify(r).includes(TOKEN), false);
});

test("Cloud API: missing set-up, and the connection check", async () => {
  const noToken = await createCloudProvider({ token: "", phoneNumberId: "PN", graphVersion: "v25.0", fetchImpl: () => assert.fail("must not call Meta") }).sendTemplate(msg);
  assert.equal(noToken.kind, "config");
  assert.match(noToken.message, /WHATSAPP_ACCESS_TOKEN/);

  const ok = await createCloudProvider({ token: TOKEN, phoneNumberId: "PN", graphVersion: "v25.0", fetchImpl: fakeMeta(() => reply(200, { display_phone_number: "+1 555 0100", verified_name: "Test Number", quality_rating: "GREEN" })).fetchImpl }).checkConnection();
  assert.equal(ok.ok, true);
  assert.equal(ok.verifiedName, "Test Number");

  const bad = await createCloudProvider({ token: TOKEN, phoneNumberId: "PN", graphVersion: "v25.0", fetchImpl: fakeMeta(() => reply(400, { error: { code: 190 } })).fetchImpl }).checkConnection();
  assert.equal(bad.ok, false);
  assert.match(bad.message, /access token has expired/);
});

test("the mock provider records messages and sends nothing", async () => {
  const mock = createMockProvider();
  const r = await mock.sendTemplate(msg);
  assert.equal(r.ok, true);
  assert.equal(mock.sent.length, 1);
  const failing = createMockProvider(() => ({ ok: false, kind: "retryable", code: 131000, message: "temporary" }));
  assert.equal((await failing.sendTemplate(msg)).kind, "retryable");
});
