// GET /api/occurrences/123 - one task with its history and alert log.
import { getOccurrence } from "@/lib/board";
import { query } from "@/lib/db";
import { decorate } from "@/lib/engine";
import { ApiError, route } from "@/lib/http";

export const dynamic = "force-dynamic";

export const GET = route(async ({ params }) => {
  const id = parseInt(params.id, 10);
  const row = await getOccurrence(id);
  if (!row) throw new ApiError(404, "Task not found");

  const out = decorate([row])[0];
  out.history = await query(
    "SELECT action, detail, actor, at FROM activity WHERE occurrence_id = $1 ORDER BY id DESC LIMIT 50",
    [id]
  );
  out.alerts = await query(
    "SELECT stage, urgency, channel, ok, detail, sent_at FROM notifications WHERE occurrence_id = $1 ORDER BY id DESC",
    [id]
  );
  return out;
});
