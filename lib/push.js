// Browser push notifications (Web Push with VAPID keys).
// Each phone or computer that turns notifications on is saved as a "subscription".
// To alert someone, we send a small encrypted message to the push service run
// by their browser vendor (Google / Apple / Mozilla), which wakes up our
// service worker (public/sw.js) even when the website is closed.
import webpush from "web-push";
import { config } from "./config.js";
import { query, queryOne, run } from "./db.js";
import { iso } from "./time.js";

export function pushConfigured() {
  return Boolean(config.vapidPublicKey && config.vapidPrivateKey);
}

let vapidReady = false;
function prepare() {
  if (!vapidReady) {
    webpush.setVapidDetails(config.vapidSubject, config.vapidPublicKey, config.vapidPrivateKey);
    vapidReady = true;
  }
}

// ----------------------------------------------------------- subscriptions
export async function saveSubscription(subscription, username, userAgent = "") {
  const { endpoint, keys } = subscription || {};
  if (!endpoint || !keys?.p256dh || !keys?.auth) throw new Error("Invalid subscription");
  await run(
    `INSERT INTO push_subscriptions (endpoint, p256dh, auth, username, user_agent, created_at)
     VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (endpoint) DO UPDATE
       SET p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, username = EXCLUDED.username`,
    [endpoint, keys.p256dh, keys.auth, username, userAgent.slice(0, 200), iso()]
  );
}

export async function removeSubscription(endpoint) {
  await run("DELETE FROM push_subscriptions WHERE endpoint = $1", [endpoint]);
}

export async function countSubscriptions() {
  return (await queryOne("SELECT COUNT(*) AS c FROM push_subscriptions")).c;
}

// ----------------------------------------------------------------- sending
// payload: { title, body, urgency, url, tag, actions: [{ action, title, url }] }
// Sends to every saved device. Returns { ok, sent, failed, detail }.
export async function sendPush(payload) {
  if (!pushConfigured()) return { ok: false, skipped: true, sent: 0, detail: "push keys not set (VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY)" };

  const subs = await query("SELECT * FROM push_subscriptions");
  if (subs.length === 0) return { ok: false, skipped: true, sent: 0, detail: "no device has turned notifications on yet" };

  prepare();
  const message = JSON.stringify(payload);
  // How hard the push service should try to wake the device.
  const urgency = payload.urgency >= 4 ? "high" : payload.urgency === 3 ? "normal" : "low";

  let sent = 0;
  let failed = 0;
  let lastError = "";

  await Promise.all(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          message,
          { TTL: 3600, urgency }
        );
        sent++;
      } catch (err) {
        failed++;
        lastError = `HTTP ${err.statusCode || "?"} ${String(err.body || err.message || "").slice(0, 100)}`;
        // 404 / 410 means the device turned notifications off or uninstalled: forget it.
        if (err.statusCode === 404 || err.statusCode === 410) await removeSubscription(sub.endpoint);
      }
    })
  );

  return { ok: sent > 0, sent, failed, detail: failed ? `${sent} sent, ${failed} failed (${lastError})` : `${sent} device(s)` };
}
