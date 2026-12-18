// First-run setup. Call `await ensureReady()` at the top of any API route that
// touches the database. It creates the tables, adds the first user and the
// starter tasks, and fills in upcoming dates - once per server instance.
import { ensureDefaultUser } from "./auth.js";
import { run } from "./db.js";
import { materialise } from "./materialise.js";
import { SCHEMA_SQL } from "./schema.js";
import { seedIfEmpty } from "./seed.js";

export async function ensureReady() {
  if (!globalThis.__duenowReady) {
    globalThis.__duenowReady = (async () => {
      await run(SCHEMA_SQL);
      await seedIfEmpty();
      await ensureDefaultUser();
      await materialise();
    })().catch((err) => {
      globalThis.__duenowReady = null; // try again on the next request
      throw err;
    });
  }
  return globalThis.__duenowReady;
}
