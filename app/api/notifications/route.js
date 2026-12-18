// GET /api/notifications - the in-app alert list (the bell icon).
import { query, queryOne } from "@/lib/db";
import { numberParam, route } from "@/lib/http";

export const dynamic = "force-dynamic";

export const GET = route(async ({ request }) => {
  const limit = Math.min(200, numberParam(request, "limit", 50));
  const items = await query(
    `SELECT n.*, t.title AS task_title
     FROM notifications n
     LEFT JOIN occurrences o ON o.id = n.occurrence_id
     LEFT JOIN tasks t ON t.id = o.task_id
     WHERE n.channel = 'inapp'
     ORDER BY n.id DESC LIMIT $1`,
    [limit]
  );
  const unread = await queryOne("SELECT COUNT(*) AS c FROM notifications WHERE channel = 'inapp' AND read_at IS NULL");
  return { unread: unread.c, items };
});
