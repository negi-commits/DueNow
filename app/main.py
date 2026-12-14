"""OpsTrack - FastAPI application: REST API + static web client."""
from __future__ import annotations

import logging
from contextlib import asynccontextmanager
import json
from datetime import date, datetime, timedelta

from fastapi import Depends, FastAPI, Header, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi import Request, Response
from fastapi.responses import (FileResponse, HTMLResponse, JSONResponse,
                               RedirectResponse)
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import actions as act
from . import auth
from . import db, engine, notifier, scheduler, seed
from .config import (API_KEY, APP_NAME, AUTH_PASSWORD, AUTH_USERNAME, BRAND_LINE,
                     CRON_SECRET, HORIZON_DAYS, REQUIRE_LOGIN, SESSION_HOURS,
                     LEAD_TIMES, ORG_NAME, OUTLETS, PUBLIC_BASE_URL, SERVERLESS,
                     TZ_NAME, WEB_DIR)
from .engine import decorate, iso, materialise, now

logging.basicConfig(level=logging.INFO,
                    format="%(asctime)s %(levelname)s %(name)s | %(message)s")
log = logging.getLogger("opstrack")


@asynccontextmanager
async def lifespan(app: FastAPI):
    db.init_db()
    created = seed.seed()
    if created:
        log.info("seeded %d tasks from the operations sheet", created)
    auth.ensure_default_user()
    materialise()
    if SERVERLESS:
        # Nothing to run in the background here; /api/cron/scan drives it.
        log.info("serverless mode - deadline scanning is driven by /api/cron/scan")
    else:
        scheduler.start()
    log.info("%s ready - timezone %s", APP_NAME, TZ_NAME)
    yield
    if not SERVERLESS:
        scheduler.stop()
    db.close()


app = FastAPI(title=APP_NAME, version="1.0.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["*"],
                   allow_methods=["*"], allow_headers=["*"])


# ------------------------------------------------------------------ auth
# Paths that must stay reachable without a session:
#   /a/...            tapped from a phone notification - no browser session there
#   /api/cron/scan    called by an external scheduler, guarded by CRON_SECRET
#   /login, /api/auth, /static, /api/health
OPEN_PREFIXES = ("/a/", "/m/", "/api/cron/", "/api/auth/", "/static/",
                 "/login", "/api/health", "/manifest", "/favicon", "/docs",
                 "/openapi.json", "/redoc")


def current_user(request: Request) -> dict | None:
    return auth.read_session(request.cookies.get(auth.COOKIE))


@app.middleware("http")
async def gate(request: Request, call_next):
    """Require a session for pages and data, but never for the phone links."""
    path = request.url.path
    act.note_port(request.url.port)
    if not REQUIRE_LOGIN or path.startswith(OPEN_PREFIXES):
        return await call_next(request)

    if current_user(request) is None:
        # A browser asking for a page gets sent to the sign-in screen; an
        # API caller gets a 401 it can actually handle.
        if path.startswith("/api/"):
            return JSONResponse({"detail": "Sign in required"}, status_code=401)
        return RedirectResponse("/login", status_code=303)
    return await call_next(request)


def require_key(x_api_key: str | None = Header(default=None)):
    """No key configured -> open demo mode. Key configured -> enforced."""
    if API_KEY and x_api_key != API_KEY:
        raise HTTPException(401, "Invalid or missing X-API-Key")
    return True


# --------------------------------------------------------------- schemas
class TaskIn(BaseModel):
    sno: str = ""
    title: str
    category: str = "General"
    owner: str = "Unassigned"
    outlet: str = ""
    date_label: str = ""
    start_time: str | None = None
    end_time: str = "18:00"
    frequency: str = "daily"
    weekday: int | None = None
    month_day: int | None = None
    week_of_month: int | None = None
    anchor_date: str | None = None
    severity: int = Field(2, ge=1, le=4)
    remarks: str = ""
    active: bool = True


class StatusIn(BaseModel):
    status: str | None = None          # pending|in_progress|done|blocked|skipped
    progress: int | None = Field(None, ge=0, le=100)
    note: str | None = None
    actor: str = "user"


class SettingsIn(BaseModel):
    ntfy_server: str | None = None
    ntfy_topic: str | None = None
    ntfy_token: str | None = None
    ntfy_enabled: bool | None = None
    webhook_url: str | None = None
    webhook_enabled: bool | None = None
    public_base_url: str | None = None


def log_activity(occ_id: int | None, task_id: int | None, action: str,
                 detail: str = "", actor: str = "system", note: str = "") -> None:
    db.execute(
        "INSERT INTO activity (occurrence_id, task_id, action, detail, note, "
        "actor, at) VALUES (?,?,?,?,?,?,?)",
        (occ_id, task_id, action, detail, note[:400], actor, iso(now())),
    )


