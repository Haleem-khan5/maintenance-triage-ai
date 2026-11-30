import { run } from "./env";
import { createPool } from "../src/db/client";
import { ingest } from "../src/ingest/ingest";

// Usage: npm run ingest -- [data directory]   (default: DATA_DIR or ./data)
run(async () => {
  const dir = process.argv[2] ?? process.env.DATA_DIR ?? "data";
  const pool = createPool();
  try {
    console.log(`Loading ${dir}`);
    console.table(await ingest(pool, dir));
    console.log("Every data problem is listed in the app under Data problems (or: npm run data-report).");
  } finally {
    await pool.end();
  }
});
