// Turns recurring task rules into real dated rows ("occurrences").
// Safe to run any number of times: rows that already exist are skipped.
import { config } from "./config.js";
import { query, run } from "./db.js";
import { addDays, combine, iso, today } from "./time.js";
import { occursOn } from "./engine.js";

export async function materialise(daysAhead = config.horizonDays, daysBack = 3) {
  const tasks = await query("SELECT * FROM tasks WHERE active = 1");
  const start = today();
  const stamp = iso();
  const rows = [];

  for (const task of tasks) {
    // A task never gets dates before the day it was created, so a brand-new
    // board does not open with a made-up week of "overdue" work.
    const born = (task.created_at || start).slice(0, 10);
    for (let delta = -daysBack; delta <= daysAhead; delta++) {
      const day = addDays(start, delta);
      if (day < born || !occursOn(task, day)) continue;

      const startAt = combine(day, task.start_time, "09:00");
      let dueAt = combine(day, task.end_time, "18:00");
      if (dueAt <= startAt) dueAt = iso(new Date(new Date(dueAt).getTime() + 86400000)); // crosses midnight
      rows.push([task.id, day, startAt, dueAt, stamp]);
    }
  }

  // Insert in chunks so one query never gets too large.
  let created = 0;
  for (let i = 0; i < rows.length; i += 400) {
    const chunk = rows.slice(i, i + 400);
    const values = chunk.map((_, n) => `($${n * 5 + 1},$${n * 5 + 2},$${n * 5 + 3},$${n * 5 + 4},$${n * 5 + 5})`);
    created += await run(
      `INSERT INTO occurrences (task_id, due_date, start_at, due_at, created_at)
       VALUES ${values.join(",")} ON CONFLICT (task_id, due_date) DO NOTHING`,
      chunk.flat()
    );
  }
  return created;
}