OCC_SELECT = """
SELECT o.id, o.task_id, o.due_date, o.start_at, o.due_at, o.status, o.progress,
       o.note, o.completed_at, o.completed_by,
       t.sno, t.title, t.category, t.owner, t.outlet, t.date_label, t.frequency,
       t.remarks, t.severity, t.start_time, t.end_time
FROM occurrences o JOIN tasks t ON t.id = o.task_id
WHERE t.active = 1
"""


# ------------------------------------------------------------------ meta
class LoginIn(BaseModel):
    username: str
    password: str


@app.post("/api/auth/login")
def login(payload: LoginIn, response: Response):
    user = auth.authenticate(payload.username, payload.password)
    if not user:
        # One message for both cases, so the form cannot be used to discover
        # which usernames exist.
        raise HTTPException(401, "Incorrect username or password")
    token = auth.make_session(user["username"], user["name"], user["role"])
    # secure=True only when the deployment is actually on HTTPS, otherwise the
    # cookie would be dropped during local development over plain HTTP.
    response.set_cookie(
        auth.COOKIE, token, max_age=SESSION_HOURS * 3600, httponly=True,
        samesite="lax", secure=SERVERLESS, path="/")
    return {"ok": True, "user": {"username": user["username"], "name": user["name"],
                                 "role": user["role"]}}


@app.post("/api/auth/logout")
def logout(response: Response):
    response.delete_cookie(auth.COOKIE, path="/")
    return {"ok": True}


@app.get("/api/auth/me")
def whoami(request: Request):
    u = current_user(request)
    if not u:
        raise HTTPException(401, "Not signed in")
    return {"username": u["u"], "name": u["n"], "role": u["r"]}


def logo_image() -> str:
    """Dealer logo, if the dealership has dropped one in.

    Deliberately a slot rather than a bundled asset: the Toyota emblem is
    their trademark, and the files a dealer may use come from the dealer
    kit, not from the web.
    """
    for ext in ("png", "svg", "jpg", "jpeg", "webp"):
        if (WEB_DIR / "static" / "img" / f"logo.{ext}").exists():
            return f"/static/img/logo.{ext}"
    return ""


def showroom_image() -> str:
    """Served path of the dealership photo, if one has been dropped in."""
    for name in ("showroom.jpg", "showroom.jpeg", "showroom.png", "showroom.webp"):
        if (WEB_DIR / "static" / "img" / name).exists():
            return f"/static/img/{name}"
    return ""


@app.get("/api/health")
def health():
    counts = db.query_one(
        "SELECT (SELECT COUNT(*) FROM tasks WHERE active=1) AS tasks, "
        "(SELECT COUNT(*) FROM occurrences) AS occurrences"
    )
    return {"status": "ok", "app": APP_NAME, "org": ORG_NAME, "brand_line": BRAND_LINE,
            "database": db.backend_name(),
            "outlets": OUTLETS, "tz": TZ_NAME, "server_time": iso(now()),
            "lead_times_minutes": LEAD_TIMES,
            # The sign-in screen hides the demo hint once this is changed.
            "default_password_changed": AUTH_PASSWORD != "toyota2026",
            # The sign-in screen uses this instead of probing for the file,
            # which would log a 404 in the console on every visit.
            "showroom_image": showroom_image(), "logo_image": logo_image(),
            **counts}


# ----------------------------------------------------------------- board
@app.get("/api/board")
def board(
    scope: str = Query("today", pattern="^(today|week|month|all|overdue|open)$"),
    owner: str | None = None,
    outlet: str | None = None,
    category: str | None = None,
    status: str | None = None,
    q: str | None = None,
):
    """The live board. Always sorted so overdue work sits at the top."""
    ref = now()
    today = ref.date()
    sql, params = OCC_SELECT, []

    if scope == "today":
        # Today's work *plus* anything still open from the past: an overdue
        # item must never fall off the board just because the date rolled.
        sql += " AND (o.due_date = ? OR (o.due_at < ? AND o.status NOT IN ('done','skipped')))"
        params += [today.isoformat(), iso(ref)]
    elif scope == "week":
        start = today - timedelta(days=today.weekday())
        sql += " AND (o.due_date BETWEEN ? AND ? OR (o.due_at < ? AND o.status NOT IN ('done','skipped')))"
        params += [start.isoformat(), (start + timedelta(days=6)).isoformat(), iso(ref)]
    elif scope == "month":
        sql += " AND (strftime('%Y-%m', o.due_date) = ? OR (o.due_at < ? AND o.status NOT IN ('done','skipped')))"
        params += [today.strftime("%Y-%m"), iso(ref)]
    elif scope == "overdue":
        sql += " AND o.due_at < ? AND o.status NOT IN ('done','skipped')"
        params += [iso(ref)]
    elif scope == "open":
        sql += " AND o.status NOT IN ('done','skipped') AND o.due_date <= ?"
        params += [(today + timedelta(days=HORIZON_DAYS)).isoformat()]

    if owner:
        sql += " AND t.owner = ?"; params.append(owner)
    if outlet:
        sql += " AND t.outlet LIKE ?"; params.append(f"%{outlet}%")
    if category:
        sql += " AND t.category = ?"; params.append(category)
    if status:
        sql += " AND o.status = ?"; params.append(status)
    if q:
        sql += " AND (t.title LIKE ? OR t.remarks LIKE ? OR t.sno LIKE ?)"
        params += [f"%{q}%"] * 3

    rows = decorate(db.query(sql, params), ref)
    return {"scope": scope, "server_time": iso(ref), "count": len(rows), "items": rows}


