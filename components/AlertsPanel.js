"use client";
// The slide-in list of recent alerts (the bell icon).
export default function AlertsPanel({ alerts, onClose, onRead }) {
  return (
    <>
      <div className="overlay" onClick={onClose} />
      <aside className="drawer">
        <header>
          <h2>Alerts</h2>
          <button className="btn small" onClick={onRead}>
            Mark all read
          </button>
          <button className="btn small ghost" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </header>

        <div className="drawer-body">
          {alerts.items.length === 0 && <p className="muted">No alerts yet. They appear here as deadlines get close.</p>}
          {alerts.items.map((a) => (
            <div key={a.id} className={`alert-item ${a.read_at ? "" : "unread"}`}>
              <strong>{a.title}</strong>
              <pre>{a.body}</pre>
              <span className="muted small">{a.sent_at.replace("T", " ").slice(0, 16)}</span>
            </div>
          ))}
        </div>
      </aside>
    </>
  );
}
