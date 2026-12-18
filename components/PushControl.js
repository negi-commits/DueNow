"use client";
// The "Turn on notifications" box. Used inside the settings panel.
const HELP = {
  loading: "Checking this device…",
  unsupported: "This browser does not support push notifications. Try Chrome, Edge, Firefox or Safari (iOS 16.4+).",
  "ios-install":
    "On iPhone/iPad: tap the Share button, choose “Add to Home Screen”, then open DueNow from the new icon and come back here.",
  "no-keys": "The server is missing its push keys (VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY). See the README.",
  denied: "Notifications are blocked for this site. Click the lock icon next to the address bar, allow notifications, then reload.",
  off: "Get an alert on this device before every deadline, even when the website is closed.",
  on: "Notifications are ON for this device.",
};

export default function PushControl({ push }) {
  const { state, enable, disable, error } = push;

  return (
    <div className="push-box">
      <p className={state === "on" ? "ok" : "muted"}>{state === "on" ? "✓ " : ""}{HELP[state]}</p>
      {state === "off" && (
        <button className="btn primary wide" onClick={enable}>
          Turn on notifications
        </button>
      )}
      {state === "on" && (
        <button className="btn small" onClick={disable}>
          Turn off on this device
        </button>
      )}
      {error && <p className="error small">{error}</p>}
    </div>
  );
}
