-- DueNow database tables (Supabase / Postgres).
-- The app creates these automatically on first run, so you normally do not
-- need to run this file. It is here for reference, or if you prefer to create
-- the tables yourself in Supabase -> SQL Editor.

CREATE TABLE IF NOT EXISTS tasks (
    id            BIGSERIAL PRIMARY KEY,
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
    id           BIGSERIAL PRIMARY KEY,
    task_id      BIGINT   NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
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
    id            BIGSERIAL PRIMARY KEY,
    occurrence_id BIGINT   REFERENCES occurrences(id) ON DELETE CASCADE,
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
CREATE UNIQUE INDEX IF NOT EXISTS idx_notif_broadcast
    ON notifications(stage, channel) WHERE occurrence_id IS NULL;

CREATE TABLE IF NOT EXISTS activity (
    id            BIGSERIAL PRIMARY KEY,
    occurrence_id BIGINT REFERENCES occurrences(id) ON DELETE CASCADE,
    task_id       BIGINT,
    action        TEXT NOT NULL,
    detail        TEXT NOT NULL DEFAULT '',
    note          TEXT NOT NULL DEFAULT '',
    actor         TEXT NOT NULL DEFAULT 'system',
    at            TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
    id            BIGSERIAL PRIMARY KEY,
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

-- One row per phone / computer that turned notifications on.
CREATE TABLE IF NOT EXISTS push_subscriptions (
    id         BIGSERIAL PRIMARY KEY,
    endpoint   TEXT NOT NULL UNIQUE,
    p256dh     TEXT NOT NULL,
    auth       TEXT NOT NULL,
    username   TEXT NOT NULL DEFAULT '',
    user_agent TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);
