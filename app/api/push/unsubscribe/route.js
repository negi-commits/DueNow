// POST /api/push/unsubscribe  { endpoint }  - stop alerts on this device.
import { route } from "@/lib/http";
import { removeSubscription } from "@/lib/push";

export const dynamic = "force-dynamic";

export const POST = route(async ({ request }) => {
  const body = await request.json().catch(() => ({}));
  if (body.endpoint) await removeSubscription(body.endpoint);
  return { ok: true };
});
