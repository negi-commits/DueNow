"""Seed the board with the Toyota dealership operations sheet
(21 printed rows + the handwritten follow-ups at the bottom of the page)."""
from __future__ import annotations

from datetime import date

from . import db
from .engine import iso, now

MON, TUE, WED, THU, FRI, SAT, SUN = range(7)

# sno, title, category, owner, date_label, start, end, frequency, extras...
SHEET: list[dict] = [
    dict(sno="1", outlet="FA01A,PW01A,DL09A",  title="Daily Business Reports (FA01A, PW01A, DL09A)",
         category="Reporting", owner="MIS", date_label="Daily",
         start_time="09:30", end_time="11:30", frequency="daily", severity=4),
    dict(sno="2", outlet="FA01A,PW01A,DL09A",  title="Daily Operational KPI Report (FA01A, PW01A, DL09A)",
         category="Reporting", owner="MIS", date_label="Daily",
         start_time="09:30", end_time="11:30", frequency="daily", severity=4),
    dict(sno="3", outlet="FA01A,PW01A,DL09A",  title="Other Parts Selling Report (FA01A, PW01A, DL09A)",
         category="Reporting", owner="Parts", date_label="Daily",
         start_time="09:30", end_time="11:30", frequency="daily", severity=3),
    dict(sno="4", outlet="FA01A,PW01A,DL09A",  title="TKM Business Tracker Report (NENKEI)",
         category="Reporting", owner="MIS", date_label="Daily",
         start_time="09:30", end_time="11:30", frequency="daily", severity=4),
    dict(sno="5", outlet="FA01A,PW01A,DL09A",  title="Daily Business Report Board to update",
         category="Reporting", owner="MIS", date_label="Daily",
         start_time="11:00", end_time="11:45", frequency="daily", severity=3),
    dict(sno="6", outlet="FA01A,PW01A,DL09A",  title="eCRB implementation",
         category="Project", owner="CRM", date_label="New",
         start_time="11:45", end_time="12:00", frequency="daily", severity=3),
    dict(sno="7", outlet="FA01A,PW01A,DL09A",  title="Accounting Software with AI",
         category="Project", owner="Accounts", date_label="New",
         start_time="12:00", end_time="13:30", frequency="daily", severity=3),
    dict(sno="8", outlet="FA01A,PW01A,DL09A",  title="Employees & Vehicle - CRM to Track & Monitoring",
         category="Project", owner="CRM", date_label="New",
         start_time="14:00", end_time="15:00", frequency="alternate_day",
         anchor_date="2026-12-01", severity=3),
    dict(sno="9", outlet="FA01A,PW01A,DL09A",  title="Dashboard to be made (Sales, Service, Utrust & Insurance)",
         category="Project", owner="MIS", date_label="New",
         start_time="15:00", end_time="16:30", frequency="alternate_day",
         anchor_date="2026-12-02", severity=3),
    dict(sno="10", outlet="FA01A,PW01A,DL09A", title="Sales Cars updated of MD Sir / ED Sir",
         category="Sales", owner="Sales", date_label="Daily",
         start_time="11:30", end_time="12:30", frequency="daily", severity=4),
    dict(sno="11", outlet="FA01A,PW01A,DL09A", title="Service Cars follow-up - MD Sir / ED Sir",
         category="Service", owner="Service", date_label="Daily",
         start_time="11:30", end_time="12:30", frequency="daily", severity=4),
    dict(sno="12", outlet="FA01A", title="Events Coordination - Any Concern",
         category="Admin", owner="Marketing", date_label="Weekly",
         start_time="14:30", end_time="15:30", frequency="weekly",
         weekday=WED, severity=2),
    dict(sno="13", outlet="FA01A,PW01A,DL09A", title="Manpower Hiring Status",
         category="HR", owner="HR", date_label="Weekly",
         start_time="15:30", end_time="16:30", frequency="weekly",
         weekday=WED, severity=3),
    dict(sno="20", outlet="FA01A,PW01A,DL09A", title="Manpower Trainings & Coordination",
         category="HR", owner="HR", date_label="Weekly",
         start_time="15:30", end_time="16:30", frequency="weekly",
         weekday=THU, remarks="Certification Status", severity=3),
    dict(sno="14", outlet="FA01A,PW01A,DL09A", title="Dead Stock Clearance Follow-up - TGA / TGP",
         category="Parts", owner="Parts", date_label="Weekly",
         start_time="16:30", end_time="17:30", frequency="weekly",
         weekday=WED, remarks="Scheme / Incentive / Follow-up", severity=3),
    dict(sno="15", outlet="FA01A,PW01A,DL09A", title="CSS Evaluation in DAS App - Weekly / Monthly / Qtrly",
         category="Quality", owner="CSS", date_label="Mon-Tue weekly, 2nd of month, 7th of next qtr month",
         start_time="12:30", end_time="13:30", frequency="weekly",
         weekday=MON, remarks="Timely Submission", severity=4),
    dict(sno="16", outlet="FA01A,PW01A,DL09A", title="MRM - Sales & Service",
         category="Review", owner="Management", date_label="2nd Week of every Month",
         start_time="11:30", end_time="16:00", frequency="monthly_week",
         week_of_month=2, weekday=MON, remarks="Every Month", severity=4),
    dict(sno="17", outlet="FA01A,PW01A,DL09A", title="SGA - Sales & Service",
         category="Review", owner="Management", date_label="Temporary",
         start_time="15:30", end_time="17:30", frequency="monthly_week",
         week_of_month=3, weekday=TUE, remarks="Every Month", severity=2),
    dict(sno="18", outlet="FA01A,PW01A,DL09A", title="5S Activity, Follow-up & Meetings",
         category="Quality", owner="Admin", date_label="Every Tuesday",
         start_time="15:30", end_time="17:30", frequency="weekly",
         weekday=TUE, remarks="Weekly Meeting", severity=3),
    dict(sno="19", outlet="FA01A", title="Smooy / Sky - upgrade to Pvt. Ltd.",
         category="Legal", owner="Accounts", date_label="Temporary",
         start_time="15:30", end_time="17:30", frequency="weekly",
         weekday=FRI, remarks="Formalities", severity=2),
    dict(sno="21", outlet="FA01A,DL09A,PW01A", title="CTDMS KPI submission (FA01A, DL09A, PW01A)",
         category="Reporting", owner="MIS", date_label="7th of Every Month",
         start_time="14:00", end_time="16:00", frequency="monthly_date",
         month_day=7, remarks="Post Lunch", severity=4),

    # ---- handwritten additions at the foot of the sheet -----------------
    dict(sno="H1", outlet="FA01A", title="Top 3 CRM Company to Contact",
         category="CRM", owner="CRM", date_label="Daily",
         start_time="10:00", end_time="13:00", frequency="weekdays", severity=3),
    dict(sno="H2", outlet="FA01A", title="Gurvir San - DD Sheet",
         category="Admin", owner="Accounts", date_label="Weekly",
         start_time="11:00", end_time="13:00", frequency="weekly",
         weekday=MON, severity=3),
    dict(sno="H3", outlet="FA01A", title="Camry SOP",
         category="Project", owner="Sales", date_label="Temporary",
         start_time="14:00", end_time="17:00", frequency="weekly",
         weekday=THU, remarks="SOP drafting", severity=2),
    dict(sno="H4", outlet="FA01A", title="Agreement letter - validity till 2029",
         category="Legal", owner="Accounts", date_label="Temporary",
         start_time="11:00", end_time="17:00", frequency="monthly_date",
         month_day=15, remarks="Renewal tracking", severity=4),
]


def seed(force: bool = False) -> int:
    """Load the sheet. Returns rows inserted.

    force=True replaces what is there rather than adding a second copy -
    re-running a seed should leave one sheet, not two.
    """
    existing = db.query_one("SELECT COUNT(*) AS c FROM tasks")
    if existing and existing["c"] > 0:
        if not force:
            return 0
        db.execute("DELETE FROM tasks")        # occurrences cascade

    stamp = iso(now())
    inserted = 0
    with db.session() as conn:
        for row in SHEET:
            db.execute_many_ignore(
                conn,
                """INSERT INTO tasks
                   (sno, title, category, owner, outlet, date_label, start_time, end_time,
                    frequency, weekday, month_day, week_of_month, anchor_date,
                    severity, remarks, active, created_at, updated_at)
                   VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?)""",
                (row["sno"], row["title"], row.get("category", "General"),
                 row.get("owner", "Unassigned"), row.get("outlet", ""), row.get("date_label", ""),
                 row.get("start_time"), row["end_time"], row["frequency"],
                 row.get("weekday"), row.get("month_day"), row.get("week_of_month"),
                 row.get("anchor_date"), row.get("severity", 2),
                 row.get("remarks", ""), stamp, stamp),
            )
            inserted += 1
    return inserted
