// All settings live here. Every one can be changed with an environment variable,
// so you never edit code to reconfigure the app.

const text = (name, fallback = "") => (process.env[name] ?? fallback).toString().trim();

const number = (name, fallback) => {
  const n = parseInt(process.env[name] ?? "", 10);
  return Number.isNaN(n) ? fallback : n;
};

const list = (name, fallback) =>
  text(name, fallback)
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

// Tidy up the database URL: people often paste it with quotes or a "psql " prefix.
function cleanDatabaseUrl(raw) {
  let url = raw.trim();
  if (url.toLowerCase().startsWith("psql ")) url = url.slice(5).trim();
  url = url.replace(/^["']|["']$/g, "").trim();
  if (url.startsWith("postgres://")) url = "postgresql://" + url.slice("postgres://".length);
  return url;
}

export const config = {
  appName: text("APP_NAME", "DueNow"),
  orgName: text("ORG_NAME", "Thirty Six Toyota · Dealer GR110"),
  brandLine: text("BRAND_LINE", "Thirty Six Toyota · Dealer GR110"),
  outlets: list("OUTLETS", "FA01A,PW01A,DL09A,LX01A,HX01A"),

  // Every deadline is calculated in this time zone.
  tz: text("TZ_NAME", "Asia/Kolkata"),

  databaseUrl: cleanDatabaseUrl(text("DATABASE_URL")),

  // First login account (created once, when the users table is empty).
  authUsername: text("AUTH_USERNAME", "admin"),
  authPassword: text("AUTH_PASSWORD", "change-me-now"),
  sessionHours: number("SESSION_HOURS", 12),

  // Your site address (used for links in webhooks). Blank is fine on Vercel (it is detected).
  publicBaseUrl: text("PUBLIC_BASE_URL").replace(/\/+$/, ""),

  // Browser push notifications (Web Push / VAPID). Make the keys with:
  //   npx web-push generate-vapid-keys
  vapidPublicKey: text("VAPID_PUBLIC_KEY"),
  vapidPrivateKey: text("VAPID_PRIVATE_KEY"),
  // Any contact address, e.g. mailto:you@example.com (push services may use it to reach you).
  vapidSubject: text("VAPID_SUBJECT", "mailto:admin@example.com"),
  webhookUrl: text("WEBHOOK_URL"),

  // Alert schedule: minutes before the deadline, then repeats once overdue.
  leadTimes: list("LEAD_TIMES", "240,60,15").map((x) => parseInt(x, 10)).filter((x) => !Number.isNaN(x)),
  overdueRepeatMinutes: number("OVERDUE_REPEAT_MINUTES", 120),
  maxOverdueRepeats: number("MAX_OVERDUE_REPEATS", 8),
  maxAlertsPerTick: number("MAX_ALERTS_PER_TICK", 40),

  // How many days ahead to create dated tasks.
  horizonDays: number("HORIZON_DAYS", 21),
};

const isProduction = process.env.NODE_ENV === "production";

// Secrets are read on demand so that a missing one gives a clear message.
export function secret(name) {
  const value = text(name);
  if (value) return value;
  if (isProduction) {
    throw new Error(`Missing environment variable ${name}. Add it in Vercel -> Settings -> Environment Variables.`);
  }
  return `dev-only-${name.toLowerCase()}-do-not-use-in-production`;
}

export function cronSecret() {
  return text("CRON_SECRET");
}

// The address a phone can open to reach this site.
export function baseUrl() {
  if (config.publicBaseUrl) return config.publicBaseUrl;
  // Vercel sets this automatically (e.g. my-app.vercel.app).
  const vercel = text("VERCEL_PROJECT_PRODUCTION_URL");
  return vercel ? `https://${vercel}` : "";
}
