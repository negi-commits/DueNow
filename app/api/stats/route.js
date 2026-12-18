// GET /api/stats - the numbers for the cards and charts.
import { getStats } from "@/lib/board";
import { route } from "@/lib/http";

export const dynamic = "force-dynamic";

export const GET = route(() => getStats());
