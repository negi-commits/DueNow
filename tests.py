"""Self-contained checks for the deadline engine. Run:  python tests.py"""
import os, sys, tempfile
os.environ.setdefault("DATA_DIR", tempfile.mkdtemp())
os.environ["DB_PATH"] = os.path.join(os.environ["DATA_DIR"], "test.db")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from datetime import date, datetime, timedelta
from app import db, engine, seed
from app.config import TZ

PASS = FAIL = 0
def check(name, cond, extra=""):
    global PASS, FAIL
    if cond: PASS += 1; print(f"  PASS  {name}")
    else:    FAIL += 1; print(f"  FAIL  {name} {extra}")

def occ(due_at, status="pending", completed_at=None, severity=2, start_at=None):
    return {"due_at": due_at.isoformat(), "start_at": (start_at or due_at).isoformat(),
            "status": status, "completed_at": completed_at.isoformat() if completed_at else None,
            "severity": severity, "progress": 0}

print("\nRecurrence")
MON, TUE, WED = 0, 1, 2
check("daily fires every day",
      all(engine.occurs_on({"frequency": "daily"}, date(2026, 12, d)) for d in range(1, 8)))
check("weekly fires only on its weekday",
      engine.occurs_on({"frequency": "weekly", "weekday": WED}, date(2026, 12, 9))
      and not engine.occurs_on({"frequency": "weekly", "weekday": WED}, date(2026, 12, 10)))
check("alternate_day skips every other day",
      engine.occurs_on({"frequency": "alternate_day", "anchor_date": "2026-12-01"}, date(2026, 12, 3))
      and not engine.occurs_on({"frequency": "alternate_day", "anchor_date": "2026-12-01"}, date(2026, 12, 4)))
check("monthly_date fires on the 7th",
      engine.occurs_on({"frequency": "monthly_date", "month_day": 7}, date(2027, 3, 7))
      and not engine.occurs_on({"frequency": "monthly_date", "month_day": 7}, date(2027, 3, 8)))
check("monthly_date clamps to a short month",
      engine.occurs_on({"frequency": "monthly_date", "month_day": 31}, date(2027, 2, 28)))
check("monthly_week finds the 2nd Monday",
      engine.nth_weekday_of_month(2026, 12, MON, 2) == date(2026, 12, 14))
check("weekdays skips Sunday",
      not engine.occurs_on({"frequency": "weekdays"}, date(2026, 12, 13)))

print("\nDeadline states")
now = datetime.now(TZ)
cases = [
    ("5 min left -> critical",   occ(now + timedelta(minutes=5)),    "critical", 5),
    ("40 min left -> due_soon",  occ(now + timedelta(minutes=40)),   "due_soon", 4),
    ("3 h left -> approaching",  occ(now + timedelta(hours=3)),      "approaching", 3),
    ("overdue -> overdue",       occ(now - timedelta(minutes=30)),   "overdue", 5),
    ("done early -> done",       occ(now + timedelta(hours=2), "done", now), "done", 1),
    ("done late -> late_done",   occ(now - timedelta(hours=2), "done", now), "late_done", 1),
]
for name, o, want_state, want_urg in cases:
    s = engine.compute_state(o, now)
    check(name, s["state"] == want_state and s["urgency"] == want_urg,
          f"got {s['state']}/{s['urgency']}")
check("overdue reports a red light", engine.compute_state(occ(now - timedelta(minutes=5)), now)["light"] == "red")
check("done reports a green light",  engine.compute_state(occ(now + timedelta(hours=1), "done", now), now)["light"] == "green")

print("\nPriority ordering")
rows = [
    {"id": 1, **occ(now + timedelta(hours=3))},
    {"id": 2, **occ(now - timedelta(hours=5))},    # most overdue
    {"id": 3, **occ(now + timedelta(hours=1), "done", now)},
    {"id": 4, **occ(now - timedelta(minutes=10))},
    {"id": 5, **occ(now + timedelta(minutes=20))},
]
order = [r["id"] for r in engine.decorate(rows, now)]
check("most overdue sorts first", order[0] == 2, f"order={order}")
check("overdue outranks everything open", order[:2] == [2, 4], f"order={order}")
check("completed work sinks to the bottom", order[-1] == 3, f"order={order}")

print("\nAlert staging")
check("no alert far from the deadline", engine.due_stages(occ(now + timedelta(hours=9)), now) == [])
check("one alert, not three, when several leads are crossed",
      len(engine.due_stages(occ(now + timedelta(minutes=10)), now)) == 1)
check("tightest lead wins", engine.due_stages(occ(now + timedelta(minutes=10)), now)[0][0] == "lead_15")
check("deadline passed -> single critical 'due'",
      engine.due_stages(occ(now - timedelta(minutes=5)), now) == [("due", 5)])
check("a week overdue does not replay a hundred alerts",
      engine.due_stages(occ(now - timedelta(days=7)), now) == [])
check("completed work never alerts",
      engine.due_stages(occ(now - timedelta(hours=3), "done", now), now) == [])

print("\nMaterialisation")
db.init_db(); seed.seed(force=True)
first  = engine.materialise()
second = engine.materialise()
check("seed loads the whole sheet", len(db.query("SELECT 1 FROM tasks")) == 25)
check("occurrences are generated", first > 0, f"created={first}")
check("re-running creates no duplicates", second == 0, f"created={second}")
today = engine.now().date().isoformat()
check("no occurrence predates its task",
      db.query_one("SELECT COUNT(*) c FROM occurrences WHERE due_date < ?", (today,))["c"] == 0)

print(f"\n{PASS} passed, {FAIL} failed\n")
db.close()
sys.exit(1 if FAIL else 0)
