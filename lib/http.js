// Small helpers so every API route stays short and readable.
import { NextResponse } from "next/server";
import { ensureReady } from "./bootstrap.js";
import { userFromRequest } from "./auth.js";

// Throw this anywhere to send an error back to the browser.
export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const json = (data, status = 200) => NextResponse.json(data, { status });

// Wrap an API route:
//   export const GET = route(async ({ request, params, user }) => { ... return data; });
// It checks the user is signed in (unless open: true), prepares the database,
// and turns any error into a clean JSON response.
export function route(handler, { open = false } = {}) {
  return async (request, context) => {
    try {
      // Check sign-in first, so strangers never cause any database work.
      const user = userFromRequest(request);
      if (!open && !user) throw new ApiError(401, "Sign in required");
      await ensureReady();
      const params = context?.params ? await context.params : {};
      const result = await handler({ request, params, user });
      return result instanceof Response ? result : json(result);
    } catch (err) {
      if (err instanceof ApiError) return json({ detail: err.message }, err.status);
      console.error(err);
      return json({ detail: "Something went wrong on the server. Check the Vercel logs." }, 500);
    }
  };
}

// Read a number from the URL, e.g. ?limit=20
export function numberParam(request, name, fallback) {
  const n = parseInt(new URL(request.url).searchParams.get(name) ?? "", 10);
  return Number.isNaN(n) ? fallback : n;
}
