"""Outbound notifications.

Channels
--------
ntfy     : https://ntfy.sh  - free, no signup, no API key. Subscribe to a topic
           from the Android/iOS app, the desktop app or the web page and the
           same push lands on every OS. Priority 1..5 maps to our urgency.
inapp    : stored in the DB; the browser polls and raises a Web Notification.
webhook  : optional JSON POST - Slack / Teams / Discord / Zapier / n8n.

Everything is deduped through the UNIQUE(occurrence_id, stage, channel) index,
so a restart or an overlapping scheduler tick can never double-send.
"""
from __future__ import annotations

import json
import logging

import httpx

from . import db
from .config import NTFY_SERVER, NTFY_TOKEN, NTFY_TOPIC, WEBHOOK_URL
from .engine import URGENCY_LABEL, iso, now

log = logging.getLogger("opstrack.notify")

# Emoji tags ntfy renders next to the title -> instant visual triage.
URGENCY_TAGS = {
    5: ["rotating_light"],
    4: ["warning"],
    3: ["hourglass_flowing_sand"],
    2: ["calendar"],
    1: ["information_source"],
}


def _cfg(key: str, fallback: str) -> str:
    """DB setting wins over the env var, so config is editable at runtime."""
    return db.get_setting(key, "") or fallback


def ntfy_config() -> dict:
    return {
        "server": _cfg("ntfy_server", NTFY_SERVER).rstrip("/"),
        "topic": _cfg("ntfy_topic", NTFY_TOPIC).strip(),
        "token": _cfg("ntfy_token", NTFY_TOKEN).strip(),
        "enabled": _cfg("ntfy_enabled", "1") == "1",
    }


def webhook_config() -> dict:
    return {
        "url": _cfg("webhook_url", WEBHOOK_URL).strip(),
        "enabled": _cfg("webhook_enabled", "1") == "1",
    }


# ------------------------------------------------------------- channels
def send_ntfy(title: str, body: str, urgency: int, click: str = "",
              actions: list[dict] | None = None) -> tuple[bool, str]:
    cfg = ntfy_config()
    if not cfg["enabled"]:
        return False, "ntfy disabled"
    if not cfg["topic"]:
        return False, "no ntfy topic configured"

    payload = {
        "topic": cfg["topic"],
        "title": title[:200],
        "message": body[:3000],
        "priority": max(1, min(5, int(urgency))),
        "tags": URGENCY_TAGS.get(urgency, []),
    }
    if click:
        payload["click"] = click
    if actions:
        payload["actions"] = actions[:3]      # ntfy renders at most three

    headers = {"Content-Type": "application/json"}
    if cfg["token"]:
        headers["Authorization"] = f"Bearer {cfg['token']}"

    try:
        r = httpx.post(cfg["server"], json=payload, headers=headers, timeout=10)
        ok = r.status_code < 300
        return ok, f"HTTP {r.status_code}" + ("" if ok else f" {r.text[:200]}")
    except Exception as exc:                                   # noqa: BLE001
        return False, f"{type(exc).__name__}: {exc}"[:200]


def send_webhook(title: str, body: str, urgency: int, extra: dict | None = None) -> tuple[bool, str]:
    cfg = webhook_config()
    if not cfg["enabled"] or not cfg["url"]:
        return False, "webhook not configured"
    payload = {
        # 'text' keeps Slack / Teams / Discord happy out of the box.
        "text": f"*{title}*\n{body}",
        "title": title,
        "message": body,
        "urgency": urgency,
        "urgency_label": URGENCY_LABEL.get(urgency, "INFO"),
        **(extra or {}),
    }
    try:
        r = httpx.post(cfg["url"], json=payload, timeout=10)
        ok = r.status_code < 300
        return ok, f"HTTP {r.status_code}" + ("" if ok else f" {r.text[:200]}")
    except Exception as exc:                                   # noqa: BLE001
        return False, f"{type(exc).__name__}: {exc}"[:200]


# ---------------------------------------------------------------- core
def record(occurrence_id: int | None, stage: str, urgency: int, channel: str,
           title: str, body: str, ok: bool, detail: str) -> bool:
    """Insert the ledger row. Returns False when it was already sent."""
    with db.session() as conn:
        return db.execute_many_ignore(
            conn,
            f"{db.INSERT_IGNORE} notifications "
            f"(occurrence_id, stage, urgency, channel, title, body, ok, detail, sent_at) "
            f"VALUES (?,?,?,?,?,?,?,?,?){db.ON_CONFLICT_NOTHING}",
            (occurrence_id, stage, urgency, channel, title, body,
             1 if ok else 0, detail, iso(now())),
        ) > 0


def already_sent(occurrence_id: int, stage: str, channel: str) -> bool:
    return db.query_one(
        "SELECT 1 FROM notifications WHERE occurrence_id=? AND stage=? AND channel=?",
        (occurrence_id, stage, channel),
    ) is not None


def dispatch(occurrence_id: int | None, stage: str, urgency: int,
             title: str, body: str, click: str = "", extra: dict | None = None,
             actions: list[dict] | None = None) -> dict:
    """Fan the alert out to every enabled channel, once per stage."""
    results = {}

    # in-app always, it is what the dashboard bell reads.
    if occurrence_id is None or not already_sent(occurrence_id, stage, "inapp"):
        record(occurrence_id, stage, urgency, "inapp", title, body, True, "queued")
        results["inapp"] = True

    if occurrence_id is None or not already_sent(occurrence_id, stage, "ntfy"):
        ok, detail = send_ntfy(title, body, urgency, click, actions)
        record(occurrence_id, stage, urgency, "ntfy", title, body, ok, detail)
        results["ntfy"] = {"ok": ok, "detail": detail}

    if occurrence_id is None or not already_sent(occurrence_id, stage, "webhook"):
        cfg = webhook_config()
        if cfg["enabled"] and cfg["url"]:
            ok, detail = send_webhook(title, body, urgency, extra)
            record(occurrence_id, stage, urgency, "webhook", title, body, ok, detail)
            results["webhook"] = {"ok": ok, "detail": detail}

    return results


def announce(title: str, body: str, click: str = "") -> tuple[bool, str]:
    """Tell the whole channel what somebody just did.

    Separate from dispatch(): this is an echo, not a staged alert, so it
    skips the once-per-stage ledger. Everyone subscribed to the topic sees
    that the job is closed, so two people do not chase the same task.
    """
    return send_ntfy(title, body, urgency=2, click=click)
