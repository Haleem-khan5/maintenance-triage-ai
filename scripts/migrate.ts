import { run } from "./env";
import { createPool } from "../src/db/client";
import { migrate } from "../src/db/migrate";

run(async () => {
  const pool = createPool();
  try {
    const applied = await migrate(pool);
    console.log(applied.length ? `Applied: ${applied.join(", ")}` : "Schema already up to date.");
  } finally {
    await pool.end();
  }
});
