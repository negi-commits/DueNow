"use client";
// The three big buttons on the page that opens when you tap a notification.
import { useEffect, useState } from "react";

export default function PhoneActions({ occId, tokens }) {
  const [note, setNote] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  // Remember the name you typed last time.
  useEffect(() => {
    setName(localStorage.getItem("duenow_name") || "");
  }, []);

  async function press(action) {
    setBusy(true);
    localStorage.setItem("duenow_name", name.trim());
    const query = new URLSearchParams({ t: tokens[action], note, by: name.trim(), j: "1" });
    try {
      const res = await fetch(`/a/${action}/${occId}?${query}`, { method: "POST" });
      setResult(await res.json());
    } catch {
      setBusy(false);
      alert("Could not reach the server. Check your connection and try again.");
    }
  }

  if (result) {
    return (
      <div className="phone-result">
        <div className="mark" style={{ color: result.colour }}>{result.mark}</div>
        <h2>{result.heading}</h2>
        <p className="muted">{result.detail}</p>
      </div>
    );
  }

  return (
    <div>
      <label>Add a note (optional)</label>
      <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Anything the team should know…" />

      <label>Your name</label>
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Rakesh" />

      <div className="phone-buttons">
        <button className="btn big green" disabled={busy} onClick={() => press("done")}>✔ Mark done</button>
        <button className="btn big amber" disabled={busy} onClick={() => press("pending")}>○ Still pending</button>
        <button className="btn big grey" disabled={busy} onClick={() => press("later")}>⏰ Remind me in an hour</button>
      </div>
    </div>
  );
}
