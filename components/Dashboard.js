"use client";
// The main screen. It loads the board and the numbers, refreshes them every
// 20 seconds, and asks the server to scan for deadlines every minute.
import { useCallback, useEffect, useState } from "react";
import AlertsPanel from "./AlertsPanel";
import BoardTable from "./BoardTable";
import { OwnerLoad, TrendChart } from "./Charts";
import SettingsPanel from "./SettingsPanel";
import StatCards from "./StatCards";
import { api } from "./api";
import usePush from "./usePush";

const SCOPES = [
  ["today", "Today"],
  ["week", "Week"],
  ["month", "Month"],
  ["overdue", "Overdue"],
  ["open", "All open"],
];

export default function Dashboard({ userName, appName, orgName }) {
  const [scope, setScope] = useState("today");
  const [owner, setOwner] = useState("");
  const [searchText, setSearchText] = useState(""); // what you type
  const [search, setSearch] = useState(""); // what we search for (after a short pause)
  const [owners, setOwners] = useState([]);

  const [board, setBoard] = useState({ items: [] });
  const [stats, setStats] = useState(null);
  const [alerts, setAlerts] = useState({ unread: 0, items: [] });
  const [panel, setPanel] = useState(null); // "alerts", "settings" or null
  const push = usePush(); // notifications on this device
  const [error, setError] = useState("");
  const [updated, setUpdated] = useState("");

  // Wait 300ms after typing stops before searching.
  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchText), 300);
    return () => clearTimeout(timer);
  }, [searchText]);

  const refresh = useCallback(async () => {
    try {
      const params = new URLSearchParams({ scope });
      if (owner) params.set("owner", owner);
      if (search) params.set("q", search);

      const [boardData, statsData, alertData] = await Promise.all([
        api(`/api/board?${params}`),
        api("/api/stats"),
        api("/api/notifications?limit=40"),
      ]);
      setBoard(boardData);
      setStats(statsData);
      setAlerts(alertData);
      // Remember every owner we have seen, for the filter menu.
      setOwners((old) => [...new Set([...old, ...boardData.items.map((i) => i.owner)])].sort());
      setUpdated(new Date().toLocaleTimeString());
      setError("");
    } catch (err) {
      setError(err.message);
    }
  }, [scope, owner, search]);

  // Load now, then every 20 seconds.
  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 20000);
    return () => clearInterval(timer);
  }, [refresh]);

  // Ask the server to check deadlines and send alerts, now and every minute.
  useEffect(() => {
    const scan = () => api("/api/scheduler/run", { method: "POST" }).catch(() => {});
    scan();
    const timer = setInterval(scan, 60000);
    return () => clearInterval(timer);
  }, []);

  async function changeStatus(id, status) {
    try {
      await api(`/api/occurrences/${id}/status`, { method: "POST", body: JSON.stringify({ status }) });
      refresh();
    } catch (err) {
      setError(err.message);
    }
  }

  async function signOut() {
    await api("/api/auth/logout", { method: "POST" }).catch(() => {});
    window.location.href = "/login";
  }

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <span className="logo small">✓</span>
            <div>
              <strong>{appName}</strong>
              <span className="muted small block">{orgName}</span>
            </div>
          </div>
          <span className="spacer" />
          <button className="btn ghost bell" onClick={() => setPanel("alerts")} title="Alerts">
            🔔{alerts.unread > 0 && <span className="badge">{alerts.unread > 99 ? "99+" : alerts.unread}</span>}
          </button>
          <button className="btn ghost" onClick={() => setPanel("settings")} title="Notification settings">
            ⚙
          </button>
          <span className="muted small hide-mobile">{userName}</span>
          <button className="btn small" onClick={signOut}>
            Sign out
          </button>
        </div>
      </header>

      <main className="page">
        <h1>Daily operations board</h1>
        <p className="muted">Overdue work stays at the top until someone closes it.</p>

        {error && <p className="error banner">{error}</p>}

        {push.state === "off" && (
          <p className="notice">
            🔔 Turn on notifications to be alerted before every deadline.
            <button className="btn small primary" onClick={push.enable}>Turn on</button>
          </p>
        )}
        {push.state === "ios-install" && (
          <p className="notice">
            📱 To get alerts on iPhone: tap Share → “Add to Home Screen”, then open DueNow from the new icon.
          </p>
        )}

        <StatCards stats={stats} />

        <section className="two-col">
          <div className="card">
            <h2>Completed vs missed · last 14 days</h2>
            <div className="legend">
              <span><i style={{ background: "#1a7f45" }} />Completed</span>
              <span><i style={{ background: "#d32f2f" }} />Missed</span>
            </div>
            <TrendChart trend={stats?.trend} />
          </div>
          <div className="card">
            <h2>Load by owner · last 7 days</h2>
            <p className="muted small">Green done · red overdue · grey still open</p>
            <OwnerLoad owners={stats?.by_owner} />
          </div>
        </section>

        <section className="card">
          <div className="toolbar">
            <h2>Priority board</h2>
            <span className="chip">{board.items.length} items</span>
            <span className="spacer" />
            <div className="tabs">
              {SCOPES.map(([value, label]) => (
                <button key={value} className={`btn small ${scope === value ? "primary" : ""}`} onClick={() => setScope(value)}>
                  {label}
                </button>
              ))}
            </div>
            <input type="search" placeholder="Search task…" value={searchText} onChange={(e) => setSearchText(e.target.value)} />
            <select value={owner} onChange={(e) => setOwner(e.target.value)}>
              <option value="">All owners</option>
              {owners.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          </div>

          <BoardTable items={board.items} onStatus={changeStatus} />
          <p className="muted small">Last updated {updated || "…"}</p>
        </section>
      </main>

      {panel === "alerts" && (
        <AlertsPanel
          alerts={alerts}
          onClose={() => setPanel(null)}
          onRead={async () => {
            await api("/api/notifications/read", { method: "POST" });
            refresh();
          }}
        />
      )}
      {panel === "settings" && <SettingsPanel onClose={() => setPanel(null)} push={push} />}
    </>
  );
}
