// POST /api/auth/login  { username, password }
import { authenticate, COOKIE_NAME, makeSession } from "@/lib/auth";
import { config } from "@/lib/config";
import { ApiError, json, route } from "@/lib/http";

export const dynamic = "force-dynamic";

export const POST = route(
  async ({ request }) => {
    const body = await request.json().catch(() => ({}));
    const user = await authenticate(body.username ?? "", body.password ?? "");
    // One message for both mistakes, so nobody can discover which usernames exist.
    if (!user) throw new ApiError(401, "Incorrect username or password");

    const response = json({ ok: true, user: { username: user.username, name: user.name, role: user.role } });
    response.cookies.set(COOKIE_NAME, makeSession(user), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: config.sessionHours * 3600,
      path: "/",
    });
    return response;
  },
  { open: true }
);
