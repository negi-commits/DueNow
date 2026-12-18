// GET /api/push/key - the public VAPID key the browser needs to subscribe.
import { config } from "@/lib/config";
import { route } from "@/lib/http";
import { countSubscriptions, pushConfigured } from "@/lib/push";

export const dynamic = "force-dynamic";

export const GET = route(async () => ({
  configured: pushConfigured(),
  public_key: config.vapidPublicKey,
  devices: pushConfigured() ? await countSubscriptions() : 0,
}));
