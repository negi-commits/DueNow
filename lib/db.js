// Database access (Supabase Postgres). Small helpers so the rest of the code
// can just write:  const rows = await query("SELECT ... WHERE id = $1", [id]);
import pg from "pg";
import { config } from "./config.js";

// Postgres returns big numbers (COUNT, ids) as strings. Turn them into numbers.
pg.types.setTypeParser(20, (v) => parseInt(v, 10));
pg.types.setTypeParser(1700, (v) => parseFloat(v));

function getPool() {
  // Reuse one pool between requests on the same server instance.
  if (!globalThis.__duenowPool) {
    if (!config.databaseUrl) {
      throw new Error("DATABASE_URL is not set. Add your Supabase connection string to the environment variables.");
    }
    // Supabase's pooler certificate is not in Node's default trust list, so we
    // drop "sslmode" from the URL and turn on SSL ourselves.
    const url = new URL(config.databaseUrl);
    url.searchParams.delete("sslmode");
    globalThis.__duenowPool = new pg.Pool({
      connectionString: url.toString(),
      ssl: { rejectUnauthorized: false },
      max: 3,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 8000,
    });
  }
  return globalThis.__duenowPool;
}

// Run a SELECT and get back an array of rows.
export async function query(sql, params = []) {
  const result = await getPool().query(sql, params);
  return result.rows;
}

// Run a SELECT and get back the first row (or null).
export async function queryOne(sql, params = []) {
  const rows = await query(sql, params);
  return rows[0] ?? null;
}

// Run an INSERT / UPDATE / DELETE. Returns how many rows changed.
export async function run(sql, params = []) {
  const result = await getPool().query(sql, params);
  return result.rowCount ?? 0;
}

// INSERT ... and get the new row's id back.
export async function insertId(sql, params = []) {
  const rows = await query(`${sql} RETURNING id`, params);
  return rows[0].id;
}

// ---- small key/value store (the "settings" table) ----
export async function getSetting(key, fallback = "") {
  const row = await queryOne("SELECT value FROM settings WHERE key = $1", [key]);
  return row ? row.value : fallback;
}

export async function setSetting(key, value) {
  await run(
    "INSERT INTO settings (key, value) VALUES ($1, $2) " +
      "ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value",
    [key, String(value)]
  );
}
