import { run } from "./env";
import { createPool } from "../src/db/client";
import { migrate } from "../src/db/migrate";

// Wipes a LOCAL database. Refuses anything that is not on this machine.
run(async () => {
  const url = process.env.DATABASE_URL ?? "";
  const host = URL.canParse(url) ? new URL(url).hostname : "";
  if (!["127.0.0.1", "localhost"].includes(host)) throw new Error("db:reset only works on a local database.");
  if (!process.argv.includes("--yes"))
    throw new Error("This deletes everything, including the manager action log. Run: npm run db:reset -- --yes");
  const pool = createPool(url);
  try {
    await pool.query("drop schema public cascade; create schema public");
    await migrate(pool);
    console.log("Local database wiped and migrated.");
  } finally {
    await pool.end();
  }
});