@app.get("/api/stats")
def stats():
    ref = now()
    today = ref.date().isoformat()
    rows = decorate(db.query(
        OCC_SELECT + " AND (o.due_date = ? OR (o.due_at < ? AND o.status NOT IN ('done','skipped')))",
        (today, iso(ref))), ref)

    buckets: dict[str, int] = {}
    for r in rows:
        buckets[r["state"]] = buckets.get(r["state"], 0) + 1

    done = buckets.get("done", 0) + buckets.get("late_done", 0)
    total = len(rows)
    overdue = buckets.get("overdue", 0)

    # 14-day completion trend, for the chart on the dashboard.
    trend = db.query(
        """
        SELECT o.due_date AS day,
               COUNT(*) AS total,
               SUM(CASE WHEN o.status='done' THEN 1 ELSE 0 END) AS done,
               SUM(CASE WHEN o.status NOT IN ('done','skipped') AND o.due_at < ?
                        THEN 1 ELSE 0 END) AS missed
        FROM occurrences o JOIN tasks t ON t.id=o.task_id
        WHERE t.active=1 AND o.due_date BETWEEN ? AND ?
        GROUP BY o.due_date ORDER BY o.due_date
        """,
        (iso(ref), (ref.date() - timedelta(days=13)).isoformat(), ref.date().isoformat()),
    )

    # Zero-fill: a sparse axis makes two bars float in the middle of an
    # empty panel and reads as a broken chart rather than a quiet week.
    seen = {r["day"]: r for r in trend}
    trend = []
    for i in range(13, -1, -1):
        day = (ref.date() - timedelta(days=i)).isoformat()
        r = seen.get(day) or {"day": day, "total": 0, "done": 0, "missed": 0}
        trend.append({k: (v or 0) if k != "day" else v for k, v in r.items()})

    by_owner = db.query(
        """
        SELECT t.owner,
               COUNT(*) AS total,
               SUM(CASE WHEN o.status='done' THEN 1 ELSE 0 END) AS done,
               SUM(CASE WHEN o.status NOT IN ('done','skipped') AND o.due_at < ?
                        THEN 1 ELSE 0 END) AS overdue
        FROM occurrences o JOIN tasks t ON t.id=o.task_id
        WHERE t.active=1 AND o.due_date <= ? AND o.due_date >= ?
        GROUP BY t.owner ORDER BY overdue DESC, total DESC
        """,
        (iso(ref), ref.date().isoformat(), (ref.date() - timedelta(days=6)).isoformat()),
    )

    by_outlet = db.query(
        """
        SELECT t.outlet, COUNT(*) AS total,
               SUM(CASE WHEN o.status='done' THEN 1 ELSE 0 END) AS done
        FROM occurrences o JOIN tasks t ON t.id=o.task_id
        WHERE t.active=1 AND o.due_date = ?
        GROUP BY t.outlet
        """,
        (today,),
    )

    return {
        "server_time": iso(ref),
        "outlets": OUTLETS,
        "by_outlet": by_outlet,
        "today_total": total,
        "done": done,
        "open": total - done,
        "overdue": overdue,
        "due_soon": buckets.get("due_soon", 0) + buckets.get("critical", 0),
        "approaching": buckets.get("approaching", 0),
        "completion_pct": round(done / total * 100) if total else 0,
        "on_time_pct": round(buckets.get("done", 0) / done * 100) if done else 100,
        "states": buckets,
        "trend": trend,
        "by_owner": by_owner,
    }


