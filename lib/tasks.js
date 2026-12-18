// Creating, editing and removing recurring tasks.
import { ApiError } from "./http.js";
import { logActivity } from "./board.js";
import { insertId, query, queryOne, run } from "./db.js";
import { materialise } from "./materialise.js";
import { iso, today } from "./time.js";

const FREQUENCIES = ["daily", "weekdays", "alternate_day", "weekly", "monthly_date", "monthly_week", "quarterly", "adhoc"];

// Check and tidy what the browser sent.
export function cleanTask(body) {
  const title = String(body.title ?? "").trim();
  if (!title) throw new ApiError(400, "Title is required");
  const frequency = body.frequency ?? "daily";
  if (!FREQUENCIES.includes(frequency)) throw new ApiError(400, `frequency must be one of: ${FREQUENCIES.join(", ")}`);
  const severity = Math.max(1, Math.min(4, parseInt(body.severity ?? 2, 10) || 2));
  const intOrNull = (v) => (v === undefined || v === null || v === "" ? null : parseInt(v, 10));

  return {
    sno: String(body.sno ?? ""),
    title,
    category: body.category || "General",
    owner: body.owner || "Unassigned",
    outlet: body.outlet || "",
    date_label: body.date_label || "",
    start_time: body.start_time || null,
    end_time: body.end_time || "18:00",
    frequency,
    weekday: intOrNull(body.weekday),
    month_day: intOrNull(body.month_day),
    week_of_month: intOrNull(body.week_of_month),
    anchor_date: body.anchor_date || null,
    severity,
    remarks: body.remarks || "",
    active: body.active === false || body.active === 0 ? 0 : 1,
  };
}

export function listTasks() {
  return query(
    `SELECT * FROM tasks
     ORDER BY (CASE WHEN sno ~ '^[0-9]+$' THEN sno::int ELSE 9999 END), sno`
  );
}

export async function createTask(body, actor) {
  const t = cleanTask(body);
  const stamp = iso();
  const id = await insertId(
    `INSERT INTO tasks (sno, title, category, owner, outlet, date_label, start_time, end_time,
       frequency, weekday, month_day, week_of_month, anchor_date, severity, remarks, active, created_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$17)`,
    [t.sno, t.title, t.category, t.owner, t.outlet, t.date_label, t.start_time, t.end_time, t.frequency,
     t.weekday, t.month_day, t.week_of_month, t.anchor_date, t.severity, t.remarks, t.active, stamp]
  );
  await materialise();
  await logActivity(null, id, "task:create", t.title, actor);
  return queryOne("SELECT * FROM tasks WHERE id = $1", [id]);
}

export async function updateTask(id, body, actor) {
  if (!(await queryOne("SELECT 1 AS x FROM tasks WHERE id = $1", [id]))) throw new ApiError(404, "Task not found");
  const t = cleanTask(body);
  await run(
    `UPDATE tasks SET sno=$1, title=$2, category=$3, owner=$4, outlet=$5, date_label=$6, start_time=$7,
       end_time=$8, frequency=$9, weekday=$10, month_day=$11, week_of_month=$12, anchor_date=$13,
       severity=$14, remarks=$15, active=$16, updated_at=$17 WHERE id=$18`,
    [t.sno, t.title, t.category, t.owner, t.outlet, t.date_label, t.start_time, t.end_time, t.frequency,
     t.weekday, t.month_day, t.week_of_month, t.anchor_date, t.severity, t.remarks, t.active, iso(), id]
  );
  // Future pending dates must pick up the new times, so rebuild them.
  await run("DELETE FROM occurrences WHERE task_id = $1 AND status = 'pending' AND due_date > $2", [id, today()]);
  await materialise();
  await logActivity(null, id, "task:update", t.title, actor);
  return queryOne("SELECT * FROM tasks WHERE id = $1", [id]);
}

// Soft delete by default (hides the task); hard = remove it and its history.
export async function deleteTask(id, hard, actor) {
  if (hard) await run("DELETE FROM tasks WHERE id = $1", [id]);
  else await run("UPDATE tasks SET active = 0, updated_at = $1 WHERE id = $2", [iso(), id]);
  await logActivity(null, id, "task:delete", `hard=${hard}`, actor);
  return { ok: true, task_id: id, hard };
}
