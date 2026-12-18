// GET /api/health - is the app alive? Open to everyone (no sign-in needed).
import { config } from "@/lib/config";
import { queryOne } from "@/lib/db";
import { route } from "@/lib/http";
import { iso } from "@/lib/time";

export const dynamic = "force-dynamic";

export const GET = route(
  async () => {
    const counts = await queryOne(
      "SELECT (SELECT COUNT(*) FROM tasks WHERE active = 1) AS tasks, (SELECT COUNT(*) FROM occurrences) AS occurrences"
    );
    return {
      status: "ok",
      app: config.appName,
      org: config.orgName,
      brand_line: config.brandLine,
      tz: config.tz,
      server_time: iso(),
      ...counts,
    };
  },
  { open: true }
);
