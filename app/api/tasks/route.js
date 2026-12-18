// GET /api/tasks        list all recurring tasks
// POST /api/tasks       add a new one
import { route } from "@/lib/http";
import { createTask, listTasks } from "@/lib/tasks";

export const dynamic = "force-dynamic";

export const GET = route(() => listTasks());

export const POST = route(async ({ request, user }) => {
  const body = await request.json().catch(() => ({}));
  return createTask(body, user.n || user.u);
});
