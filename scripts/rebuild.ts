import { run } from "./env";
import { writeFileSync } from "node:fs";
import { createPool } from "../src/db/client";
import { rebuild } from "../src/services/triage-pipeline";
import { toCsv } from "../src/domain/triage/csv";

// Applies the current rules to the readings already saved, without calling OpenAI.
// Usage: npm run rebuild -- [output.csv]
run(async () => {
  const pool = createPool();
  try {
    const result = await rebuild(pool);
    const out = process.argv[2] ?? process.env.OUTPUT_CSV;
    if (out) writeFileSync(out, toCsv(result.rows));
    console.log(
      `${result.rows.length} requests -> ${result.workItems.length} work items from saved readings. No model was called.${out ? ` Wrote ${out}` : ""}`,
    );
  } finally {
    await pool.end();
  }
});
