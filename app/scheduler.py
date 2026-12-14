"""Background heartbeat: materialise occurrences and fire deadline alerts."""
from __future__ import annotations

import logging
from datetime import timedelta

from apscheduler.schedulers.background import BackgroundScheduler

from . import actions as act
from . import db, notifier
from .config import (MAX_ALERTS_PER_TICK, PUBLIC_BASE_URL,
                     SCHEDULER_INTERVAL_SECONDS, TZ)
from .engine import URGENCY_LABEL, compute_state, due_stages, materialise, now

log = logging.getLogger("opstrack.scheduler")
scheduler: BackgroundScheduler | None = None

STAGE_HEADLINE = {
    "due": "DEADLINE REACHED",
    "lead_240": "Due in 4 hours",
    "lead_60": "Due in 1 hour",
    "lead_15": "Due in 15 minutes",
}


def _headline(stage: str) -> str:
    if stage in STAGE_HEADLINE:
        return STAGE_HEADLINE[stage]
    if stage.startswith("lead_"):
        return f"Due in {stage.split('_')[1]} minutes"
    if stage.startswith("overdue_"):
        return "STILL OVERDUE"
    return stage


def _fmt_delta(minutes: int) -> str:
    minutes = abs(int(minutes))
    if minutes < 60:
        return f"{minutes}m"
    h, m = divmod(minutes, 60)
    if h < 24:
        return f"{h}h {m}m" if m else f"{h}h"
    d, h = divmod(h, 24)
    return f"{d}d {h}h" if h else f"{d}d"


def build_actions(occurrence_id: int) -> list[dict]:
    """The three buttons that ride on the notification itself.

    ntfy renders at most three, and these are the three a person actually
    wants at the moment an alert fires: finish it, acknowledge it is still
    open, or push it out an hour. Each is an 'http' action, so it fires
    straight from the notification without opening anything.
    """
    base, _ = act.effective_base()
    if not base:
        return []
    return [
        {"action": "http", "label": "\u2713 Done", "method": "POST",
         "url": act.action_url(base, occurrence_id, "done"),
         "body": "", "clear": True},
        {"action": "http", "label": "\u25cb Pending", "method": "POST",
         "url": act.action_url(base, occurrence_id, "pending"),
         "body": "", "clear": True},
        {"action": "http", "label": "\u23f0 Later", "method": "POST",
         "url": act.action_url(base, occurrence_id, "later"),
         "body": "", "clear": True},
    ]


def tick() -> dict:
    """One heartbeat. Safe to run concurrently - every send is deduped."""
    ref = now()
    created = materialise()

    # Only look at a tight window; nothing beyond 4h can have crossed a stage.
    horizon = (ref + timedelta(minutes=max(300, 0))).isoformat(timespec="seconds")
    floor = (ref - timedelta(days=14)).isoformat(timespec="seconds")

    rows = db.query(
        """
        SELECT o.*, t.title, t.owner, t.category, t.severity, t.sno, t.remarks
        FROM occurrences o JOIN tasks t ON t.id = o.task_id
        WHERE o.status NOT IN ('done','skipped')
          AND o.due_at <= ? AND o.due_at >= ? AND t.active = 1
        """,
        (horizon, floor),
    )

    # Most overdue first: if the guard ever trips, the alerts that survive
    # are the ones that matter.
    rows.sort(key=lambda r: r["due_at"])

    sent = 0
    for row in rows:
        if sent >= MAX_ALERTS_PER_TICK:
            log.warning("alert ceiling %d reached; remainder deferred to next tick",
                        MAX_ALERTS_PER_TICK)
            break
        state = compute_state(row, ref)
        for stage, urgency in due_stages(row, ref):
            if notifier.already_sent(row["id"], stage, "ntfy"):
                continue
            head = _headline(stage)
            label = URGENCY_LABEL[urgency]
            title = f"[{label}] {head} - {row['title']}"
            if state["is_overdue"]:
                detail = f"OVERDUE by {_fmt_delta(state['overdue_minutes'])}"
            else:
                detail = f"{_fmt_delta(state['minutes_left'])} left"
            body = (
                f"#{row['sno'] or row['task_id']} {row['title']}\n"
                f"Owner: {row['owner']}  |  Window: {state['window']}\n"
                f"Due: {row['due_at'][:16].replace('T', ' ')}  |  {detail}\n"
                f"Status: {row['status']}  |  Progress: {row['progress']}%"
            )
            base, _ = act.effective_base()
            notifier.dispatch(
                row["id"], stage, urgency, title, body,
                click=(act.action_url(base, int(row["id"]), "view").replace("/a/view/", "/m/")
                       if base else ""),
                actions=build_actions(row["id"]),
                extra={
                    "task_id": row["task_id"],
                    "occurrence_id": row["id"],
                    "state": state["state"],
                    "due_at": row["due_at"],
                    "owner": row["owner"],
                },
            )
            sent += 1

    if created or sent:
        log.info("tick: +%d occurrences, %d alerts", created, sent)
    return {"created": created, "alerts": sent, "checked": len(rows), "at": ref.isoformat()}


def daily_digest() -> dict:
    """One morning summary of the day's load and anything still overdue."""
    ref = now()
    rows = db.query(
        """
        SELECT o.*, t.title, t.owner, t.severity, t.sno
        FROM occurrences o JOIN tasks t ON t.id = o.task_id
        WHERE t.active = 1 AND (o.due_date = ? OR
              (o.status NOT IN ('done','skipped') AND o.due_at < ?))
        """,
        (ref.date().isoformat(), ref.isoformat(timespec="seconds")),
    )
    today = [r for r in rows if r["due_date"] == ref.date().isoformat()]
    overdue = [r for r in rows if compute_state(r, ref)["is_overdue"]]
    urgency = 5 if overdue else 3
    title = f"[{'CRITICAL' if overdue else 'MEDIUM'}] Daily plan - {len(today)} tasks, {len(overdue)} overdue"
    lines = [f"{len(today)} task(s) scheduled today.", ""]
    if overdue:
        lines.append("CARRIED OVER / OVERDUE - clear these first:")
        for r in sorted(overdue, key=lambda x: x["due_at"])[:10]:
            lines.append(f"  - #{r['sno'] or r['task_id']} {r['title']} ({r['owner']})")
        lines.append("")
    for r in sorted(today, key=lambda x: x["due_at"])[:15]:
        lines.append(f"  {r['due_at'][11:16]}  {r['title']} - {r['owner']}")
    stage = f"digest_{ref.date().isoformat()}"
    notifier.dispatch(None, stage, urgency, title, "\n".join(lines))
    return {"today": len(today), "overdue": len(overdue)}


def start() -> BackgroundScheduler:
    global scheduler
    if scheduler and scheduler.running:
        return scheduler
    scheduler = BackgroundScheduler(timezone=TZ, job_defaults={"coalesce": True, "max_instances": 1})
    scheduler.add_job(tick, "interval", seconds=SCHEDULER_INTERVAL_SECONDS,
                      id="deadline_tick", replace_existing=True)
    scheduler.add_job(daily_digest, "cron", hour=9, minute=0,
                      id="daily_digest", replace_existing=True)
    scheduler.start()
    log.info("scheduler started (every %ss)", SCHEDULER_INTERVAL_SECONDS)
    return scheduler


def stop() -> None:
    global scheduler
    if scheduler and scheduler.running:
        scheduler.shutdown(wait=False)
    scheduler = None
