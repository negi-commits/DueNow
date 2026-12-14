"""Sign-in: hashed passwords and a signed session cookie.

Deliberately small. No third-party auth library, no JWT, no server-side
session store - a signed cookie carrying the username and an expiry is
enough for a dealership console, and it works unchanged on a serverless
host where there is nowhere to keep session state.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import time

from . import db
from .config import AUTH_PASSWORD, AUTH_USERNAME, SESSION_HOURS, SESSION_SECRET
from .engine import iso, now

COOKIE = "dsuite_session"
_PBKDF2_ROUNDS = 240_000


# ----------------------------------------------------------- passwords
def hash_password(password: str, salt: bytes | None = None) -> str:
    salt = salt or os.urandom(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, _PBKDF2_ROUNDS)
    return f"pbkdf2_sha256${_PBKDF2_ROUNDS}${salt.hex()}${dk.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        algo, rounds, salt_hex, want = stored.split("$")
        if algo != "pbkdf2_sha256":
            return False
        dk = hashlib.pbkdf2_hmac("sha256", password.encode(),
                                 bytes.fromhex(salt_hex), int(rounds))
        return hmac.compare_digest(dk.hex(), want)
    except (ValueError, AttributeError):
        return False


# ------------------------------------------------------------- secret
def _secret() -> str:
    """Signing key. From the environment, else generated once and stored.

    On a multi-instance host set SESSION_SECRET explicitly, otherwise each
    instance would generate its own and sessions would break as requests
    land on different ones.
    """
    if SESSION_SECRET:
        return SESSION_SECRET
    existing = db.get_setting("session_secret", "")
    if existing:
        return existing
    fresh = secrets.token_urlsafe(32)
    db.set_setting("session_secret", fresh)
    return fresh


# ------------------------------------------------------------ cookies
def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def make_session(username: str, name: str = "", role: str = "admin") -> str:
    payload = {"u": username, "n": name or username, "r": role,
               "exp": int(time.time()) + SESSION_HOURS * 3600}
    body = _b64(json.dumps(payload, separators=(",", ":")).encode())
    sig = _b64(hmac.new(_secret().encode(), body.encode(), hashlib.sha256).digest())
    return f"{body}.{sig}"


def read_session(token: str | None) -> dict | None:
    if not token or "." not in token:
        return None
    body, _, sig = token.partition(".")
    want = _b64(hmac.new(_secret().encode(), body.encode(), hashlib.sha256).digest())
    if not hmac.compare_digest(sig, want):
        return None
    try:
        data = json.loads(_unb64(body))
    except (ValueError, json.JSONDecodeError):
        return None
    if data.get("exp", 0) < time.time():
        return None
    return data


# -------------------------------------------------------------- users
def ensure_default_user() -> None:
    """Create the first account if the table is empty."""
    if db.query_one("SELECT COUNT(*) AS c FROM users")["c"]:
        return
    db.execute(
        "INSERT INTO users (username, name, role, password_hash, active, created_at) "
        "VALUES (?,?,?,?,1,?)",
        (AUTH_USERNAME.lower(), "Administrator", "admin",
         hash_password(AUTH_PASSWORD), iso(now())))


def authenticate(username: str, password: str) -> dict | None:
    row = db.query_one(
        "SELECT * FROM users WHERE username = ? AND active = 1", (username.strip().lower(),))
    if not row or not verify_password(password, row["password_hash"]):
        return None
    db.execute("UPDATE users SET last_login = ? WHERE id = ?", (iso(now()), row["id"]))
    return row
