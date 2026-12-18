"use client";
// Notification settings: turn alerts on for this device, and send a test.
import { useEffect, useState } from "react";
import { api } from "./api";
import PushControl from "./PushControl";

export default function SettingsPanel({ onClose, push }) {
  const [settings, setSettings] = useState(null);
  const [webhook, setWebhook] = useState("");
  const [message, setMessage] = useState("");

  // Load the saved settings when the panel opens (and again when this device turns push on/off).
  useEffect(() => {
    api("/api/settings")
      .then((s) => {
        setSettings(s);
        setWebhook((old) => old || s.webhook_url);
      })
      .catch((err) => setMessage(err.message));
  }, [push.state]);

  async function saveWebhook() {
    try {
      await api("/api/settings", { method: "PUT", body: JSON.stringify({ webhook_url: webhook }) });
      setMessage("Saved.");
    } catch (err) {
      setMessage(err.message);
    }
  }

  async function sendTest(urgency) {
    setMessage("Sending…");
    try {
      const r = await api(`/api/notifications/test?urgency=${urgency}`, { method: "POST" });
      setMessage(r.ok ? `Sent to ${r.sent_to} device(s). Look for it now.` : r.hint || "Not delivered.");
    } catch (err) {
      setMessage(err.message);
    }
  }

  return (
    <>
      <div className="overlay" onClick={onClose} />
      <aside className="drawer">
        <header>
          <h2>Notifications</h2>
          <button className="btn small ghost" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </header>

        <div className="drawer-body">
          <label>This device</label>
          <PushControl push={push} />
          {settings && settings.push_configured && (
            <p className="muted small">{settings.devices} device(s) will receive alerts. Each person turns it on from their own phone or computer.</p>
          )}

          <label>Send a test notification to all devices</label>
          <div className="row">
            <button className="btn primary small" onClick={() => sendTest(5)}>Critical</button>
            <button className="btn small" onClick={() => sendTest(4)}>High</button>
            <button className="btn small" onClick={() => sendTest(3)}>Medium</button>
            <button className="btn small" onClick={() => sendTest(1)}>Info</button>
          </div>
          {message && <p className="small">{message}</p>}

          <label>Alert schedule</label>
          <p className="muted small">
            {settings ? settings.lead_times_minutes.map((m) => (m >= 60 ? `${m / 60}h` : `${m}m`)).join(" → ") : "…"} before the
            deadline, then every 2 hours while overdue. A daily summary is sent at 09:00.
          </p>

          <label>Webhook (optional: Slack, Teams, Discord)</label>
          <input value={webhook} onChange={(e) => setWebhook(e.target.value)} placeholder="https://…" />
          <button className="btn small" style={{ marginTop: 8 }} onClick={saveWebhook}>
            Save webhook
          </button>
        </div>
      </aside>
    </>
  );
}
