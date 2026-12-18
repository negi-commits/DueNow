// POST /api/notifications/read - mark every alert as read.
import { run } from "@/lib/db";
import { route } from "@/lib/http";
import { iso } from "@/lib/time";

export const dynamic = "force-dynamic";

export const POST = route(async () => {
  await run("UPDATE notifications SET read_at = $1 WHERE channel = 'inapp' AND read_at IS NULL", [iso()]);
  return { ok: true };
});
