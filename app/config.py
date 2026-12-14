"""Central configuration. Every value can be overridden by an env var,
which is what makes the same build run on a laptop, a VM or a PaaS."""
import os
from pathlib import Path
from zoneinfo import ZoneInfo

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")


def _int(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, default))
    except (TypeError, ValueError):
        return default


# ---------------------------------------------------------------- core
APP_NAME = os.getenv("APP_NAME", "OpsTrack")
BRAND_LINE = os.getenv("BRAND_LINE", "Thirty Six Toyota · Dealer GR110")
ORG_NAME = os.getenv("ORG_NAME", "Thirty Six Toyota · Dealer GR110")
# Dealer outlets / location codes used across the ops sheet.
OUTLETS = [x.strip() for x in os.getenv("OUTLETS", "FA01A,PW01A,DL09A,LX01A,HX01A").split(",") if x.strip()]
HOST = os.getenv("HOST", "0.0.0.0")
PORT = _int("PORT", 8000)

# A writable data dir; on most PaaS you mount a volume here.
DATA_DIR = Path(os.getenv("DATA_DIR", BASE_DIR / "data"))
DB_PATH = Path(os.getenv("DB_PATH", DATA_DIR / "opstrack.db"))


def ensure_data_dir() -> None:
    """Create the SQLite folder, and only when SQLite is actually in use.

    Doing this at import time takes the whole app down on a serverless host,
    where the filesystem is read-only and no SQLite file is wanted anyway --
    the database is Postgres there. Called from db.py on the SQLite path.
    """
    DATA_DIR.mkdir(parents=True, exist_ok=True)

# Set DATABASE_URL to run on Postgres instead of SQLite. This is the Supabase
# path - copy the connection string from the project dashboard. Supabase hands
# out a URL beginning postgresql://; psycopg wants sslmode=require, which the
# dashboard URL already carries, and we add it if it is missing.
DATABASE_URL = os.getenv("DATABASE_URL", "").strip()
if DATABASE_URL:
    # Tolerate a pasted "psql ..." prefix and surrounding quotes, which are
    # easy to copy from the dashboard by accident.
    if DATABASE_URL.lower().startswith("psql "):
        DATABASE_URL = DATABASE_URL[5:].strip()
    DATABASE_URL = DATABASE_URL.strip('"').strip("'").strip()
    if DATABASE_URL.startswith("postgres://"):      # normalise the old scheme
        DATABASE_URL = "postgresql://" + DATABASE_URL[len("postgres://"):]
    if not DATABASE_URL.startswith("postgresql://"):
        raise RuntimeError(
            "DATABASE_URL must start with postgresql:// - got something else. "
            "Copy the Transaction pooler string from Supabase "
            "(Project Settings > Database > Connection string) and make sure "
            "the whole value is on one line with no spaces in it.")
    if " " in DATABASE_URL:
        raise RuntimeError(
            "DATABASE_URL contains a space, so it cannot be parsed as a URL. "
            "This usually means the [YOUR-PASSWORD] placeholder was replaced "
            "but a space was left behind, or the password itself has a space.")
    if "sslmode=" not in DATABASE_URL:
        DATABASE_URL += ("&" if "?" in DATABASE_URL else "?") + "sslmode=require"

WEB_DIR = BASE_DIR / "web"

# Timezone drives every deadline calculation. Keep it on the business TZ.
TZ_NAME = os.getenv("TZ_NAME", "Asia/Kolkata")
TZ = ZoneInfo(TZ_NAME)

# Simple shared-secret auth for write operations. Empty = open (demo mode).
API_KEY = os.getenv("API_KEY", "")

# ------------------------------------------------------- notifications
# ntfy.sh is free, needs no signup and has native apps for Android, iOS,
# Windows, macOS, Linux and the browser -> one channel covers every OS.
NTFY_SERVER = os.getenv("NTFY_SERVER", "https://ntfy.sh").rstrip("/")
NTFY_TOPIC = os.getenv("NTFY_TOPIC", "")          # blank until the user sets one
NTFY_TOKEN = os.getenv("NTFY_TOKEN", "")          # only for private servers
# ---------------------------------------------------------------- Brevo
# Transactional email and SMS for revival outreach and ops alerts.
# Free tier: 300 emails a day, no card. SMS is paid and off by default.
BREVO_API_KEY = os.getenv("BREVO_API_KEY", "").strip()
BREVO_SENDER_EMAIL = os.getenv("BREVO_SENDER_EMAIL", "").strip()
BREVO_SENDER_NAME = os.getenv("BREVO_SENDER_NAME", "Thirty Six Toyota").strip()
BREVO_SMS_SENDER = os.getenv("BREVO_SMS_SENDER", "36TOYOTA").strip()

WEBHOOK_URL = os.getenv("WEBHOOK_URL", "")        # Slack / Teams / Discord / Zapier

# The address a PHONE can reach this server on. Notification action buttons
# call back to it, so "localhost" is useless here - it has to be the LAN IP
# (http://192.168.1.50:8000) or a public URL. Blank = buttons are omitted.
PUBLIC_BASE_URL = os.getenv("PUBLIC_BASE_URL", "").strip().rstrip("/")

# Signing key for one-tap action links. Generated and stored on first use if
# left blank, so action links survive a restart.
ACTION_SECRET = os.getenv("ACTION_SECRET", "").strip()

# Lead times (minutes before the deadline) at which an alert fires.
# Each one maps to an escalating urgency level.
LEAD_TIMES = [int(x) for x in os.getenv("LEAD_TIMES", "240,60,15").split(",") if x.strip()]
OVERDUE_REPEAT_MINUTES = _int("OVERDUE_REPEAT_MINUTES", 120)
# Stop re-nagging after this many repeats; the daily digest takes over.
MAX_OVERDUE_REPEATS = _int("MAX_OVERDUE_REPEATS", 8)
# Hard ceiling on alerts emitted by a single scan - a storm guard.
MAX_ALERTS_PER_TICK = _int("MAX_ALERTS_PER_TICK", 40)
SCHEDULER_INTERVAL_SECONDS = _int("SCHEDULER_INTERVAL_SECONDS", 60)

# Vercel (and most serverless hosts) freeze the process between requests, so a
# background scheduler cannot tick there. We detect it and switch to a pull
# model instead: an external pinger calls /api/cron/scan every minute.
SERVERLESS = bool(os.getenv("VERCEL") or os.getenv("AWS_LAMBDA_FUNCTION_NAME")
                  or os.getenv("SERVERLESS") == "1")
# Optional shared secret for that endpoint.
CRON_SECRET = os.getenv("CRON_SECRET", "").strip()

# ---------------------------------------------------------------- auth
# The first account, created on first boot if no users exist. Change the
# password from the environment before any real deployment.
AUTH_USERNAME = os.getenv("AUTH_USERNAME", "admin")
AUTH_PASSWORD = os.getenv("AUTH_PASSWORD", "toyota2026")
# Signing key for the session cookie. Generated and stored on first use when
# blank; set it explicitly when running more than one instance.
SESSION_SECRET = os.getenv("SESSION_SECRET", "").strip()
SESSION_HOURS = _int("SESSION_HOURS", 12)
# Set to 0 only for a demo you deliberately want open to anyone with the link.
REQUIRE_LOGIN = os.getenv("REQUIRE_LOGIN", "1") != "0"

# How many days of occurrences to materialise ahead of today.
HORIZON_DAYS = _int("HORIZON_DAYS", 21)
