"""Recurrence, deadline and urgency engine.

Two jobs:
  1. materialise(): turn recurring task definitions into dated occurrences.
  2. decorate():    stamp every occurrence with a live deadline state,
                    a traffic-light colour and a priority rank so that
                    anything overdue floats to the very top of the board.
"""
from __future__ import annotations

from datetime import date, datetime, time, timedelta

from . import db
from .config import HORIZON_DAYS, LEAD_TIMES, TZ

# --------------------------------------------------------------- states
# state      light   meaning
# done       green   finished, on or before the deadline
# late_done  teal    finished, but after the deadline
# overdue    red     deadline passed, still not finished  -> top priority
# critical   red     < 15 min left
# due_soon   amber   < 60 min left
# approaching yellow < 4 h left
# scheduled  blue    further out
# upcoming   grey    a future date
STATE_RANK = {
    "overdue": 0,      # always first
    "critical": 1,
    "due_soon": 2,
    "approaching": 3,
    "blocked": 4,
    "scheduled": 5,
    "upcoming": 6,
    "late_done": 7,
    "done": 8,
    "skipped": 9,
}

STATE_LIGHT = {
    "overdue": "red",
    "critical": "red",
    "due_soon": "amber",
    "approaching": "yellow",
    "blocked": "purple",
    "scheduled": "blue",
    "upcoming": "slate",
    "late_done": "teal",
    "done": "green",
    "skipped": "slate",
}

# ntfy uses 1 (min) .. 5 (max). We map our states straight onto it so the
# phone decides how loudly to ring purely from the deadline pressure.
STATE_URGENCY = {
    "overdue": 5,
    "critical": 5,
    "due_soon": 4,
    "approaching": 3,
    "blocked": 4,
    "scheduled": 2,
    "upcoming": 1,
    "late_done": 1,
    "done": 1,
    "skipped": 1,
}

URGENCY_LABEL = {5: "CRITICAL", 4: "HIGH", 3: "MEDIUM", 2: "LOW", 1: "INFO"}


def now() -> datetime:
    return datetime.now(TZ)


def iso(dt: datetime) -> str:
    return dt.isoformat(timespec="seconds")


def parse_hhmm(value: str | None, fallback: time) -> time:
    if not value:
        return fallback
    value = value.strip().replace(".", ":")
    try:
        h, _, m = value.partition(":")
        return time(int(h), int(m or 0))
    except ValueError:
        return fallback


def combine(day: date, hhmm: str | None, fallback: time) -> datetime:
    return datetime.combine(day, parse_hhmm(hhmm, fallback), tzinfo=TZ)


# ------------------------------------------------------------ recurrence
def nth_weekday_of_month(year: int, month: int, weekday: int, nth: int) -> date | None:
    """nth (1-based) <weekday> of the month, e.g. 2nd Monday."""
    first = date(year, month, 1)
    offset = (weekday - first.weekday()) % 7
    day = 1 + offset + (nth - 1) * 7
    try:
        return date(year, month, day)
    except ValueError:
        return None


def occurs_on(task: dict, day: date) -> bool:
    """Does this task definition produce an instance on `day`?"""
    freq = (task["frequency"] or "adhoc").lower()

    if freq == "daily":
        return True

    if freq == "weekdays":                     # Mon-Sat working week
        return day.weekday() != 6

    if freq == "alternate_day":
        anchor = task.get("anchor_date")
        base = date.fromisoformat(anchor) if anchor else date(2026, 1, 1)
        return (day - base).days % 2 == 0 and day.weekday() != 6

    if freq == "weekly":
        return day.weekday() == (task.get("weekday") if task.get("weekday") is not None else 0)

    if freq == "monthly_date":
        target = task.get("month_day") or 1
        # If the month is short, fire on the last day instead of skipping.
        last = (date(day.year, day.month % 12 + 1, 1) - timedelta(days=1)).day
        return day.day == min(target, last)

    if freq == "monthly_week":
        nth = task.get("week_of_month") or 1
        wd = task.get("weekday") if task.get("weekday") is not None else 0
        hit = nth_weekday_of_month(day.year, day.month, wd, nth)
        return hit == day

    if freq == "quarterly":
        # 7th of the month following each quarter end.
        return day.month in (1, 4, 7, 10) and day.day == (task.get("month_day") or 7)

    return False   # adhoc -> occurrences are created by hand


