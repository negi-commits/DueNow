// GET /api/board?scope=today|week|month|overdue|open&owner=&q=
import { getBoard } from "@/lib/board";
import { route } from "@/lib/http";

export const dynamic = "force-dynamic";

const SCOPES = ["today", "week", "month", "overdue", "open", "all"];

export const GET = route(async ({ request }) => {
  const url = new URL(request.url).searchParams;
  const scope = SCOPES.includes(url.get("scope")) ? url.get("scope") : "today";
  return getBoard({
    scope,
    owner: url.get("owner") || "",
    outlet: url.get("outlet") || "",
    category: url.get("category") || "",
    status: url.get("status") || "",
    q: url.get("q") || "",
  });
});
