// POST /api/occurrences/123/status  { status: "done" | "pending" | "in_progress" | ..., note?, progress? }
import { route } from "@/lib/http";
import { setStatus } from "@/lib/occurrences";

export const dynamic = "force-dynamic";

export const POST = route(async ({ request, params, user }) => {
  const body = await request.json().catch(() => ({}));
  return setStatus(parseInt(params.id, 10), {
    status: body.status,
    progress: body.progress,
    note: body.note,
    actor: user.n || user.u,
  });
});
