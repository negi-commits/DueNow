// The priority table. Overdue tasks arrive first because the server sorts them that way.
import { formatMinutes } from "./api";

// Each state gets a colour AND a word, so it never depends on colour alone.
const LABELS = {
  overdue: "OVERDUE",
  critical: "ACT NOW",
  due_soon: "DUE SOON",
  approaching: "APPROACHING",
  scheduled: "SCHEDULED",
  upcoming: "UPCOMING",
  blocked: "BLOCKED",
  done: "DONE",
  late_done: "DONE LATE",
  skipped: "SKIPPED",
};

function timeLeft(item) {
  if (item.state === "done" || item.state === "late_done") return "Finished";
  if (item.state === "skipped") return "—";
  if (item.is_overdue) return `${formatMinutes(item.overdue_minutes)} late`;
  return `${formatMinutes(item.minutes_left)} left`;
}

export default function BoardTable({ items, onStatus }) {
  if (items.length === 0) return <p className="empty">Nothing in this view.</p>;

  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>Status</th>
            <th>Task</th>
            <th>Owner</th>
            <th>Window</th>
            <th>Deadline</th>
            <th>Time</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => {
            const finished = item.status === "done";
            return (
              <tr key={item.id} className={`row-${item.light}`}>
                <td>{item.priority_position}</td>
                <td>
                  <span className={`pill ${item.light}`}>{LABELS[item.state]}</span>
                </td>
                <td>
                  <strong>{item.title}</strong>
                  <div className="muted small">
                    #{item.sno || item.task_id}
                    {item.remarks ? ` · ${item.remarks}` : ""}
                  </div>
                </td>
                <td>{item.owner}</td>
                <td>{item.window}</td>
                <td>
                  {item.due_date.slice(5)} {item.due_at.slice(11, 16)}
                </td>
                <td>{timeLeft(item)}</td>
                <td className="actions">
                  {finished ? (
                    <button className="btn small" onClick={() => onStatus(item.id, "pending")}>
                      Reopen
                    </button>
                  ) : (
                    <>
                      <button className="btn small primary" onClick={() => onStatus(item.id, "done")}>
                        ✓ Done
                      </button>
                      {item.status !== "in_progress" && (
                        <button className="btn small" onClick={() => onStatus(item.id, "in_progress")}>
                          Start
                        </button>
                      )}
                    </>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
