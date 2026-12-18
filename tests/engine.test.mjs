// Run with:  npm test
// Checks the date rules and deadline states. No database needed.
import assert from "node:assert/strict";
import { test } from "node:test";
import { computeState, decorate, dueStages, nthWeekdayOfMonth, occursOn } from "../lib/engine.js";
import { addDays, combine, iso, today, weekdayOf } from "../lib/time.js";

const MON = 0, WED = 2;

test("daily happens every day", () => {
  for (let d = 1; d <= 7; d++) assert.ok(occursOn({ frequency: "daily" }, `2026-12-0${d}`));
});

test("weekly only on its weekday", () => {
  assert.ok(occursOn({ frequency: "weekly", weekday: WED }, "2026-12-09"));
  assert.ok(!occursOn({ frequency: "weekly", weekday: WED }, "2026-12-10"));
});

test("alternate_day skips every other day, and Sundays", () => {
  const task = { frequency: "alternate_day", anchor_date: "2026-12-01" };
  assert.ok(occursOn(task, "2026-12-03"));
  assert.ok(!occursOn(task, "2026-12-04"));
  assert.ok(!occursOn(task, "2026-12-13")); // a Sunday, even though the parity matches
});

test("monthly_date uses the last day of a short month", () => {
  assert.ok(occursOn({ frequency: "monthly_date", month_day: 7 }, "2027-03-07"));
  assert.ok(!occursOn({ frequency: "monthly_date", month_day: 7 }, "2027-03-08"));
  assert.ok(occursOn({ frequency: "monthly_date", month_day: 31 }, "2027-02-28"));
});

test("monthly_week finds the 2nd Monday", () => {
  assert.equal(nthWeekdayOfMonth(2026, 12, MON, 2), "2026-12-14");
  assert.equal(nthWeekdayOfMonth(2026, 12, MON, 5), null);
  assert.ok(occursOn({ frequency: "monthly_week", week_of_month: 2, weekday: MON }, "2026-12-14"));
});

test("weekdays skips Sunday only", () => {
  assert.ok(!occursOn({ frequency: "weekdays" }, "2026-12-13"));
  assert.ok(occursOn({ frequency: "weekdays" }, "2026-12-12"));
});

test("adhoc never repeats by itself", () => {
  assert.ok(!occursOn({ frequency: "adhoc" }, "2026-12-14"));
});

test("time helpers keep the business time zone", () => {
  assert.equal(weekdayOf("2026-12-14"), MON);
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(combine("2026-12-18", "09:30"), "2026-12-18T09:30:00+05:30");
  assert.match(iso(), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/);
  assert.equal(today().length, 10);
});

// Build a task that is due `minutes` from `ref`.
function dueIn(ref, minutes, extra = {}) {
  const due = new Date(ref.getTime() + minutes * 60000);
  return { due_at: iso(due), start_at: iso(due), status: "pending", severity: 2, progress: 0, ...extra };
}

const ref = new Date("2026-12-18T06:00:00Z"); // 11:30 in India

test("deadline states", () => {
  assert.equal(computeState(dueIn(ref, -5), ref).state, "overdue");
  assert.equal(computeState(dueIn(ref, 10), ref).state, "critical");
  assert.equal(computeState(dueIn(ref, 45), ref).state, "due_soon");
  assert.equal(computeState(dueIn(ref, 200), ref).state, "approaching");
  assert.equal(computeState(dueIn(ref, 400), ref).state, "scheduled");
  assert.equal(computeState(dueIn(ref, 60 * 30), ref).state, "upcoming");
});

test("finishing late is tracked", () => {
  const onTime = dueIn(ref, 30, { status: "done", completed_at: iso(ref) });
  assert.equal(computeState(onTime, ref).state, "done");
  const late = dueIn(ref, -30, { status: "done", completed_at: iso(ref) });
  assert.equal(computeState(late, ref).state, "late_done");
});

test("important tasks get a louder alert", () => {
  assert.equal(computeState(dueIn(ref, 45, { severity: 2 }), ref).urgency, 4);
  assert.equal(computeState(dueIn(ref, 45, { severity: 4 }), ref).urgency, 5);
});

test("overdue work is sorted to the top, most late first", () => {
  const rows = decorate(
    [
      { id: 1, ...dueIn(ref, 400) },
      { id: 2, ...dueIn(ref, -10) },
      { id: 3, ...dueIn(ref, -90) },
      { id: 4, ...dueIn(ref, 20) },
    ],
    ref
  );
  assert.deepEqual(rows.map((r) => r.id), [3, 2, 4, 1]);
  assert.equal(rows[0].priority_position, 1);
});

test("only one alert stage fires at a time", () => {
  assert.deepEqual(dueStages(dueIn(ref, 500), ref), []);
  assert.deepEqual(dueStages(dueIn(ref, 200), ref), [["lead_240", 3]]);
  assert.deepEqual(dueStages(dueIn(ref, 50), ref), [["lead_60", 4]]);
  assert.deepEqual(dueStages(dueIn(ref, 10), ref), [["lead_15", 5]]);
  assert.deepEqual(dueStages(dueIn(ref, -5), ref), [["due", 5]]);
  assert.deepEqual(dueStages(dueIn(ref, -130), ref), [["overdue_1", 5]]);
  assert.deepEqual(dueStages(dueIn(ref, -60 * 24 * 3), ref), []); // too old - the daily summary covers it
  assert.deepEqual(dueStages(dueIn(ref, 10, { status: "done" }), ref), []);
});