# ----------------------------------------------------------- occurrences
@app.post("/api/occurrences/{occ_id}/status")
def set_status(occ_id: int, payload: StatusIn, _=Depends(require_key)):
    occ = db.query_one("SELECT * FROM occurrences WHERE id = ?", (occ_id,))
    if not occ:
        raise HTTPException(404, "Occurrence not found")

    status = payload.status or occ["status"]
    progress = payload.progress if payload.progress is not None else occ["progress"]
    note = payload.note if payload.note is not None else occ["note"]
    completed_at = occ["completed_at"]
    completed_by = occ["completed_by"]

    if status == "done":
        progress = 100
        completed_at = completed_at or iso(now())
        completed_by = payload.actor
    else:
        completed_at, completed_by = None, None
        if status == "pending" and progress == 100:
            progress = 0

    db.execute(
        "UPDATE occurrences SET status=?, progress=?, note=?, completed_at=?, completed_by=? "
        "WHERE id=?",
        (status, progress, note, completed_at, completed_by, occ_id),
    )
    log_activity(occ_id, occ["task_id"], f"status:{status}",
                 f"progress={progress}", payload.actor)

    row = db.query_one(OCC_SELECT + " AND o.id = ?", (occ_id,))
    return decorate([row])[0]


@app.post("/api/occurrences/{occ_id}/complete")
def complete(occ_id: int, actor: str = "user", _=Depends(require_key)):
    return set_status(occ_id, StatusIn(status="done", progress=100, actor=actor))


@app.post("/api/occurrences/{occ_id}/reopen")
def reopen(occ_id: int, actor: str = "user", _=Depends(require_key)):
    return set_status(occ_id, StatusIn(status="pending", progress=0, actor=actor))


@app.get("/api/occurrences/{occ_id}")
def get_occurrence(occ_id: int):
    row = db.query_one(OCC_SELECT + " AND o.id = ?", (occ_id,))
    if not row:
        raise HTTPException(404, "Occurrence not found")
    out = decorate([row])[0]
    out["history"] = db.query(
        "SELECT action, detail, actor, at FROM activity WHERE occurrence_id=? ORDER BY id DESC LIMIT 50",
        (occ_id,))
    out["alerts"] = db.query(
        "SELECT stage, urgency, channel, ok, detail, sent_at FROM notifications "
        "WHERE occurrence_id=? ORDER BY id DESC", (occ_id,))
    return out


# ----------------------------------------------------------------- tasks
@app.get("/api/tasks")
def list_tasks():
    return db.query("SELECT * FROM tasks ORDER BY CAST(sno AS INTEGER), sno")


