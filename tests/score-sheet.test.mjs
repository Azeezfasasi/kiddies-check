import { test } from "node:test";
import assert from "node:assert/strict";
import { isMultiCellPaste, parsePastedColumn, parseScoreCell, sheetTitleKey, summarizeSheet } from "../src/utils/scoreSheet.ts";

test("a score of 0 is a real score, saved as 0", () => {
  assert.deepEqual(parseScoreCell("0", 20), { status: "scored", score: 0 });
  assert.deepEqual(parseScoreCell(0, 20), { status: "scored", score: 0 });
});

test("blank means not recorded; Absent means absent", () => {
  assert.equal(parseScoreCell("", 20).status, "blank");
  assert.equal(parseScoreCell("   ", 20).status, "blank");
  assert.equal(parseScoreCell(undefined, 20).status, "blank");
  assert.equal(parseScoreCell("", 20, true).status, "absent");
  assert.equal(parseScoreCell("abs", 20).status, "absent");
  assert.equal(parseScoreCell("Absent", 20).status, "absent");
  assert.equal(parseScoreCell("12", 20, true).status, "invalid", "a score on an absent row is a mistake");
});

test("invalid scores: negative, not a number, above the maximum", () => {
  assert.match(parseScoreCell("-1", 20).message, /negative/);
  assert.match(parseScoreCell("abc", 20).message, /Not a number/);
  assert.match(parseScoreCell("12.5.1", 20).message, /Not a number/);
  assert.match(parseScoreCell("1e2", 20).message, /Not a number/);
  assert.match(parseScoreCell("21", 20).message, /Above the maximum \(20\)/);
  assert.equal(parseScoreCell("20", 20).status, "scored");
  assert.deepEqual(parseScoreCell("12,5", 20), { status: "scored", score: 12.5 });
  assert.deepEqual(parseScoreCell(" 7.25 ", 20), { status: "scored", score: 7.25 });
});

test("different maximum scores", () => {
  assert.equal(parseScoreCell("150", 200).status, "scored");
  assert.equal(parseScoreCell("150", 100).status, "invalid");
  const s = summarizeSheet([{ score: "15", absent: false }, { score: "10", absent: false }], 20);
  assert.equal(s.average, 62.5);
  assert.equal(s.highest, 75);
  assert.equal(s.lowest, 50);
});

test("blank and absent don't count in the average, highest or lowest; 0 does", () => {
  const s = summarizeSheet(
    [
      { score: "10", absent: false },
      { score: "0", absent: false },
      { score: "", absent: false },
      { score: "", absent: true },
      { score: "x", absent: false },
    ],
    10
  );
  assert.deepEqual(
    { scored: s.scored, absent: s.absent, blank: s.blank, invalid: s.invalid, entered: s.entered, average: s.average, highest: s.highest, lowest: s.lowest },
    { scored: 2, absent: 1, blank: 1, invalid: 1, entered: 3, average: 50, highest: 100, lowest: 0 }
  );
  const none = summarizeSheet([{ score: "", absent: true }], 10);
  assert.equal(none.average, null);
});

test("pasted scores from Excel / Google Sheets", () => {
  assert.deepEqual(parsePastedColumn("12\n15\n\nabs\n9\n"), ["12", "15", "", "abs", "9"]);
  assert.deepEqual(parsePastedColumn("12\r\n15\r\n"), ["12", "15"]);
  assert.deepEqual(parsePastedColumn("12\tAisha\n15\tBola"), ["12", "15"], "only the first column");
  assert.equal(isMultiCellPaste("12\n15"), true);
  assert.equal(isMultiCellPaste("12\n"), false, "one cell copied from Excel ends with a newline");
  assert.equal(isMultiCellPaste("12"), false);
});

test("the same sheet title ignores capitals and extra spaces", () => {
  assert.equal(sheetTitleKey("  Week 3   Test "), sheetTitleKey("week 3 test"));
  assert.equal(sheetTitleKey(undefined), "");
});
