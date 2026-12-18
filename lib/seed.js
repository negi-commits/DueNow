// The starting list of recurring tasks (the dealership operations sheet).
// Loaded once, when the tasks table is empty. After that, edit tasks through
// the API or directly in Supabase.
import { queryOne, run } from "./db.js";
import { iso } from "./time.js";

const [MON, TUE, WED, THU, FRI] = [0, 1, 2, 3, 4];
const ALL3 = "FA01A,PW01A,DL09A";

export const SHEET = [
  { sno: "1", outlet: ALL3, title: "Daily Business Reports (FA01A, PW01A, DL09A)", category: "Reporting", owner: "MIS", date_label: "Daily", start_time: "09:30", end_time: "11:30", frequency: "daily", severity: 4 },
  { sno: "2", outlet: ALL3, title: "Daily Operational KPI Report (FA01A, PW01A, DL09A)", category: "Reporting", owner: "MIS", date_label: "Daily", start_time: "09:30", end_time: "11:30", frequency: "daily", severity: 4 },
  { sno: "3", outlet: ALL3, title: "Other Parts Selling Report (FA01A, PW01A, DL09A)", category: "Reporting", owner: "Parts", date_label: "Daily", start_time: "09:30", end_time: "11:30", frequency: "daily", severity: 3 },
  { sno: "4", outlet: ALL3, title: "TKM Business Tracker Report (NENKEI)", category: "Reporting", owner: "MIS", date_label: "Daily", start_time: "09:30", end_time: "11:30", frequency: "daily", severity: 4 },
  { sno: "5", outlet: ALL3, title: "Daily Business Report Board to update", category: "Reporting", owner: "MIS", date_label: "Daily", start_time: "11:00", end_time: "11:45", frequency: "daily", severity: 3 },
  { sno: "6", outlet: ALL3, title: "eCRB implementation", category: "Project", owner: "CRM", date_label: "New", start_time: "11:45", end_time: "12:00", frequency: "daily", severity: 3 },
  { sno: "7", outlet: ALL3, title: "Accounting Software with AI", category: "Project", owner: "Accounts", date_label: "New", start_time: "12:00", end_time: "13:30", frequency: "daily", severity: 3 },
  { sno: "8", outlet: ALL3, title: "Employees & Vehicle - CRM to Track & Monitoring", category: "Project", owner: "CRM", date_label: "New", start_time: "14:00", end_time: "15:00", frequency: "alternate_day", anchor_date: "2026-12-01", severity: 3 },
  { sno: "9", outlet: ALL3, title: "Dashboard to be made (Sales, Service, Utrust & Insurance)", category: "Project", owner: "MIS", date_label: "New", start_time: "15:00", end_time: "16:30", frequency: "alternate_day", anchor_date: "2026-12-02", severity: 3 },
  { sno: "10", outlet: ALL3, title: "Sales Cars updated of MD Sir / ED Sir", category: "Sales", owner: "Sales", date_label: "Daily", start_time: "11:30", end_time: "12:30", frequency: "daily", severity: 4 },
  { sno: "11", outlet: ALL3, title: "Service Cars follow-up - MD Sir / ED Sir", category: "Service", owner: "Service", date_label: "Daily", start_time: "11:30", end_time: "12:30", frequency: "daily", severity: 4 },
  { sno: "12", outlet: "FA01A", title: "Events Coordination - Any Concern", category: "Admin", owner: "Marketing", date_label: "Weekly", start_time: "14:30", end_time: "15:30", frequency: "weekly", weekday: WED, severity: 2 },
  { sno: "13", outlet: ALL3, title: "Manpower Hiring Status", category: "HR", owner: "HR", date_label: "Weekly", start_time: "15:30", end_time: "16:30", frequency: "weekly", weekday: WED, severity: 3 },
  { sno: "20", outlet: ALL3, title: "Manpower Trainings & Coordination", category: "HR", owner: "HR", date_label: "Weekly", start_time: "15:30", end_time: "16:30", frequency: "weekly", weekday: THU, remarks: "Certification Status", severity: 3 },
  { sno: "14", outlet: ALL3, title: "Dead Stock Clearance Follow-up - TGA / TGP", category: "Parts", owner: "Parts", date_label: "Weekly", start_time: "16:30", end_time: "17:30", frequency: "weekly", weekday: WED, remarks: "Scheme / Incentive / Follow-up", severity: 3 },
  { sno: "15", outlet: ALL3, title: "CSS Evaluation in DAS App - Weekly / Monthly / Qtrly", category: "Quality", owner: "CSS", date_label: "Mon-Tue weekly, 2nd of month, 7th of next qtr month", start_time: "12:30", end_time: "13:30", frequency: "weekly", weekday: MON, remarks: "Timely Submission", severity: 4 },
  { sno: "16", outlet: ALL3, title: "MRM - Sales & Service", category: "Review", owner: "Management", date_label: "2nd Week of every Month", start_time: "11:30", end_time: "16:00", frequency: "monthly_week", week_of_month: 2, weekday: MON, remarks: "Every Month", severity: 4 },
  { sno: "17", outlet: ALL3, title: "SGA - Sales & Service", category: "Review", owner: "Management", date_label: "Temporary", start_time: "15:30", end_time: "17:30", frequency: "monthly_week", week_of_month: 3, weekday: TUE, remarks: "Every Month", severity: 2 },
  { sno: "18", outlet: ALL3, title: "5S Activity, Follow-up & Meetings", category: "Quality", owner: "Admin", date_label: "Every Tuesday", start_time: "15:30", end_time: "17:30", frequency: "weekly", weekday: TUE, remarks: "Weekly Meeting", severity: 3 },
  { sno: "19", outlet: "FA01A", title: "Smooy / Sky - upgrade to Pvt. Ltd.", category: "Legal", owner: "Accounts", date_label: "Temporary", start_time: "15:30", end_time: "17:30", frequency: "weekly", weekday: FRI, remarks: "Formalities", severity: 2 },
  { sno: "21", outlet: "FA01A,DL09A,PW01A", title: "CTDMS KPI submission (FA01A, DL09A, PW01A)", category: "Reporting", owner: "MIS", date_label: "7th of Every Month", start_time: "14:00", end_time: "16:00", frequency: "monthly_date", month_day: 7, remarks: "Post Lunch", severity: 4 },

  // Handwritten additions at the bottom of the sheet
  { sno: "H1", outlet: "FA01A", title: "Top 3 CRM Company to Contact", category: "CRM", owner: "CRM", date_label: "Daily", start_time: "10:00", end_time: "13:00", frequency: "weekdays", severity: 3 },
  { sno: "H2", outlet: "FA01A", title: "Gurvir San - DD Sheet", category: "Admin", owner: "Accounts", date_label: "Weekly", start_time: "11:00", end_time: "13:00", frequency: "weekly", weekday: MON, severity: 3 },
  { sno: "H3", outlet: "FA01A", title: "Camry SOP", category: "Project", owner: "Sales", date_label: "Temporary", start_time: "14:00", end_time: "17:00", frequency: "weekly", weekday: THU, remarks: "SOP drafting", severity: 2 },
  { sno: "H4", outlet: "FA01A", title: "Agreement letter - validity till 2029", category: "Legal", owner: "Accounts", date_label: "Temporary", start_time: "11:00", end_time: "17:00", frequency: "monthly_date", month_day: 15, remarks: "Renewal tracking", severity: 4 },
];

// Insert the sheet if there are no tasks yet. Returns how many were added.
export async function seedIfEmpty() {
  const existing = await queryOne("SELECT COUNT(*) AS c FROM tasks");
  if (existing.c > 0) return 0;

  const stamp = iso();
  for (const t of SHEET) {
    await run(
      `INSERT INTO tasks (sno, title, category, owner, outlet, date_label, start_time, end_time,
         frequency, weekday, month_day, week_of_month, anchor_date, severity, remarks, active,
         created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,1,$16,$16)`,
      [
        t.sno, t.title, t.category ?? "General", t.owner ?? "Unassigned", t.outlet ?? "",
        t.date_label ?? "", t.start_time ?? null, t.end_time, t.frequency,
        t.weekday ?? null, t.month_day ?? null, t.week_of_month ?? null,
        t.anchor_date ?? null, t.severity ?? 2, t.remarks ?? "", stamp,
      ]
    );
  }
  return SHEET.length;
}

