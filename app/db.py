"""Database layer with two interchangeable backends.

  * SQLite   - the default. Zero configuration, one file, perfect for a
               dealership PC or a first deployment.
  * Postgres - used automatically when DATABASE_URL is set. This is the
               Supabase path: free hosted Postgres with backups, a SQL
               editor and a dashboard, reachable from anywhere.

The rest of the application never asks which one is in use. It writes SQLite
flavoured SQL with `?` placeholders and this module translates where the two
dialects genuinely differ: placeholders, auto-increment, upserts and date
formatting.
"""
from __future__ import annotations

import re
import os
import sqlite3
from contextlib import contextmanager
from typing import Any, Iterable

from .config import DATABASE_URL, DB_PATH, ensure_data_dir

IS_PG = bool(DATABASE_URL)
_pool = None   # populated lazily on the Postgres path

if IS_PG:                                               # pragma: no cover
    import psycopg
    from psycopg.rows import dict_row
    from psycopg_pool import ConnectionPool

    def _get_pool() -> "ConnectionPool":
        global _pool
        if _pool is None:
            # Serverless wants a pool that opens nothing until asked and
            # gives up quickly. Eagerly opening (min_size>0, open=True) means
            # a bad password is retried in a loop by the pool's own worker,
            # which is enough to keep Supabase's auth circuit breaker shut.
            serverless = bool(os.getenv("VERCEL")
                              or os.getenv("AWS_LAMBDA_FUNCTION_NAME")
                              or os.getenv("SERVERLESS"))
            _pool = ConnectionPool(
                DATABASE_URL,
                min_size=0 if serverless else 1,
                max_size=2 if serverless else 8,
                # Vercel kills the function at 10s, so fail first and surface
                # a real error instead of being cut off mid-wait.
                timeout=8 if serverless else 30,
                max_idle=30 if serverless else 600,
                reconnect_timeout=5 if serverless else 300,
                kwargs={
                    "row_factory": dict_row,
                    "autocommit": False,
                    # Supabase's transaction pooler (port 6543) runs pgbouncer,
                    # which cannot carry server-side prepared statements across
                    # pooled connections. psycopg prepares automatically after a
                    # few executions, so turn that off and the same URL works on
                    # the direct connection, the session pooler and the
                    # transaction pooler alike.
                    "prepare_threshold": None,
                },
                # Opened either way: with min_size=0 nothing is connected
                # until a query asks for it, which is the behaviour we want.
                open=True,
            )
        return _pool


# --------------------------------------------------------------- dialect
def _sql(q: str) -> str:
    """Translate the SQLite-flavoured SQL the app writes into the target."""
    if not IS_PG:
        return q
    # psycopg uses %s; our placeholders are ? (and never inside a literal).
    q = q.replace("?", "%s")
    # Postgres has no strftime; the app only ever asks for a YYYY-MM bucket.
    q = re.sub(r"strftime\('%%Y-%%m',\s*([\w.]+)\)", r"to_char((\1)::date, 'YYYY-MM')", q)
    q = re.sub(r"strftime\('%Y-%m',\s*([\w.]+)\)",   r"to_char((\1)::date, 'YYYY-MM')", q)
    return q


# "INSERT OR IGNORE" in SQLite == "ON CONFLICT DO NOTHING" in Postgres.
INSERT_IGNORE = "INSERT INTO" if IS_PG else "INSERT OR IGNORE INTO"
ON_CONFLICT_NOTHING = " ON CONFLICT DO NOTHING" if IS_PG else ""

_PK = "BIGSERIAL PRIMARY KEY" if IS_PG else "INTEGER PRIMARY KEY AUTOINCREMENT"
_FK = "BIGINT" if IS_PG else "INTEGER"

SCHEMA = f"""
CREATE TABLE IF NOT EXISTS tasks (
    id            {_PK},
    sno           TEXT    NOT NULL DEFAULT '',
    title         TEXT    NOT NULL,
    category      TEXT    NOT NULL DEFAULT 'General',
    owner         TEXT    NOT NULL DEFAULT 'Unassigned',
    outlet        TEXT    NOT NULL DEFAULT '',
    date_label    TEXT    NOT NULL DEFAULT '',
    start_time    TEXT,
    end_time      TEXT    NOT NULL,
    frequency     TEXT    NOT NULL,
    weekday       INTEGER,
    month_day     INTEGER,
    week_of_month INTEGER,
    anchor_date   TEXT,
    severity      INTEGER NOT NULL DEFAULT 2,
    remarks       TEXT    NOT NULL DEFAULT '',
    active        INTEGER NOT NULL DEFAULT 1,
    created_at    TEXT    NOT NULL,
    updated_at    TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS occurrences (
    id           {_PK},
    task_id      {_FK}   NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    due_date     TEXT    NOT NULL,
    start_at     TEXT,
    due_at       TEXT    NOT NULL,
    status       TEXT    NOT NULL DEFAULT 'pending',
    progress     INTEGER NOT NULL DEFAULT 0,
    note         TEXT    NOT NULL DEFAULT '',
    completed_at TEXT,
    completed_by TEXT,
    created_at   TEXT    NOT NULL,
    UNIQUE(task_id, due_date)
);
CREATE INDEX IF NOT EXISTS idx_occ_due  ON occurrences(due_date);
CREATE INDEX IF NOT EXISTS idx_occ_stat ON occurrences(status);

CREATE TABLE IF NOT EXISTS notifications (
    id            {_PK},
    occurrence_id {_FK}   REFERENCES occurrences(id) ON DELETE CASCADE,
    stage         TEXT    NOT NULL,
    urgency       INTEGER NOT NULL,
    channel       TEXT    NOT NULL,
    title         TEXT    NOT NULL DEFAULT '',
    body          TEXT    NOT NULL DEFAULT '',
    ok            INTEGER NOT NULL DEFAULT 1,
    detail        TEXT    NOT NULL DEFAULT '',
    read_at       TEXT,
    sent_at       TEXT    NOT NULL,
    UNIQUE(occurrence_id, stage, channel)
);
CREATE INDEX IF NOT EXISTS idx_notif_sent ON notifications(sent_at DESC);

CREATE TABLE IF NOT EXISTS activity (
    id            {_PK},
    occurrence_id {_FK} REFERENCES occurrences(id) ON DELETE CASCADE,
    task_id       {_FK},
    action        TEXT NOT NULL,
    detail        TEXT NOT NULL DEFAULT '',
    note          TEXT NOT NULL DEFAULT '',
    actor         TEXT NOT NULL DEFAULT 'system',
    at            TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
    id            {_PK},
    username      TEXT    NOT NULL UNIQUE,
    name          TEXT    NOT NULL DEFAULT '',
    role          TEXT    NOT NULL DEFAULT 'admin',
    password_hash TEXT    NOT NULL,
    active        INTEGER NOT NULL DEFAULT 1,
    last_login    TEXT,
    created_at    TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
"""

