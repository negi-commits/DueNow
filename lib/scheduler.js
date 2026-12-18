// The deadline scanner. "scan()" looks at every open task and sends the alert
// that is due right now. An external timer (cron-job.org) calls it every few
// minutes, and the open dashboard calls it every minute as a backup.
import { config } from "./config.js";
import { actionPath, viewPath } from "./actions.js";
import { query, queryOne } from "./db.js";
import { URGENCY_LABEL, computeState, dueStages } from "./engine.js";
import { materialise } from "./materialise.js";
import { dispatch } from "./notifier.js";
import { iso, today } from "./time.js";

const HEADLINES = {
  due: "DEADLINE REACHED",
  lead_240: "Due in 4 hours",
  lead_60: "Due in 1 hour",
  lead_15: "Due in 15 minutes",
};

function headline(stage) {
  if (HEADLINES[stage]) return HEADLINES[stage];
  if (stage.startsWith("lead_")) return `Due in ${stage.split("_")[1]} minutes`;
  if (stage.startsWith("overdue_")) return "STILL OVERDUE";
  return stage;
}

function formatMinutes(total) {
  const m = Math.abs(Math.round(total));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return m % 60 ? `${h}h ${m % 60}m` : `${h}h`;
  const d = Math.floor(h / 24);
  return h % 24 ? `${d}d ${h % 24}h` : `${d}d`;
}

// The buttons shown inside the notification. The first two are the ones most
// browsers display, so the most useful go first.
export function buildActions(occurrenceId) {
  const button = (title, action) => ({ action, title, url: actionPath(occurrenceId, action) });
  return [button("✓ Done", "done"), button("⏰ Later", "later"), button("○ Pending", "pending")];
}

export async function scan() {
  const ref = new Date();
  const created = await materialise();

  // Nothing further than 5 hours away can need an alert yet.
  const horizon = iso(new Date(ref.getTime() + 300 * 60000));
  const floor = iso(new Date(ref.getTime() - 14 * 86400000));

  const rows = await query(
    `SELECT o.*, t.title, t.owner, t.category, t.severity, t.sno, t.remarks
     FROM occurrences o JOIN tasks t ON t.id = o.task_id
     WHERE o.status NOT IN ('done','skipped') AND o.due_at <= $1 AND o.due_at >= $2 AND t.active = 1
     ORDER BY o.due_at`,
    [horizon, floor]
  );

  let sent = 0;

  for (const row of rows) {
    if (sent >= config.maxAlertsPerTick) break; // safety limit; the rest go next scan
    const state = computeState(row, ref);

    for (const [stage, urgency] of dueStages(row, ref)) {
      const label = URGENCY_LABEL[urgency];
      const timing = state.is_overdue
        ? `OVERDUE by ${formatMinutes(state.overdue_minutes)}`
        : `${formatMinutes(state.minutes_left)} left`;

      const result = await dispatch({
        occurrenceId: row.id,
        stage,
        urgency,
        title: `[${label}] ${headline(stage)} - ${row.title}`,
        body:
          `#${row.sno || row.task_id} ${row.title}\n` +
          `Owner: ${row.owner}  |  Window: ${state.window}\n` +
          `Due: ${row.due_at.slice(0, 16).replace("T", " ")}  |  ${timing}\n` +
          `Status: ${row.status}  |  Progress: ${row.progress}%`,
        click: viewPath(row.id),
        actions: buildActions(row.id),
        extra: { task_id: row.task_id, occurrence_id: row.id, state: state.state, due_at: row.due_at, owner: row.owner },
      });
      // Count it only if something new really went out.
      if (result.inapp || result.webhook || (result.push && !result.push.skipped)) sent++;
    }
  }

  return { created, alerts: sent, checked: rows.length, at: iso(ref) };
}

// One summary message each morning (the first scan after 09:00 sends it).
export async function dailyDigest() {
  const ref = new Date();
  const day = today(ref);
  const stage = `digest_${day}`;

  const already = await queryOne(
    "SELECT 1 AS x FROM notifications WHERE occurrence_id IS NULL AND stage = $1 AND channel = 'inapp'",
    [stage]
  );
  if (already) return { skipped: "already sent today" };

  const rows = await query(
    `SELECT o.*, t.title, t.owner, t.severity, t.sno
     FROM occurrences o JOIN tasks t ON t.id = o.task_id
     WHERE t.active = 1 AND (o.due_date = $1 OR (o.status NOT IN ('done','skipped') AND o.due_at < $2))`,
    [day, iso(ref)]
  );
  const todays = rows.filter((r) => r.due_date === day);
  const overdue = rows.filter((r) => computeState(r, ref).is_overdue);
  const urgency = overdue.length ? 5 : 3;

  const lines = [`${todays.length} task(s) scheduled today.`, ""];
  if (overdue.length) {
    lines.push("CARRIED OVER / OVERDUE - clear these first:");
    overdue
      .sort((a, b) => a.due_at.localeCompare(b.due_at))
      .slice(0, 10)
      .forEach((r) => lines.push(`  - #${r.sno || r.task_id} ${r.title} (${r.owner})`));
    lines.push("");
  }
  todays
    .sort((a, b) => a.due_at.localeCompare(b.due_at))
    .slice(0, 15)
    .forEach((r) => lines.push(`  ${r.due_at.slice(11, 16)}  ${r.title} - ${r.owner}`));

  await dispatch({
    stage,
    urgency,
    title: `[${overdue.length ? "CRITICAL" : "MEDIUM"}] Daily plan - ${todays.length} tasks, ${overdue.length} overdue`,
    body: lines.join("\n"),
  });
  return { today: todays.length, overdue: overdue.length };
}

// Run the digest if it is 09:00 or later and has not gone out today.
export async function maybeDigest() {
  const hour = parseInt(iso().slice(11, 13), 10);
  return hour >= 9 ? dailyDigest() : { skipped: "before 09:00" };
}

