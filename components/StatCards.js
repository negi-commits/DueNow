// The five number cards at the top.
export default function StatCards({ stats }) {
  if (!stats) return <p className="muted">Loading…</p>;

  return (
    <section className="cards">
      <div className={`card stat red ${stats.overdue ? "alive" : ""}`}>
        <span className="label">Overdue</span>
        <strong>{stats.overdue}</strong>
        <span className="sub">{stats.overdue ? "clear these first" : "nothing overdue"}</span>
      </div>
      <div className="card stat amber">
        <span className="label">Due soon</span>
        <strong>{stats.due_soon}</strong>
        <span className="sub">{stats.approaching} more within 4 hours</span>
      </div>
      <div className="card stat blue">
        <span className="label">Open</span>
        <strong>{stats.open}</strong>
        <span className="sub">not finished yet</span>
      </div>
      <div className="card stat green">
        <span className="label">Completed</span>
        <strong>{stats.done}</strong>
        <span className="sub">{stats.on_time_pct}% on time</span>
      </div>
      <div className="card stat">
        <span className="label">Completion</span>
        <strong>{stats.completion_pct}%</strong>
        <span className="sub">
          {stats.done} of {stats.today_total} tasks
        </span>
      </div>
    </section>
  );
}