def materialise(days_ahead: int = HORIZON_DAYS, days_back: int = 3) -> int:
    """Create any missing occurrences in the window. Idempotent.

    A task never gets occurrences dated before it existed - otherwise a brand
    new board would open with a fabricated week of 'overdue' work.
    """
    tasks = db.query("SELECT * FROM tasks WHERE active = 1")
    today = now().date()
    created = 0
    stamp = iso(now())

    with db.session() as conn:
        for task in tasks:
            try:
                born = datetime.fromisoformat(task["created_at"]).date()
            except (TypeError, ValueError):
                born = today
            for delta in range(-days_back, days_ahead + 1):
                day = today + timedelta(days=delta)
                if day < born:
                    continue
                if not occurs_on(task, day):
                    continue
                start_at = combine(day, task["start_time"], time(9, 0))
                due_at = combine(day, task["end_time"], time(18, 0))
                if due_at <= start_at:                   # window crosses midnight
                    due_at += timedelta(days=1)
                created += db.execute_many_ignore(
                    conn,
                    f"{db.INSERT_IGNORE} occurrences "
                    f"(task_id, due_date, start_at, due_at, created_at) "
                    f"VALUES (?,?,?,?,?){db.ON_CONFLICT_NOTHING}",
                    (task["id"], day.isoformat(), iso(start_at), iso(due_at), stamp),
                )
    return created


# --------------------------------------------------------------- state
def compute_state(occ: dict, ref: datetime | None = None) -> dict:
    """Derive the live deadline state of one occurrence."""
    ref = ref or now()
    due_at = datetime.fromisoformat(occ["due_at"])
    start_at = datetime.fromisoformat(occ["start_at"]) if occ.get("start_at") else due_at
    minutes_left = (due_at - ref).total_seconds() / 60.0
    status = occ.get("status", "pending")

    if status == "done":
        completed = occ.get("completed_at")
        late = bool(completed and datetime.fromisoformat(completed) > due_at)
        state = "late_done" if late else "done"
    elif status == "skipped":
        state = "skipped"
    elif status == "blocked":
        state = "blocked"
    elif minutes_left < 0:
        state = "overdue"
    elif minutes_left <= 15:
        state = "critical"
    elif minutes_left <= 60:
        state = "due_soon"
    elif minutes_left <= 240:
        state = "approaching"
    elif ref.date() == due_at.date():
        state = "scheduled"
    else:
        state = "upcoming"

    urgency = STATE_URGENCY[state]
    # A task flagged as business-critical gets nudged up once it is live.
    severity = occ.get("severity") or 2
    if severity >= 4 and state in ("due_soon", "approaching"):
        urgency = min(5, urgency + 1)

    overdue_by = max(0.0, -minutes_left)
    return {
        "state": state,
        "light": STATE_LIGHT[state],
        "urgency": urgency,
        "urgency_label": URGENCY_LABEL[urgency],
        "minutes_left": round(minutes_left),
        "overdue_minutes": round(overdue_by),
        "is_overdue": state == "overdue",
        "window": f"{start_at:%H:%M}-{due_at:%H:%M}",
        # Lower sorts first: overdue first, then by how little time is left.
        "rank": (STATE_RANK[state], -overdue_by if state == "overdue" else minutes_left),
    }


def decorate(rows: list[dict], ref: datetime | None = None) -> list[dict]:
    ref = ref or now()
    out = []
    for row in rows:
        row = dict(row)
        row.update(compute_state(row, ref))
        out.append(row)
    out.sort(key=lambda r: (r["rank"], r["due_at"]))
    for i, row in enumerate(out, 1):
        row["priority_position"] = i
        row.pop("rank", None)
    return out


# ------------------------------------------------- notification staging
def due_stages(occ: dict, ref: datetime | None = None) -> list[tuple[str, int]]:
    """The single alert stage this occurrence should fire *right now*.

    Deliberately returns at most one stage. Returning every threshold an old
    task has ever crossed would mean a week-old item detonating a hundred
    alerts the moment the scanner sees it; the user needs one nudge per cycle,
    at the urgency the deadline currently warrants.
    """
    ref = ref or now()
    if occ.get("status") in ("done", "skipped"):
        return []

    from .config import MAX_OVERDUE_REPEATS, OVERDUE_REPEAT_MINUTES

    due_at = datetime.fromisoformat(occ["due_at"])
    minutes_left = (due_at - ref).total_seconds() / 60.0

    if minutes_left >= 0:
        # The tightest lead time already crossed wins; the looser ones either
        # fired earlier or are no longer the right level of alarm.
        crossed = [lead for lead in LEAD_TIMES if minutes_left <= lead]
        if not crossed:
            return []
        lead = min(crossed)
        urgency = 5 if lead <= 15 else 4 if lead <= 60 else 3
        return [(f"lead_{lead}", urgency)]

    # Past the deadline: one reminder per repeat window, up to a cap. After
    # that the daily digest carries it, so the channel never becomes noise.
    block = int(abs(minutes_left) // max(1, OVERDUE_REPEAT_MINUTES))
    if block == 0:
        return [("due", 5)]
    if block > MAX_OVERDUE_REPEATS:
        return []
    return [(f"overdue_{block}", 5)]
