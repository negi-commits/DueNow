// GET /api/auth/me - who is signed in?
import { route } from "@/lib/http";

export const dynamic = "force-dynamic";

export const GET = route(async ({ user }) => ({ username: user.u, name: user.n, role: user.r }));
