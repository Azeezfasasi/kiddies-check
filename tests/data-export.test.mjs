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

const X = await import("../src/utils/dataExport.ts");
const { buildWorkbook, sortRows } = await import("../src/utils/dataExportWorkbook.ts");

test("every group's sections exist, each section has tabs and columns", () => {
  for (const g of X.EXPORT_GROUPS) for (const s of g.sections) assert.ok(X.EXPORT_SECTIONS.includes(s), s);
  for (const s of X.EXPORT_SECTIONS) {
    assert.ok(X.PAGE_SIZE[s] > 0, s);
    for (const t of X.TABS_FOR[s]) {
      assert.ok(X.TABS[t]?.columns.length, t);
      assert.ok(X.TABS[t].name.length <= 31, `${t}: Excel tab names are at most 31 characters`);
    }
  }
  assert.deepEqual(X.BURSAR_SECTIONS.sort(), ["bills", "payments", "students"]);
  // Dated groups are exactly those with a dated section
  for (const g of X.EXPORT_GROUPS) assert.equal(g.dated, g.sections.some((s) => X.DATED_SECTIONS.includes(s)), g.key);
});

test("parseRange checks dates", () => {
  assert.deepEqual(X.parseRange("", ""), { from: null, to: null });
  assert.deepEqual(X.parseRange("2026-09-01", "2026-12-18"), { from: "2026-09-01", to: "2026-12-18" });
  assert.deepEqual(X.parseRange("2026-09-01", null), { from: "2026-09-01", to: null });
  assert.ok("error" in X.parseRange("2026-12-18", "2026-09-01"));
  assert.ok("error" in X.parseRange("01/09/2026", "2026-12-18"));
  assert.ok("error" in X.parseRange("2026-02-30x", ""));
  assert.ok("error" in X.parseRange("2000-01-01", "2026-01-01"));
  assert.ok("error" in X.parseRange({ $gt: "" }, ""));
});

test("attendance summary counts per student; late counts as attending", () => {
  const rows = [
    { studentId: "a", admissionNo: "1", student: "Ada", class: "JSS1", status: "Present" },
    { studentId: "a", admissionNo: "1", student: "Ada", class: "JSS1", status: "Late" },
    { studentId: "a", admissionNo: "1", student: "Ada", class: "JSS1", status: "Absent" },
    { studentId: "a", admissionNo: "1", student: "Ada", class: "JSS1", status: "Absent" },
    { studentId: "b", admissionNo: "2", student: "Bola", class: "Basic 1", status: "Present" },
  ];
  const s = X.attendanceSummary(rows);
  assert.equal(s.length, 2);
  assert.equal(s[0].student, "Bola", "sorted by class then name");
  const ada = s.find((r) => r.student === "Ada");
  assert.deepEqual([ada.present, ada.late, ada.absent, ada.days, ada.rate], [1, 1, 2, 4, 50]);
  assert.deepEqual(X.attendanceSummary([]), []);
});

test("file name is safe and dated", () => {
  assert.equal(X.exportFileName("Holy Kids School", "2026-12-26"), "Holy Kids School – data – 26 Dec 2026.xlsx");
  assert.equal(X.exportFileName('A/B: "C"*?', "2026-01-05"), "A B C – data – 5 Jan 2026.xlsx");
  assert.equal(X.exportFileName("", "2026-01-05"), "School – data – 5 Jan 2026.xlsx");
});

test("sortRows orders by each tab's keys, blanks last, numbers in order", () => {
  const rows = [{ date: "2026-10-02", class: "B", student: "Z" }, { date: "2026-10-01", class: "B", student: "A" }, { date: "2026-10-01", class: "A", student: "Y" }, { date: null, class: "A", student: "A" }];
  assert.deepEqual(sortRows("attendance", rows).map((r) => r.student), ["Y", "A", "Z", "A"]);
  assert.deepEqual(sortRows("students", [{ class: "Basic 10" }, { class: "Basic 2" }]).map((r) => r.class), ["Basic 2", "Basic 10"]);
});

test("workbook: about tab, frozen headers, real dates and amounts, empty-tab note", async () => {
  const wb = await buildWorkbook(
    [
      { key: "payments", rows: [{ paidOn: "2026-12-05", receiptNo: "R1", student: "Ada", amount: 50000, cancelled: "No" }] },
      { key: "staff-attendance", rows: [] },
      { key: "students", rows: [{ firstName: "=HYPERLINK(\"x\")", lastName: "Obi", dateOfBirth: "2015-03-09" }] },
    ],
    { schoolName: "Holy Kids", downloadedBy: "Leader", downloadedOn: "26 Dec 2026", period: "1 Sept 2026 to 18 Dec 2026", parts: ["Payments", "Staff attendance", "Students"] }
  );
  assert.deepEqual(wb.worksheets.map((w) => w.name), ["About this file", "Payments", "Staff attendance", "Students"]);
  const pay = wb.getWorksheet("Payments");
  assert.equal(pay.getRow(1).getCell(1).value, "Date paid");
  assert.equal(pay.views[0].ySplit, 1);
  const paid = pay.getRow(2).getCell(1).value;
  assert.ok(paid instanceof Date && paid.toISOString() === "2026-12-05T00:00:00.000Z");
  const amountCol = X.TABS.payments.columns.findIndex((c) => c.key === "amount") + 1;
  assert.equal(pay.getRow(2).getCell(amountCol).value, 50000);
  assert.equal(pay.getColumn(amountCol).numFmt, "#,##0.00");
  assert.equal(wb.getWorksheet("Staff attendance").getRow(2).getCell(1).value, "No records for these dates.");
  // Text that looks like a formula stays text (never runs as a formula)
  const st = wb.getWorksheet("Students");
  const fn = st.getRow(2).getCell(X.TABS.students.columns.findIndex((c) => c.key === "firstName") + 1);
  assert.equal(fn.type, 3 /* String */);
  const buf = await wb.xlsx.writeBuffer();
  assert.ok(buf.byteLength > 1000);
});
