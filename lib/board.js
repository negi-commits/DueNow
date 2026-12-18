// Reading tasks for the board and the dashboard numbers.
import { config } from "./config.js";
import { query, queryOne, run } from "./db.js";
import { decorate } from "./engine.js";
import { addDays, iso, today, weekdayOf } from "./time.js";

// Every dated task joined with its task details.
export const OCC_SELECT = `
SELECT o.id, o.task_id, o.due_date, o.start_at, o.due_at, o.status, o.progress,
       o.note, o.completed_at, o.completed_by,
       t.sno, t.title, t.category, t.owner, t.outlet, t.date_label, t.frequency,
       t.remarks, t.severity, t.start_time, t.end_time
FROM occurrences o JOIN tasks t ON t.id = o.task_id
WHERE t.active = 1`;

const OPEN = "o.status NOT IN ('done','skipped')";

export async function getOccurrence(id) {
  return queryOne(`${OCC_SELECT} AND o.id = $1`, [id]);
}

export async function logActivity(occurrenceId, taskId, action, detail = "", actor = "system", note = "") {
  await run(
    "INSERT INTO activity (occurrence_id, task_id, action, detail, note, actor, at) VALUES ($1,$2,$3,$4,$5,$6,$7)",
    [occurrenceId, taskId, action, detail, note.slice(0, 400), actor, iso()]
  );
}

// The live board. scope = today | week | month | overdue | open | all
export async function getBoard({ scope = "today", owner, outlet, category, status, q }) {
  const ref = new Date();
  const params = [];
  const p = (value) => {
    params.push(value);
    return `$${params.length}`;
  };
  const day = today(ref);
  const now = iso(ref);
  let sql = OCC_SELECT;

  // Open work from earlier days always stays on the board until it is closed.
  if (scope === "today") {
    sql += ` AND (o.due_date = ${p(day)} OR (o.due_at < ${p(now)} AND ${OPEN}))`;
  } else if (scope === "week") {
    const monday = addDays(day, -weekdayOf(day));
    sql += ` AND (o.due_date BETWEEN ${p(monday)} AND ${p(addDays(monday, 6))} OR (o.due_at < ${p(now)} AND ${OPEN}))`;
  } else if (scope === "month") {
    sql += ` AND (LEFT(o.due_date, 7) = ${p(day.slice(0, 7))} OR (o.due_at < ${p(now)} AND ${OPEN}))`;
  } else if (scope === "overdue") {
    sql += ` AND o.due_at < ${p(now)} AND ${OPEN}`;
  } else if (scope === "open") {
    sql += ` AND ${OPEN} AND o.due_date <= ${p(addDays(day, config.horizonDays))}`;
  }

  if (owner) sql += ` AND t.owner = ${p(owner)}`;
  if (outlet) sql += ` AND t.outlet LIKE ${p(`%${outlet}%`)}`;
  if (category) sql += ` AND t.category = ${p(category)}`;
  if (status) sql += ` AND o.status = ${p(status)}`;
  if (q) {
    const like = p(`%${q}%`);
    sql += ` AND (t.title ILIKE ${like} OR t.remarks ILIKE ${like} OR t.sno ILIKE ${like})`;
  }

  const items = decorate(await query(sql, params), ref);
  return { scope, server_time: iso(ref), count: items.length, items };
}

// Numbers for the cards and charts at the top of the dashboard.
export async function getStats() {
  const ref = new Date();
  const day = today(ref);
  const now = iso(ref);

  const rows = decorate(
    await query(`${OCC_SELECT} AND (o.due_date = $1 OR (o.due_at < $2 AND ${OPEN}))`, [day, now]),
    ref
  );

  const states = {};
  for (const r of rows) states[r.state] = (states[r.state] || 0) + 1;
  const done = (states.done || 0) + (states.late_done || 0);
  const total = rows.length;

  // Last 14 days: how many finished, how many were missed.
  const trendRows = await query(
    `SELECT o.due_date AS day, COUNT(*) AS total,
            SUM(CASE WHEN o.status = 'done' THEN 1 ELSE 0 END) AS done,
            SUM(CASE WHEN ${OPEN} AND o.due_at < $1 THEN 1 ELSE 0 END) AS missed
     FROM occurrences o JOIN tasks t ON t.id = o.task_id
     WHERE t.active = 1 AND o.due_date BETWEEN $2 AND $3
     GROUP BY o.due_date ORDER BY o.due_date`,
    [now, addDays(day, -13), day]
  );
  const byDay = Object.fromEntries(trendRows.map((r) => [r.day, r]));
  const trend = [];
  for (let i = 13; i >= 0; i--) {
    const d = addDays(day, -i);
    const r = byDay[d];
    trend.push({ day: d, total: r?.total || 0, done: r?.done || 0, missed: r?.missed || 0 });
  }

  const byOwner = await query(
    `SELECT t.owner, COUNT(*) AS total,
            SUM(CASE WHEN o.status = 'done' THEN 1 ELSE 0 END) AS done,
            SUM(CASE WHEN ${OPEN} AND o.due_at < $1 THEN 1 ELSE 0 END) AS overdue
     FROM occurrences o JOIN tasks t ON t.id = o.task_id
     WHERE t.active = 1 AND o.due_date <= $2 AND o.due_date >= $3
     GROUP BY t.owner ORDER BY overdue DESC, total DESC`,
    [now, day, addDays(day, -6)]
  );

  return {
    server_time: now,
    today_total: total,
    done,
    open: total - done,
    overdue: states.overdue || 0,
    due_soon: (states.due_soon || 0) + (states.critical || 0),
    approaching: states.approaching || 0,
    completion_pct: total ? Math.round((done / total) * 100) : 0,
    on_time_pct: done ? Math.round(((states.done || 0) / done) * 100) : 100,
    states,
    trend,
    by_owner: byOwner,
  };
}