@app.post("/api/tasks", status_code=201)
def create_task(payload: TaskIn, _=Depends(require_key)):
    stamp = iso(now())
    tid = db.execute(
        """INSERT INTO tasks (sno,title,category,owner,outlet,date_label,start_time,end_time,
             frequency,weekday,month_day,week_of_month,anchor_date,severity,remarks,
             active,created_at,updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
        (payload.sno, payload.title, payload.category, payload.owner, payload.outlet,
         payload.date_label, payload.start_time, payload.end_time, payload.frequency,
         payload.weekday, payload.month_day, payload.week_of_month, payload.anchor_date,
         payload.severity, payload.remarks, int(payload.active), stamp, stamp),
    )
    materialise()
    log_activity(None, tid, "task:create", payload.title, "user")
    return db.query_one("SELECT * FROM tasks WHERE id = ?", (tid,))


@app.put("/api/tasks/{task_id}")
def update_task(task_id: int, payload: TaskIn, _=Depends(require_key)):
    if not db.query_one("SELECT 1 FROM tasks WHERE id=?", (task_id,)):
        raise HTTPException(404, "Task not found")
    db.execute(
        """UPDATE tasks SET sno=?,title=?,category=?,owner=?,outlet=?,date_label=?,start_time=?,
             end_time=?,frequency=?,weekday=?,month_day=?,week_of_month=?,anchor_date=?,
             severity=?,remarks=?,active=?,updated_at=? WHERE id=?""",
        (payload.sno, payload.title, payload.category, payload.owner, payload.outlet,
         payload.date_label, payload.start_time, payload.end_time, payload.frequency,
         payload.weekday, payload.month_day, payload.week_of_month, payload.anchor_date,
         payload.severity, payload.remarks, int(payload.active), iso(now()), task_id),
    )
    # Future pending instances must pick up the new window.
    db.execute(
        "DELETE FROM occurrences WHERE task_id=? AND status='pending' AND due_date > ?",
        (task_id, now().date().isoformat()),
    )
    materialise()
    log_activity(None, task_id, "task:update", payload.title, "user")
    return db.query_one("SELECT * FROM tasks WHERE id = ?", (task_id,))


@app.delete("/api/tasks/{task_id}")
def delete_task(task_id: int, hard: bool = False, _=Depends(require_key)):
    if hard:
        db.execute("DELETE FROM tasks WHERE id=?", (task_id,))
    else:
        db.execute("UPDATE tasks SET active=0, updated_at=? WHERE id=?", (iso(now()), task_id))
    log_activity(None, task_id, "task:delete", f"hard={hard}", "user")
    return {"ok": True, "task_id": task_id, "hard": hard}


# --------------------------------------------------------- notifications
@app.get("/api/notifications")
def list_notifications(limit: int = 50, unread_only: bool = False):
    sql = ("SELECT n.*, t.title AS task_title FROM notifications n "
           "LEFT JOIN occurrences o ON o.id = n.occurrence_id "
           "LEFT JOIN tasks t ON t.id = o.task_id WHERE n.channel='inapp' ")
    if unread_only:
        sql += "AND n.read_at IS NULL "
    sql += "ORDER BY n.id DESC LIMIT ?"
    rows = db.query(sql, (limit,))
    unread = db.query_one(
        "SELECT COUNT(*) AS c FROM notifications WHERE channel='inapp' AND read_at IS NULL")
    return {"unread": unread["c"] if unread else 0, "items": rows}


@app.post("/api/notifications/read")
def mark_read(_=Depends(require_key)):
    db.execute("UPDATE notifications SET read_at=? WHERE channel='inapp' AND read_at IS NULL",
               (iso(now()),))
    return {"ok": True}


@app.post("/api/notifications/test")
def test_notification(urgency: int = 5, _=Depends(require_key)):
    """Send a test push.

    Attached to a real open task where one exists, so the Mark done / Start
    buttons are live and the whole round trip - phone, tap, board turns green -
    can be checked in one go.
    """
    label = engine.URGENCY_LABEL.get(urgency, "INFO")
    ref = now()
    target = db.query_one(
        OCC_SELECT + " AND o.status NOT IN ('done','skipped') "
        "ORDER BY o.due_at LIMIT 1")

    if target:
        state = engine.compute_state(target, ref)
        title = f"[{label}] Test alert - {target['title']}"
        body = (f"This is a test, but the buttons are real.\n\n"
                f"#{target['sno'] or target['task_id']} {target['title']}\n"
                f"Owner: {target['owner']}  |  Window: {state['window']}\n"
                f"Due: {target['due_at'][:16].replace('T', ' ')}\n\n"
                f"Tap 'Mark done' and watch the board turn green.")
        acts = scheduler.build_actions(target["id"])
    else:
        title = f"[{label}] OpsTrack test alert"
        body = ("Notification channel is live. Priority was set to "
                f"{urgency}/5 ({label}).")
        acts = []

    base = db.get_setting("public_base_url", "") or PUBLIC_BASE_URL
    res = notifier.dispatch(None, f"test_{iso(ref)}", urgency, title, body,
                            click=base or "", actions=acts)
    return {"ok": True, "urgency": urgency, "channels": res,
            "buttons": bool(acts),
            "hint": ("" if acts else
                     "No action buttons: set 'Server address your phone can "
                     "reach' in Settings, or there is no open task right now."),
            "task": target["title"] if target else None}


@app.api_route("/api/cron/scan", methods=["GET", "POST"])
def cron_scan(secret: str = ""):
    """Deadline scan, for an external scheduler to call every minute.

    Serverless hosts freeze the process between requests, so there is nothing
    to run a timer. A free pinger (cron-job.org, UptimeRobot, GitHub Actions)
    hitting this URL every minute does the same job as the in-process
    scheduler, and the de-duplication ledger makes extra calls harmless.
    """
    if CRON_SECRET and secret != CRON_SECRET:
        raise HTTPException(401, "Bad cron secret")
    result = scheduler.tick()
    # Run the 09:00 digest once per day, whichever ping first crosses the hour.
    ref = now()
    if ref.hour == 9 and ref.minute < 5:
        try:
            result["digest"] = scheduler.daily_digest()
        except Exception as exc:                                   # noqa: BLE001
            result["digest_error"] = str(exc)[:200]
    return result


@app.post("/api/scheduler/run")
def run_tick(_=Depends(require_key)):
    """Force a heartbeat - useful for demos and for health probes."""
    return scheduler.tick()


@app.post("/api/scheduler/digest")
def run_digest(_=Depends(require_key)):
    return scheduler.daily_digest()


# -------------------------------------------------------------- settings
@app.get("/api/settings")
def get_settings():
    n, w = notifier.ntfy_config(), notifier.webhook_config()
    return {
        "ntfy_server": n["server"],
        "ntfy_topic": n["topic"],
        "ntfy_token_set": bool(n["token"]),
        "ntfy_enabled": n["enabled"],
        "webhook_url": w["url"],
        "webhook_enabled": w["enabled"],
        "lead_times_minutes": LEAD_TIMES,
        "timezone": TZ_NAME,
        "subscribe_url": f"{n['server']}/{n['topic']}" if n["topic"] else "",
        "public_base_url": db.get_setting("public_base_url", "") or PUBLIC_BASE_URL,
        "suggested_base_url": act.lan_base_url(),
        # What the notification buttons will actually point at, and whether
        # a phone could open it. The settings panel shows this plainly.
        "action_base_url": act.effective_base()[0],
        "action_base_source": act.effective_base()[1],
        "actions_will_work": bool(act.effective_base()[0]),
    }


@app.put("/api/settings")
def put_settings(payload: SettingsIn, _=Depends(require_key)):
    for key, value in payload.model_dump(exclude_none=True).items():
        db.set_setting(key, "1" if value is True else "0" if value is False else str(value))
    return get_settings()


# ------------------------------------------------- one-tap phone actions
ACTION_STATUS = {"done": "done", "pending": "pending",
                 "start": "in_progress", "block": "blocked"}
# "Later" pushes the deadline out rather than changing status, so the
# task keeps its place in the queue instead of silently going quiet.
SNOOZE_MINUTES = 60

_RESULT_PAGE = """<!DOCTYPE html><html><head><meta charset=utf-8>
<meta name=viewport content="width=device-width,initial-scale=1">
<title>{heading}</title><style>
body{{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b1020;
color:#eef2f9;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;padding:24px}}
.card{{max-width:420px;text-align:center;background:#111827;border:1px solid #263349;
border-radius:16px;padding:32px 26px}}
.mark{{font-size:46px;line-height:1;margin-bottom:14px;color:{colour}}}
h1{{font-size:19px;margin:0 0 8px}} p{{color:#9fb0ca;margin:0 0 20px;font-size:14px}}
a{{display:inline-block;background:#338ced;color:#fff;text-decoration:none;
padding:11px 20px;border-radius:10px;font-weight:600}}</style></head>
<body><div class=card><div class=mark>{mark}</div><h1>{heading}</h1>
<p>{detail}</p>{link}</div></body></html>"""


def _result(mark: str, colour: str, heading: str, detail: str, status: int = 200,
            as_json: str = ""):
    if as_json:
        return JSONResponse({"mark": mark, "colour": colour, "heading": heading,
                             "detail": detail}, status_code=status)
    base, _ = act.effective_base()
    link = f'<a href="{base}">Open the board</a>' if base else ""
    return HTMLResponse(
        _RESULT_PAGE.format(mark=mark, colour=colour, heading=heading,
                            detail=detail, link=link),
        status_code=status)


def _echo(occ: dict, verb: str, who: str, note: str) -> None:
    """Tell the whole channel what just happened.

    Without this, the nine other people holding the same alert have no idea
    it is handled and go chasing it. The note rides along so the reason
    travels with the status.
    """
    who = (who or "Someone").strip()[:40]
    body = f"{occ['title']}\n\u2014 {who}"
    if note.strip():
        body += f"\n\u201c{note.strip()[:200]}\u201d"
    try:
        notifier.announce(f"{verb} \u00b7 {occ.get('outlet') or ORG_NAME}", body)
    except Exception:                                   # noqa: BLE001
        pass            # an echo must never break the action that caused it


@app.api_route("/a/{action}/{occ_id}", methods=["GET", "POST"])
def tap_action(action: str, occ_id: int, t: str = "", note: str = "",
               by: str = "", j: str = ""):
    """Fired by a notification button on the phone, or by opening the link.

    Authorised by a per-occurrence HMAC token rather than the API key, so the
    push can pass through ntfy's servers safely. Deliberately returns a small
    HTML page: ntfy shows the status, but a person who taps the link in a
    browser should see something human.
    """
    if not act.verify(occ_id, action, t):
        return _result("\u2715", "#dc3c3d", "Link not valid",
                       "This action link is wrong or has expired. "
                       "Open the board and update the task there.", 403, j)

    occ = db.query_one(OCC_SELECT + " AND o.id = ?", (occ_id,))
    if not occ:
        return _result("\u2715", "#dc3c3d", "Task not found",
                       "It may have been removed since the alert was sent.", 404, j)

    # Idempotent: tapping 'Mark done' twice is a success, not an error.
    if action == "done" and occ["status"] == "done":
        return _result("\u2714", "#0aac23", "Already marked done",
                       esc_plain(occ["title"]), 200, j)

    if action == "later":
        new_due = datetime.fromisoformat(occ["due_at"]) + timedelta(minutes=SNOOZE_MINUTES)
        db.execute("UPDATE occurrences SET due_at = ? WHERE id = ?",
                   (new_due.isoformat(timespec="seconds"), occ_id))
        # Clear the alert ledger so the new deadline can escalate from scratch.
        db.execute("DELETE FROM notifications WHERE occurrence_id = ?", (occ_id,))
        log_activity(occ_id, occ["task_id"], "snoozed",
                     f"+{SNOOZE_MINUTES}m to {new_due:%H:%M}",
                     by.strip() or "phone", note)
        _echo(occ, "\u23f0 Pushed an hour", by, note)
        return _result("\u23f0", "#fbb315", f"Pushed to {new_due:%H:%M}",
                       esc_plain(occ["title"]) + " will alert again closer to the "
                       "new time.", 200, j)

    status = ACTION_STATUS[action]
    set_status(occ_id, StatusIn(status=status, actor=by.strip() or "phone"))
    if note.strip():
        log_activity(occ_id, occ["task_id"], "note", "", by.strip() or "phone", note)
    _echo(occ, {"done": "\u2714 Done", "pending": "\u25cb Still pending"}
          .get(action, action.title()), by, note)

    if action == "done":
        return _result("\u2714", "#0aac23", "Marked done",
                       esc_plain(occ["title"]) + " is now green on the board.",
                       200, j)
    if action == "pending":
        return _result("\u25cb", "#fbb315", "Marked pending",
                       esc_plain(occ["title"]) + " stays on the board as open.",
                       200, j)
    if action == "start":
        return _result("\u25b6", "#338ced", "Marked in progress",
                       esc_plain(occ["title"]), 200, j)
    return _result("\u25a0", "#9887ef", "Marked blocked", esc_plain(occ["title"]), 200, j)


def esc_plain(text: str) -> str:
    return (str(text).replace("&", "&amp;").replace("<", "&lt;")
            .replace(">", "&gt;").replace('"', "&quot;"))



# ------------------------------------------------------- phone action page
# Reached by tapping the notification itself. No sign-in: the link carries a
# token for this one task. Three buttons close it in a tap; the note box is
# for the thing a button cannot say ("bank portal down, chasing Rakesh").
_MOBILE_PAGE = """<!DOCTYPE html><html><head><meta charset=utf-8>
<meta name=viewport content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>{title}</title><style>
*{{box-sizing:border-box}}
body{{margin:0;min-height:100vh;background:#0b1020;color:#eef2f9;padding:20px 18px 34px;
font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}}
.wrap{{max-width:460px;margin:0 auto}}
.eyebrow{{font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:#7f93b2;
font-weight:700;margin-bottom:9px}}
h1{{font-size:21px;line-height:1.3;margin:0 0 12px;font-weight:650}}
.meta{{display:flex;flex-wrap:wrap;gap:7px;margin-bottom:5px}}
.chip{{font-size:12px;padding:4px 10px;border-radius:999px;background:#18223a;
border:1px solid #27344e;color:#b7c6dd}}
.chip.due{{background:{due_bg};border-color:{due_bd};color:{due_fg};font-weight:650}}
.sep{{height:1px;background:#1e293f;margin:20px 0}}
label{{display:block;font-size:11px;letter-spacing:.12em;text-transform:uppercase;
color:#7f93b2;font-weight:700;margin:0 0 7px}}
textarea,input{{width:100%;background:#111a2e;border:1px solid #27344e;color:#eef2f9;
border-radius:11px;padding:12px 13px;-webkit-appearance:none;
font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}}
textarea{{min-height:84px;resize:vertical}}
textarea:focus,input:focus{{outline:none;border-color:#4a7fd4;background:#131e36}}
.hint{{font-size:12px;color:#6f84a4;margin:7px 0 0}}
.btns{{display:grid;gap:11px;margin-top:20px}}
button{{width:100%;border:0;border-radius:13px;padding:17px 16px;font:650 16.5px inherit;
color:#fff;display:flex;align-items:center;justify-content:center;gap:10px;
cursor:pointer;-webkit-tap-highlight-color:transparent;transition:transform .08s}}
button:active{{transform:scale(.978)}}
button[disabled]{{opacity:.45}}
.done{{background:#0aac23}} .pending{{background:#d99400}} .later{{background:#3a4a66}}
.glyph{{font-size:18px}}
#out{{display:none;text-align:center;padding:30px 20px;background:#111827;
border:1px solid #263349;border-radius:16px;margin-top:4px}}
#out .mark{{font-size:48px;line-height:1;margin-bottom:12px}}
#out h2{{font-size:19px;margin:0 0 7px}}
#out p{{color:#9fb0ca;font-size:14px;margin:0}}
.foot{{text-align:center;margin-top:22px;font-size:12px;color:#5d718f}}
</style></head><body><div class=wrap>
<div id=form>
  <div class=eyebrow>{eyebrow}</div>
  <h1>{title}</h1>
  <div class=meta>{chips}</div>
  <div class=sep></div>
  <label for=note>Add a note (optional)</label>
  <textarea id=note placeholder="Anything the team should know…"></textarea>
  <p class=hint>Saved against the task and sent to everyone on the channel.</p>
  <label for=who style="margin-top:17px">Your name</label>
  <input id=who placeholder="e.g. Rakesh" autocomplete=name>
  <div class=btns>
    <button class=done    data-a=done><span class=glyph>✔</span>Mark done</button>
    <button class=pending data-a=pending><span class=glyph>○</span>Still pending</button>
    <button class=later   data-a=later><span class=glyph>⏰</span>Remind me in an hour</button>
  </div>
</div>
<div id=out><div class=mark></div><h2></h2><p></p></div>
<div class=foot>{brand}</div></div>
<script>
var T = {tokens};
var who = document.getElementById('who');
try {{ who.value = localStorage.getItem('opstrack_who') || ''; }} catch (e) {{}}
document.querySelectorAll('button[data-a]').forEach(function (b) {{
  b.addEventListener('click', function () {{
    var a = b.dataset.a;
    document.querySelectorAll('button').forEach(function (x) {{ x.disabled = true; }});
    try {{ localStorage.setItem('opstrack_who', who.value.trim()); }} catch (e) {{}}
    var q = '?t=' + encodeURIComponent(T[a])
          + '&note=' + encodeURIComponent(document.getElementById('note').value)
          + '&by=' + encodeURIComponent(who.value.trim())
          + '&j=1';
    fetch('/a/' + a + '/{occ_id}' + q, {{ method: 'POST' }})
      .then(function (r) {{ return r.json(); }})
      .then(function (d) {{
        document.getElementById('form').style.display = 'none';
        var o = document.getElementById('out');
        o.querySelector('.mark').textContent = d.mark;
        o.querySelector('.mark').style.color = d.colour;
        o.querySelector('h2').textContent = d.heading;
        o.querySelector('p').textContent = d.detail;
        o.style.display = 'block';
      }})
      .catch(function () {{
        document.querySelectorAll('button').forEach(function (x) {{ x.disabled = false; }});
        alert('Could not reach the server. Check you are on the same network.');
      }});
  }});
}});
</script></body></html>"""


@app.get("/m/{occ_id}", response_class=HTMLResponse)
def mobile_page(occ_id: int, t: str = ""):
    if not act.verify(occ_id, "view", t):
        return _result("\u2715", "#dc3c3d", "Link not valid",
                       "This link is wrong or has expired.", 403)
    occ = db.query_one(OCC_SELECT + " AND o.id = ?", (occ_id,))
    if not occ:
        return _result("\u2715", "#dc3c3d", "Task not found",
                       "It may have been removed since the alert was sent.", 404)

    state = engine.compute_state(occ, now())
    if occ["status"] == "done":
        due_bg, due_bd, due_fg = "#0c2f16", "#15592a", "#4ade80"
        due_txt = "Already done"
    elif state["state"] == "overdue":
        due_bg, due_bd, due_fg = "#3a1113", "#6d1f22", "#fca5a5"
        due_txt = f"Overdue \u00b7 was due {occ['due_at'][11:16]}"
    else:
        due_bg, due_bd, due_fg = "#3a2a08", "#6d4f12", "#fcd34d"
        due_txt = f"Due {occ['due_at'][11:16]}"

    chips = f'<span class="chip due">{esc_plain(due_txt)}</span>'
    for field in ("owner", "outlet", "category"):
        if occ.get(field):
            chips += f'<span class=chip>{esc_plain(occ[field])}</span>'

    tokens = {a: act.make_token(occ_id, a) for a in ("done", "pending", "later")}
    return HTMLResponse(_MOBILE_PAGE.format(
        title=esc_plain(occ["title"]), eyebrow=esc_plain(APP_NAME),
        chips=chips, occ_id=occ_id, tokens=json.dumps(tokens),
        brand=esc_plain(BRAND_LINE),
        due_bg=due_bg, due_bd=due_bd, due_fg=due_fg))


# ------------------------------------------------------------ web client
# Mounting raises at import time if the folder is absent, which on a
# serverless host takes the whole app down before it serves one request.
# Fail loudly in the log instead, so the cause is readable.
_static = WEB_DIR / "static"
if _static.is_dir():
    app.mount("/static", StaticFiles(directory=_static), name="static")
else:                                                   # pragma: no cover
    log.error("static files missing at %s - the web/ folder was not deployed; "
              "check includeFiles in vercel.json", _static)


@app.get("/login")
def page_login(request: Request):
    # Already signed in? Skip the form.
    if current_user(request) is not None:
        return RedirectResponse("/ops", status_code=303)
    return FileResponse(WEB_DIR / "login.html")


@app.get("/")
def index(request: Request):
    """The sign-in screen is the front door; the board lives behind it."""
    if REQUIRE_LOGIN and current_user(request) is None:
        return RedirectResponse("/login", status_code=303)
    return RedirectResponse("/ops", status_code=303)


#  Module pages
# ======================================================================
@app.get("/ops")
def page_ops():
    return FileResponse(WEB_DIR / "ops.html")


@app.get("/manifest.webmanifest")
def manifest():
    return JSONResponse({
        "name": f"{APP_NAME} - {ORG_NAME}",
        "short_name": APP_NAME,
        "start_url": "/",
        "display": "standalone",
        "background_color": "#0b1020",
        "theme_color": "#0b1020",
        "icons": [{"src": "/static/icon.svg", "sizes": "any", "type": "image/svg+xml"}],
    })
