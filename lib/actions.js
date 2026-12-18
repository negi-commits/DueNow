// Signed links for the Done / Pending / Later buttons inside a notification.
// A notification passes through the browser vendor's servers, so it must never carry your
// password. Instead each button gets a token that allows ONE action on ONE
// task - nothing else.
import crypto from "node:crypto";
import { baseUrl, secret } from "./config.js";
import { getSetting } from "./db.js";

export const ALLOWED_ACTIONS = ["done", "pending", "later", "start", "block", "view"];

export function makeToken(occurrenceId, action) {
  return crypto
    .createHmac("sha256", secret("ACTION_SECRET"))
    .update(`${action}:${occurrenceId}`)
    .digest("hex")
    .slice(0, 24);
}

export function verifyToken(occurrenceId, action, token) {
  if (!ALLOWED_ACTIONS.includes(action)) return false;
  const wanted = Buffer.from(makeToken(occurrenceId, action));
  const given = Buffer.from(String(token || ""));
  return wanted.length === given.length && crypto.timingSafeEqual(wanted, given);
}

// Relative links. The notification belongs to this same website, so no domain is needed.
export function actionPath(occurrenceId, action) {
  return `/a/${action}/${occurrenceId}?t=${makeToken(occurrenceId, action)}`;
}

// The page that opens when you tap the notification itself.
export function viewPath(occurrenceId) {
  return `/m/${occurrenceId}?t=${makeToken(occurrenceId, "view")}`;
}

// "localhost" means nothing to a phone, so we never use it as the public address.
const LOCAL = ["localhost", "127.0.0.1", "0.0.0.0", "::1", "[::1]"];

export function isReachable(base) {
  const host = (base || "").split("//").pop().split("/")[0].split(":")[0].toLowerCase();
  return Boolean(host) && !LOCAL.includes(host);
}

// The address the buttons will use: the Settings value, else the env value.
export async function effectiveBase() {
  const stored = (await getSetting("public_base_url", "")).trim().replace(/\/+$/, "");
  const chosen = stored || baseUrl();
  const source = stored ? "settings" : chosen ? "environment" : "none";
  return isReachable(chosen) ? { base: chosen, source } : { base: "", source: chosen ? "local" : source };
}
