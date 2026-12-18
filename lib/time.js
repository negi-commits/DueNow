// Time helpers. Everything is calculated in the business time zone (TZ_NAME),
// and stored as text like "2026-12-18T09:30:00+05:30" so it sorts correctly.
import { config } from "./config.js";

const formatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: config.tz,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

const pad = (n, size = 2) => String(n).padStart(size, "0");

// Wall-clock parts of an instant, as seen in the business time zone.
function partsOf(date) {
  const out = {};
  for (const p of formatter.formatToParts(date)) out[p.type] = parseInt(p.value, 10);
  return out;
}

// How many minutes the business time zone is ahead of UTC at this instant.
function offsetMinutes(date) {
  const p = partsOf(date);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60000);
}

function offsetText(minutes) {
  const sign = minutes < 0 ? "-" : "+";
  const abs = Math.abs(minutes);
  return `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

// "2026-12-18T09:30:00+05:30" for any instant (default: right now).
export function iso(date = new Date()) {
  const p = partsOf(date);
  return (
    `${pad(p.year, 4)}-${pad(p.month)}-${pad(p.day)}T` +
    `${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}${offsetText(offsetMinutes(date))}`
  );
}

// "2026-12-18" - today's date in the business time zone.
export function today(date = new Date()) {
  return iso(date).slice(0, 10);
}

// Combine a date ("2026-12-18") and a time ("09:30") into a full timestamp.
export function combine(day, hhmm, fallback = "09:00") {
  const [h, m] = parseHHMM(hhmm, fallback);
  const [y, mo, d] = day.split("-").map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, m);
  // Find the zone offset that applies on that date, then shift back to UTC.
  const off = offsetMinutes(new Date(guess - offsetMinutes(new Date(guess)) * 60000));
  return iso(new Date(guess - off * 60000));
}

export function parseHHMM(value, fallback = "09:00") {
  const read = (v) => {
    const [h, m = "0"] = String(v).trim().replace(".", ":").split(":");
    const hh = parseInt(h, 10);
    const mm = parseInt(m, 10);
    return Number.isNaN(hh) || Number.isNaN(mm) ? null : [hh, mm];
  };
  return (value && read(value)) || read(fallback);
}

// Date arithmetic on plain "YYYY-MM-DD" strings (no time zone surprises).
export function addDays(day, n) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export function daysBetween(a, b) {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
}

// Monday = 0 ... Sunday = 6 (same numbering the task sheet uses).
export function weekdayOf(day) {
  return (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
}

export function addMinutes(isoText, minutes) {
  return iso(new Date(new Date(isoText).getTime() + minutes * 60000));
}
