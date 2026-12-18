// Sign-in: hashed passwords and a signed cookie.
// No session table needed - the cookie itself carries who you are, and a
// secret key proves nobody tampered with it. That suits Vercel perfectly.
import crypto from "node:crypto";
import { cookies } from "next/headers";
import { config, secret } from "./config.js";
import { queryOne, run } from "./db.js";
import { iso } from "./time.js";

export const COOKIE_NAME = "duenow_session";
const ROUNDS = 240000;

// ---------------------------------------------------------------- passwords
export function hashPassword(password, saltHex = crypto.randomBytes(16).toString("hex")) {
  const hash = crypto.pbkdf2Sync(password, Buffer.from(saltHex, "hex"), ROUNDS, 32, "sha256");
  return `pbkdf2_sha256$${ROUNDS}$${saltHex}$${hash.toString("hex")}`;
}

export function verifyPassword(password, stored) {
  try {
    const [algo, rounds, saltHex, wanted] = stored.split("$");
    if (algo !== "pbkdf2_sha256") return false;
    const hash = crypto.pbkdf2Sync(password, Buffer.from(saltHex, "hex"), parseInt(rounds, 10), 32, "sha256");
    return safeEqual(hash.toString("hex"), wanted);
  } catch {
    return false;
  }
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// ------------------------------------------------------------------ cookie
const sign = (text) => crypto.createHmac("sha256", secret("SESSION_SECRET")).update(text).digest("base64url");

export function makeSession(user) {
  const payload = {
    u: user.username,
    n: user.name || user.username,
    r: user.role,
    exp: Math.floor(Date.now() / 1000) + config.sessionHours * 3600,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${sign(body)}`;
}

// Returns { u, n, r } for a valid cookie value, or null.
export function readSession(token) {
  if (!token || !token.includes(".")) return null;
  const [body, signature] = token.split(".");
  if (!safeEqual(signature, sign(body))) return null;
  try {
    const data = JSON.parse(Buffer.from(body, "base64url").toString());
    return data.exp > Date.now() / 1000 ? data : null;
  } catch {
    return null;
  }
}

// Who is signed in? Use in API routes (pass the request)...
export function userFromRequest(request) {
  return readSession(request.cookies.get(COOKIE_NAME)?.value);
}

// ...and in server pages (reads the cookie automatically).
export async function userFromCookies() {
  const jar = await cookies();
  return readSession(jar.get(COOKIE_NAME)?.value);
}

// -------------------------------------------------------------------- users
export async function ensureDefaultUser() {
  const row = await queryOne("SELECT COUNT(*) AS c FROM users");
  if (row.c > 0) return;
  await run(
    "INSERT INTO users (username, name, role, password_hash, active, created_at) VALUES ($1,$2,$3,$4,1,$5)",
    [config.authUsername.toLowerCase(), "Administrator", "admin", hashPassword(config.authPassword), iso()]
  );
}

export async function authenticate(username, password) {
  // If the users table was emptied (to reset the password), recreate the admin now.
  await ensureDefaultUser();
  const user = await queryOne("SELECT * FROM users WHERE username = $1 AND active = 1", [
    String(username).trim().toLowerCase(),
  ]);
  if (!user || !verifyPassword(String(password), user.password_hash)) return null;
  await run("UPDATE users SET last_login = $1 WHERE id = $2", [iso(), user.id]);
  return user;
}
