"""Signed one-tap action links for notification buttons.

A push notification travels through ntfy's servers and sits in a phone's
notification shade, so it must never carry the API key. Instead each button
gets an HMAC token that authorises exactly one action on exactly one
occurrence and nothing else. Leaking it costs you one task being marked done,
not the whole board.
"""
from __future__ import annotations

import hmac
import secrets
from hashlib import sha256

from . import db
from .config import ACTION_SECRET, PORT, PUBLIC_BASE_URL

_SETTING_KEY = "action_secret"
ALLOWED = {"done", "pending", "later", "start", "block", "view"}


def secret() -> str:
    """The signing key: from the environment, else generated once and stored."""
    if ACTION_SECRET:
        return ACTION_SECRET
    existing = db.get_setting(_SETTING_KEY, "")
    if existing:
        return existing
    fresh = secrets.token_urlsafe(32)
    db.set_setting(_SETTING_KEY, fresh)
    return fresh


def make_token(occurrence_id: int, action: str) -> str:
    msg = f"{action}:{occurrence_id}".encode()
    return hmac.new(secret().encode(), msg, sha256).hexdigest()[:24]


def verify(occurrence_id: int, action: str, token: str) -> bool:
    if action not in ALLOWED:
        return False
    # compare_digest keeps the check constant-time against guessing attempts.
    return hmac.compare_digest(make_token(occurrence_id, action), token or "")


def action_url(base: str, occurrence_id: int, action: str) -> str:
    return (f"{base.rstrip('/')}/a/{action}/{occurrence_id}"
            f"?t={make_token(occurrence_id, action)}")


# ------------------------------------------------------- base address
# A notification button is useless unless the phone can open the URL in it.
# "localhost" is the classic trap: to a phone it means the phone itself.
LOCAL_HOSTS = ("localhost", "127.0.0.1", "0.0.0.0", "::1", "[::1]")


def is_reachable(base: str) -> bool:
    host = (base or "").split("//")[-1].split("/")[0].split(":")[0].lower()
    return bool(host) and host not in LOCAL_HOSTS


# The port uvicorn is actually serving on, learned from the first request.
# Reading it from config would be wrong the moment someone starts the app
# with --port 8080, and the notification buttons would point nowhere.
_observed_port: int | None = None


def note_port(port: int | None) -> None:
    global _observed_port
    if port and 0 < port < 65536:
        _observed_port = port


def lan_base_url() -> str:
    """Best guess at an address a phone on the same Wi-Fi could reach.

    Opening a UDP socket to a public address makes the OS pick the outbound
    interface and tells us its address; nothing is actually sent.
    """
    import socket
    try:
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        sock.settimeout(0.2)
        sock.connect(("8.8.8.8", 80))
        ip = sock.getsockname()[0]
        sock.close()
        port = _observed_port or PORT
        return f"http://{ip}:{port}" if is_reachable(ip) else ""
    except Exception:                                      # noqa: BLE001
        return ""


def effective_base() -> tuple[str, str]:
    """The address the buttons will point at, and where it came from.

    Falls back to the detected LAN address so the buttons work out of the
    box on a dealership PC. Nobody should have to configure anything for a
    notification to be actionable.
    """
    stored = db.get_setting("public_base_url", "").strip().rstrip("/")
    if stored:
        return (stored, "setting") if is_reachable(stored) else ("", "setting_local")
    if PUBLIC_BASE_URL:
        return ((PUBLIC_BASE_URL, "env") if is_reachable(PUBLIC_BASE_URL)
                else ("", "env_local"))
    detected = lan_base_url()
    return (detected, "detected") if detected else ("", "none")
