// POST /api/push/subscribe  { subscription }  - remember this device for alerts.
import { ApiError, route } from "@/lib/http";
import { saveSubscription } from "@/lib/push";

export const dynamic = "force-dynamic";

export const POST = route(async ({ request, user }) => {
  const body = await request.json().catch(() => ({}));
  try {
    await saveSubscription(body.subscription, user.n || user.u, request.headers.get("user-agent") || "");
  } catch (err) {
    throw new ApiError(400, err.message);
  }
  return { ok: true };
});
