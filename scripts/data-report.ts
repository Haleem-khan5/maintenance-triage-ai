import { run } from "./env";
import { writeFileSync } from "node:fs";
import { createPool } from "../src/db/client";

// Writes the data-problem log from the last ingestion to a Markdown table.
run(async () => {
  const out = process.argv[2] ?? "docs/data_problems.md";
  const pool = createPool();
  try {
    const { rows } = await pool.query("select * from data_issues order by source_file, source_row, field");
    const cell = (v: unknown) => String(v).replace(/\|/g, "\\|").replace(/\s+/g, " ");
    writeFileSync(
      out,
      [
        `# Data problems found (${rows.length})`,
        "",
        "Row 0 means the whole file. Row numbers count the header as row 1.",
        "",
        "| File | Row | Field | Raw value | Problem | What we did |",
        "|---|---|---|---|---|---|",
        ...rows.map(
          (r) =>
            `| ${[r.source_file, r.source_row, r.field, r.raw_value, r.problem, r.resolution].map(cell).join(" | ")} |`,
        ),
      ].join("\n") + "\n",
    );
    console.log(`Wrote ${out} (${rows.length} problems)`);
  } finally {
    await pool.end();
  }
});
