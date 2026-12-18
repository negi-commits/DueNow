// POST /api/scheduler/run - scan now. The open dashboard calls this every minute,
// so alerts also go out while someone is looking at the board.
import { route } from "@/lib/http";
import { maybeDigest, scan } from "@/lib/scheduler";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const POST = route(async () => {
  const result = await scan();
  result.digest = await maybeDigest().catch(() => null);
  return result;
});
