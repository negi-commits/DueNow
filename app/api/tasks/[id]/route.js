// PUT /api/tasks/5            change a task
// DELETE /api/tasks/5         hide it   (add ?hard=1 to remove it for good)
import { route } from "@/lib/http";
import { deleteTask, updateTask } from "@/lib/tasks";

export const dynamic = "force-dynamic";

export const PUT = route(async ({ request, params, user }) => {
  const body = await request.json().catch(() => ({}));
  return updateTask(parseInt(params.id, 10), body, user.n || user.u);
});

export const DELETE = route(async ({ request, params, user }) => {
  const hard = new URL(request.url).searchParams.get("hard") === "1";
  return deleteTask(parseInt(params.id, 10), hard, user.n || user.u);
});
