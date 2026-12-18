// GET or POST /api/cron/scan?secret=YOUR_CRON_SECRET
// The deadline scanner. Point cron-job.org at this URL every 5 minutes.
// (Vercel's own free cron only runs once a day, which is too slow for deadlines.)
import { cronSecret } from "@/lib/config";
import { ApiError, route } from "@/lib/http";
import { maybeDigest, scan } from "@/lib/scheduler";

export const dynamic = "force-dynamic";
export const maxDuration = 60; // seconds - plenty of time to send many alerts

async function handle({ request }) {
  const wanted = cronSecret();
  if (wanted) {
    const url = new URL(request.url).searchParams;
    const given =
      url.get("secret") || url.get("key") || (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (given !== wanted) throw new ApiError(401, "Wrong cron secret");
  }
  const result = await scan();
  try {
    result.digest = await maybeDigest();
  } catch (err) {
    result.digest_error = String(err.message || err).slice(0, 200);
  }
  return result;
}

export const GET = route(handle, { open: true });
export const POST = route(handle, { open: true });
