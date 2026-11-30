import { run } from "./env";
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { createPool } from "../src/db/client";
import { toCsv } from "../src/domain/triage/csv";
import { triage } from "../src/services/triage-pipeline";

// Usage: npm run triage -- [output.csv]
run(async () => {
  const out = process.argv[2] ?? process.env.OUTPUT_CSV ?? "triage_output.csv";
  const pool = createPool();
  try {
    const result = await triage(pool, {
      apiKey: process.env.OPENAI_API_KEY || undefined,
      model: process.env.OPENAI_MODEL || undefined,
    });
    mkdirSync(dirname(out), { recursive: true });
    // Written beside the target and renamed, so a failure never leaves half a file.
    writeFileSync(`${out}.tmp`, toCsv(result.rows));
    renameSync(`${out}.tmp`, out);
    console.log(
      `${result.rows.length} requests -> ${result.workItems.length} work items; ${result.rows.filter((r) => r.needsHumanReview).length} rows need a person. All rule checks passed.`,
    );
    console.log(`Wrote ${out}`);
    if (!result.modelUsed) console.log("No OPENAI_API_KEY: keyword rules only, so every row is flagged for review.");
    else
      console.log(
        `Model: ${result.modelUsed}; ${result.fallbacks} of ${result.rows.length} fell back to keyword rules.`,
      );
    for (const [error, count] of result.failures) console.warn(`  WARNING (${count} request(s)): ${error}`);
  } finally {
    await pool.end();
  }
});
