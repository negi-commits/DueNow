"use client";
// Everything the browser needs to turn notifications on and off.
// Returns { state, enable, disable, error }.
//
// state is one of:
//   loading      checking...
//   unsupported  this browser cannot do push notifications
//   ios-install  iPhone/iPad: must first "Add to Home Screen"
//   no-keys      the server has no VAPID keys yet
//   denied       the user blocked notifications in the browser
//   off          available, but not turned on yet
//   on           turned on for this device
import { useCallback, useEffect, useState } from "react";
import { api } from "./api";

// The server's public key arrives as text; the browser wants bytes.
function keyToBytes(base64) {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

function detect() {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const installed = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  if (ios && !installed) return "ios-install";
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
  return "ok";
}

export default function usePush() {
  const [state, setState] = useState("loading");
  const [error, setError] = useState("");
  const [publicKey, setPublicKey] = useState("");

  useEffect(() => {
    (async () => {
      const support = detect();
      if (support !== "ok") return setState(support);

      try {
        const info = await api("/api/push/key");
        if (!info.configured) return setState("no-keys");
        setPublicKey(info.public_key);

        await navigator.serviceWorker.register("/sw.js");
        const reg = await navigator.serviceWorker.ready;
        const existing = await reg.pushManager.getSubscription();

        if (Notification.permission === "denied") return setState("denied");
        if (existing && Notification.permission === "granted") {
          // Tell the server again, so it still knows this device (harmless if it already does).
          await api("/api/push/subscribe", { method: "POST", body: JSON.stringify({ subscription: existing.toJSON() }) });
          return setState("on");
        }
        setState("off");
      } catch (err) {
        setError(err.message);
        setState("off");
      }
    })();
  }, []);

  const enable = useCallback(async () => {
    setError("");
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") return setState(permission === "denied" ? "denied" : "off");

      const reg = await navigator.serviceWorker.ready;
      const old = await reg.pushManager.getSubscription();
      if (old) await old.unsubscribe().catch(() => {}); // start fresh in case the key changed

      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: keyToBytes(publicKey),
      });
      await api("/api/push/subscribe", { method: "POST", body: JSON.stringify({ subscription: sub.toJSON() }) });
      setState("on");
    } catch (err) {
      setError(err.message || "Could not turn on notifications");
    }
  }, [publicKey]);

  const disable = useCallback(async () => {
    setError("");
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await api("/api/push/unsubscribe", { method: "POST", body: JSON.stringify({ endpoint: sub.endpoint }) });
        await sub.unsubscribe();
      }
      setState("off");
    } catch (err) {
      setError(err.message || "Could not turn off notifications");
    }
  }, []);

  return { state, enable, disable, error };
}