# A UNIQUE constraint containing a NULL column never conflicts in either
# engine, so broadcast alerts (occurrence_id IS NULL) need their own guard.
PARTIAL_UNIQUE = (
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_notif_broadcast "
    "ON notifications(stage, channel) WHERE occurrence_id IS NULL"
)


# ------------------------------------------------------------ connection
@contextmanager
def session():
    if IS_PG:                                           # pragma: no cover
        with _get_pool().connection() as conn:
            yield conn                                  # pool commits on exit
        return
    ensure_data_dir()           # only now, and only for the SQLite path
    conn = sqlite3.connect(DB_PATH, timeout=30, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    try:
        conn.execute("PRAGMA foreign_keys=ON")
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    with session() as conn:
        if IS_PG:                                       # pragma: no cover
            with conn.cursor() as cur:
                cur.execute(SCHEMA)
                cur.execute(PARTIAL_UNIQUE)
        else:
            conn.executescript("PRAGMA journal_mode=WAL;\n" + SCHEMA)
            conn.execute(PARTIAL_UNIQUE)
    _add_missing_columns()


# Databases created before notes existed need the column adding; a fresh
# one already has it from SCHEMA. Both paths end in the same shape.
MIGRATIONS = [("activity", "note", "TEXT NOT NULL DEFAULT ''")]


def _add_missing_columns() -> None:
    for table, column, decl in MIGRATIONS:
        try:
            execute(f"ALTER TABLE {table} ADD COLUMN {column} {decl}")
        except Exception:                               # noqa: BLE001
            pass                                        # already there


# ----------------------------------------------------------------- query
def query(sql: str, params: Iterable[Any] = ()) -> list[dict]:
    with session() as conn:
        if IS_PG:                                       # pragma: no cover
            with conn.cursor() as cur:
                cur.execute(_sql(sql), tuple(params))
                return [dict(r) for r in cur.fetchall()]
        return [dict(r) for r in conn.execute(sql, tuple(params)).fetchall()]


def query_one(sql: str, params: Iterable[Any] = ()) -> dict | None:
    rows = query(sql, params)
    return rows[0] if rows else None


def execute(sql: str, params: Iterable[Any] = ()) -> int | None:
    """Run a statement. Returns the new row id for a plain INSERT."""
    with session() as conn:
        if IS_PG:                                       # pragma: no cover
            wants_id = (sql.lstrip().upper().startswith("INSERT")
                        and "RETURNING" not in sql.upper()
                        and "ON CONFLICT" not in sql.upper())
            stmt = _sql(sql) + (" RETURNING id" if wants_id else "")
            with conn.cursor() as cur:
                cur.execute(stmt, tuple(params))
                if wants_id:
                    row = cur.fetchone()
                    return row["id"] if row else None
                return None
        cur = conn.execute(sql, tuple(params))
        return cur.lastrowid


def execute_many_ignore(conn, sql: str, params: Iterable[Any]) -> int:
    """Insert-if-absent inside an open session. Returns rows actually added."""
    if IS_PG:                                           # pragma: no cover
        with conn.cursor() as cur:
            cur.execute(_sql(sql), tuple(params))
            return cur.rowcount or 0
    return conn.execute(sql, tuple(params)).rowcount or 0


# -------------------------------------------------------------- settings
def get_setting(key: str, default: str = "") -> str:
    row = query_one("SELECT value FROM settings WHERE key = ?", (key,))
    return row["value"] if row else default


def set_setting(key: str, value: str) -> None:
    # Upsert syntax is identical in SQLite >= 3.24 and Postgres.
    execute(
        "INSERT INTO settings(key, value) VALUES(?, ?) "
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        (key, str(value)),
    )


def all_settings() -> dict:
    return {r["key"]: r["value"] for r in query("SELECT key, value FROM settings")}


def close() -> None:
    """Release the Postgres pool on shutdown so the process exits cleanly."""
    global _pool
    if IS_PG and _pool is not None:                     # pragma: no cover
        _pool.close(timeout=10)
        _pool = None


def backend_name() -> str:
    return "postgres" if IS_PG else "sqlite"
