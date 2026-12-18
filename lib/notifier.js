// Sending alerts.
//   push     browser notifications on phones and computers (Web Push)
//   inapp    saved in the database; the bell icon on the board reads these
//   webhook  optional: Slack / Teams / Discord / Zapier
//
// Every alert is written to the "notifications" table first-come-first-served,
// so the same alert can never be sent twice, even if two scans overlap.
import { config } from "./config.js";
import { getSetting, queryOne, run } from "./db.js";
import { URGENCY_LABEL } from "./engine.js";
import { sendPush } from "./push.js";
import { iso } from "./time.js";

export async function webhookConfig() {
  return {
    url: ((await getSetting("webhook_url", "")) || config.webhookUrl).trim(),
    enabled: (await getSetting("webhook_enabled", "1")) === "1",
  };
}

async function sendWebhook({ title, body, urgency, extra }) {
  const cfg = await webhookConfig();
  if (!cfg.enabled || !cfg.url) return null;
  try {
    const res = await fetch(cfg.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: `*${title}*\n${body}`, // works out of the box for Slack / Teams / Discord
        title,
        message: body,
        urgency,
        urgency_label: URGENCY_LABEL[urgency] || "INFO",
        ...extra,
      }),
      signal: AbortSignal.timeout(10000),
    });
    return { ok: res.ok, detail: `HTTP ${res.status}` };
  } catch (err) {
    return { ok: false, detail: String(err.message || err).slice(0, 200) };
  }
}

// ----------------------------------------------------------------- the ledger
async function record(occurrenceId, stage, urgency, channel, title, body, ok, detail) {
  await run(
    `INSERT INTO notifications (occurrence_id, stage, urgency, channel, title, body, ok, detail, sent_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING`,
    [occurrenceId, stage, urgency, channel, title, body, ok ? 1 : 0, detail, iso()]
  );
}

export async function alreadySent(occurrenceId, stage, channel) {
  const row = await queryOne(
    "SELECT 1 AS x FROM notifications WHERE occurrence_id = $1 AND stage = $2 AND channel = $3",
    [occurrenceId, stage, channel]
  );
  return row !== null;
}

// Send one alert to every channel (once per task + stage).
// click:   page to open when the notification is tapped (e.g. "/m/12?t=...")
// actions: buttons inside the notification: [{ action: "done", title: "✓ Done", url: "/a/done/12?t=..." }]
export async function dispatch({ occurrenceId = null, stage, urgency, title, body, click = "/", actions = [], extra = {} }) {
  const results = {};

  if (occurrenceId === null || !(await alreadySent(occurrenceId, stage, "inapp"))) {
    await record(occurrenceId, stage, urgency, "inapp", title, body, true, "queued");
    results.inapp = true;
  }

  if (occurrenceId === null || !(await alreadySent(occurrenceId, stage, "push"))) {
    const res = await sendPush({
      title,
      body,
      urgency,
      url: click,
      actions,
      tag: occurrenceId ? `occ-${occurrenceId}` : stage,
    });
    // If nobody has turned notifications on yet, do not "use up" the alert.
    if (!res.skipped) await record(occurrenceId, stage, urgency, "push", title, body, res.ok, res.detail);
    results.push = res;
  }

  if (occurrenceId === null || !(await alreadySent(occurrenceId, stage, "webhook"))) {
    const res = await sendWebhook({ title, body, urgency, extra });
    if (res) {
      await record(occurrenceId, stage, urgency, "webhook", title, body, res.ok, res.detail);
      results.webhook = res;
    }
  }

  return results;
}

// Tell everyone what just happened ("Rakesh marked X done"). A quiet push.
export async function announce(title, body) {
  return sendPush({ title, body, urgency: 2, url: "/", tag: "announce", actions: [] });
}
