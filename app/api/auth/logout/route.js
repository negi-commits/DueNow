// POST /api/auth/logout - forget the sign-in cookie.
import { COOKIE_NAME } from "@/lib/auth";
import { json, route } from "@/lib/http";

export const dynamic = "force-dynamic";

export const POST = route(
  async () => {
    const response = json({ ok: true });
    response.cookies.delete(COOKIE_NAME);
    return response;
  },
  { open: true }
);
