// The "brain": which tasks happen on which day, and how urgent each one is now.
// This file does not touch the database, so it is easy to test.
import { config } from "./config.js";
import { weekdayOf, daysBetween } from "./time.js";

// state        light    meaning
// done         green    finished on time
// late_done    teal     finished after the deadline
// overdue      red      deadline passed, still open  -> shown first
// critical     red      15 minutes or less left
// due_soon     amber    1 hour or less left
// approaching  yellow   4 hours or less left
// scheduled    blue     later today
// upcoming     slate    a future day
export const STATE_RANK = {
  overdue: 0, critical: 1, due_soon: 2, approaching: 3, blocked: 4,
  scheduled: 5, upcoming: 6, late_done: 7, done: 8, skipped: 9,
};

export const STATE_LIGHT = {
  overdue: "red", critical: "red", due_soon: "amber", approaching: "yellow",
  blocked: "purple", scheduled: "blue", upcoming: "slate",
  late_done: "teal", done: "green", skipped: "slate",
};

// Urgency goes from 1 (quiet) to 5 (loudest). It sets how the notification behaves.
export const STATE_URGENCY = {
  overdue: 5, critical: 5, due_soon: 4, approaching: 3, blocked: 4,
  scheduled: 2, upcoming: 1, late_done: 1, done: 1, skipped: 1,
};

export const URGENCY_LABEL = { 5: "CRITICAL", 4: "HIGH", 3: "MEDIUM", 2: "LOW", 1: "INFO" };

// ---------------------------------------------------------------- recurrence
// The nth weekday of a month, e.g. the 2nd Monday. Returns "YYYY-MM-DD" or null.
export function nthWeekdayOfMonth(year, month, weekday, nth) {
  const first = `${year}-${String(month).padStart(2, "0")}-01`;
  const offset = (weekday - weekdayOf(first) + 7) % 7;
  const dayNumber = 1 + offset + (nth - 1) * 7;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (dayNumber > lastDay) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(dayNumber).padStart(2, "0")}`;
}

// Does this task happen on this day?
export function occursOn(task, day) {
  const frequency = (task.frequency || "adhoc").toLowerCase();
  const [year, month, dayOfMonth] = day.split("-").map(Number);
  const weekday = weekdayOf(day);

  switch (frequency) {
    case "daily":
      return true;
    case "weekdays": // Monday to Saturday
      return weekday !== 6;
    case "alternate_day": {
      const anchor = task.anchor_date || "2026-01-01";
      const diff = daysBetween(anchor, day);
      return (((diff % 2) + 2) % 2 === 0) && weekday !== 6;
    }
    case "weekly":
      return weekday === (task.weekday ?? 0);
    case "monthly_date": {
      // On a short month, use the last day instead of skipping the task.
      const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
      return dayOfMonth === Math.min(task.month_day || 1, lastDay);
    }
    case "monthly_week":
      return nthWeekdayOfMonth(year, month, task.weekday ?? 0, task.week_of_month || 1) === day;
    case "quarterly": // the 7th of January, April, July and October
      return [1, 4, 7, 10].includes(month) && dayOfMonth === (task.month_day || 7);
    default:
      return false; // "adhoc" tasks are created by hand
  }
}

// ------------------------------------------------------------------- state
// Work out the live state of one dated task.
export function computeState(occ, ref = new Date()) {
  const dueAt = new Date(occ.due_at);
  const startAt = occ.start_at ? new Date(occ.start_at) : dueAt;
  const minutesLeft = (dueAt - ref) / 60000;
  const status = occ.status || "pending";

  let state;
  if (status === "done") {
    const late = occ.completed_at && new Date(occ.completed_at) > dueAt;
    state = late ? "late_done" : "done";
  } else if (status === "skipped") state = "skipped";
  else if (status === "blocked") state = "blocked";
  else if (minutesLeft < 0) state = "overdue";
  else if (minutesLeft <= 15) state = "critical";
  else if (minutesLeft <= 60) state = "due_soon";
  else if (minutesLeft <= 240) state = "approaching";
  else if (occ.due_at.slice(0, 10) === todayOf(ref)) state = "scheduled";
  else state = "upcoming";

  let urgency = STATE_URGENCY[state];
  // Business-critical tasks get one level louder once they are close.
  if ((occ.severity || 2) >= 4 && (state === "due_soon" || state === "approaching")) {
    urgency = Math.min(5, urgency + 1);
  }

  const overdueBy = Math.max(0, -minutesLeft);
  return {
    state,
    light: STATE_LIGHT[state],
    urgency,
    urgency_label: URGENCY_LABEL[urgency],
    minutes_left: Math.round(minutesLeft),
    overdue_minutes: Math.round(overdueBy),
    is_overdue: state === "overdue",
    window: `${(occ.start_at || occ.due_at).slice(11, 16)}-${occ.due_at.slice(11, 16)}`,
    // Lower sorts first: overdue first, then by how little time is left.
    rank: [STATE_RANK[state], state === "overdue" ? -overdueBy : minutesLeft],
  };
}

function todayOf(ref) {
  // The date in the business time zone, using the same formatting as lib/time.js.
  return new Intl.DateTimeFormat("en-CA", { timeZone: config.tz }).format(ref);
}

// Add the live state to every row and sort so overdue work is on top.
export function decorate(rows, ref = new Date()) {
  const out = rows.map((row) => ({ ...row, ...computeState(row, ref) }));
  out.sort((a, b) => a.rank[0] - b.rank[0] || a.rank[1] - b.rank[1] || a.due_at.localeCompare(b.due_at));
  out.forEach((row, i) => {
    row.priority_position = i + 1;
    delete row.rank;
  });
  return out;
}

// -------------------------------------------------------------- alert stage
// Which single alert should fire right now for this task (if any)?
// Only one: a week-old task must not send a flood of old alerts.
export function dueStages(occ, ref = new Date()) {
  if (occ.status === "done" || occ.status === "skipped") return [];

  const minutesLeft = (new Date(occ.due_at) - ref) / 60000;

  if (minutesLeft >= 0) {
    const crossed = config.leadTimes.filter((lead) => minutesLeft <= lead);
    if (crossed.length === 0) return [];
    const lead = Math.min(...crossed);
    const urgency = lead <= 15 ? 5 : lead <= 60 ? 4 : 3;
    return [[`lead_${lead}`, urgency]];
  }

  // Past the deadline: one reminder per repeat window, up to a limit.
  const block = Math.floor(Math.abs(minutesLeft) / Math.max(1, config.overdueRepeatMinutes));
  if (block === 0) return [["due", 5]];
  if (block > config.maxOverdueRepeats) return [];
  return [[`overdue_${block}`, 5]];
}
