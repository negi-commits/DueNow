// GET /api/settings    read notification settings
// PUT /api/settings    change them (no redeploy needed)
import { config } from "@/lib/config";
import { setSetting } from "@/lib/db";
import { route } from "@/lib/http";
import { webhookConfig } from "@/lib/notifier";
import { countSubscriptions, pushConfigured } from "@/lib/push";

export const dynamic = "force-dynamic";

async function readSettings() {
  const webhook = await webhookConfig();
  return {
    push_configured: pushConfigured(),
    devices: pushConfigured() ? await countSubscriptions() : 0,
    webhook_url: webhook.url,
    webhook_enabled: webhook.enabled,
    lead_times_minutes: config.leadTimes,
    timezone: config.tz,
  };
}

export const GET = route(() => readSettings());

export const PUT = route(async ({ request }) => {
  const body = await request.json().catch(() => ({}));
  if (typeof body.webhook_url === "string") await setSetting("webhook_url", body.webhook_url.trim());
  if (typeof body.webhook_enabled === "boolean") await setSetting("webhook_enabled", body.webhook_enabled ? "1" : "0");
  return readSettings();
});
