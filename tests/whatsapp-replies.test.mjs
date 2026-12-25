import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DAILY_REPLY_LIMIT, FREE_REPLIES_PER_MONTH, FREE_REPLIES_STOP_AT, FREE_REPLIES_WARN_AT, REPLY_WINDOW_MS,
  attendanceText, contactText, feesText, menuText, notEnabledText, optedOutText, replyIntent, resultsText, unmatchedText,
} from "../src/utils/whatsappReplies.ts";

test("replyIntent understands numbers, words and loose phrasing", () => {
  const cases = {
    "1": "attendance", " One ": "attendance", "Is Ada absent?": "attendance", "attendance today": "attendance",
    "2": "fees", "2.": "fees", "school fees": "fees", "What's my balance": "fees", "how much do I owe": "fees",
    "3": "results", "report card": "results", "CBT result?": "results", "exam scores": "results",
    "4": "contact", "school phone number": "contact", "address": "contact",
    "START": "start", "unstop": "start", "resume": "start",
    "Hi": "menu", "": "menu", "thanks": "menu", "12": "menu", "5": "menu", "👍": "menu",
  };
  for (const [text, want] of Object.entries(cases)) assert.equal(replyIntent(text), want, JSON.stringify(text));
  assert.equal(replyIntent(null), "menu");
});

test("limits keep us inside the free allowance", () => {
  assert.ok(FREE_REPLIES_WARN_AT < FREE_REPLIES_STOP_AT && FREE_REPLIES_STOP_AT < FREE_REPLIES_PER_MONTH);
  assert.equal(DAILY_REPLY_LIMIT, 5);
  assert.ok(REPLY_WINDOW_MS < 24 * 3_600_000);
});

test("menu lists the four options and STOP", () => {
  const t = menuText("Ngozi", ["Holy Kids", "Holy Kids", "Bright Stars"]);
  assert.match(t, /^Hi Ngozi, this is Kiddies Check for Holy Kids and Bright Stars\./);
  for (const n of ["1 –", "2 –", "3 –", "4 –", "STOP"]) assert.ok(t.includes(n), n);
  assert.match(menuText("", []), /^Hi, this is Kiddies Check\. Reply/);
});

test("no-match, opted-out and not-enabled messages share no child details", () => {
  const u = unmatchedText("https://app.example");
  assert.ok(u.includes("https://app.example") && /can't share/.test(u));
  assert.match(optedOutText(), /START/);
  assert.match(notEnabledText([]), /^Your child's school hasn't/);
  assert.match(notEnabledText(["A", "B"]), /^A and B hasn't/);
});

test("attendance answer", () => {
  assert.match(attendanceText("Mon 7 Dec", [], true), /couldn't find/);
  assert.equal(attendanceText("Sat 5 Dec", [{ child: "Ada", school: "S", status: null }], false), "No school today (Sat 5 Dec).");
  const t = attendanceText("Mon 7 Dec", [{ child: "Ada", school: "S", status: "absent" }, { child: "Obi", school: "S", status: null }], true);
  assert.equal(t, "Attendance today (Mon 7 Dec):\nAda – absent\nObi – not marked yet");
  // A mark on a non-school day is still shown
  assert.match(attendanceText("Sat", [{ child: "Ada", school: "S", status: "present" }], false), /Ada – present/);
});

test("fees answer shows the balance and a sign-in link", () => {
  assert.equal(feesText([], ["Ada", "Obi"], "L"), "No unpaid school fees for Ada and Obi.");
  const t = feesText([{ child: "Ada", term: "First term 2026/2027", balance: "₦45,000", due: "15 Jan" }, { child: "Obi", term: "First term", balance: "₦5,000", due: null }], ["Ada", "Obi"], "https://x/billing");
  assert.ok(t.includes("Ada – First term 2026/2027: ₦45,000 outstanding (due 15 Jan)"));
  assert.ok(t.includes("Obi – First term: ₦5,000 outstanding\n"));
  assert.ok(t.endsWith("https://x/billing"));
});

test("results answer never carries a score", () => {
  assert.match(resultsText([], "L"), /No new results/);
  const t = resultsText([{ child: "Ada", what: "First term report card" }], "L");
  assert.equal(t, "Results ready to view:\nAda – First term report card\n\nSign in to see them: L");
});

test("contact answer and length cap", () => {
  assert.equal(contactText([{ school: "Holy Kids", phone: "0801", email: null }]), "Contact the school:\nHoly Kids · 0801");
  assert.match(contactText([]), /directly/);
  const many = Array.from({ length: 200 }, (_, i) => ({ child: `Child number ${i}`, what: "x".repeat(50) }));
  assert.ok(resultsText(many, "L").length <= 1500);
  const long = contactText(Array.from({ length: 100 }, (_, i) => ({ school: `School ${i} ${"y".repeat(30)}` })));
  assert.ok(long.length <= 1500 && long.endsWith("…"));
});
