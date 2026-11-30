// Answers one question before you push or deploy: what is still missing?
// Usage: npm run deploy:check   (reads .env; changes nothing)
import { run } from "./env";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createPool } from "../src/db/client";
import { databaseHealth, expectedMigrations } from "../src/services/health";

type Check = { area: string; ok: boolean; label: string; fix: string };
const checks: Check[] = [];
const check = (area: string, ok: boolean, label: string, fix: string) => checks.push({ area, ok, label, fix });

const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" });

function repositoryChecks() {
  const tracked = git("ls-files").split("\n");
  const privateFiles = tracked.filter((f) => /^\.env($|\.local)|^data\/(?!\.gitkeep)|^out\//.test(f));
  check(
    "Repository",
    !privateFiles.length,
    "No private files are tracked",
    `git rm --cached ${privateFiles.join(" ")}`,
  );
  check("Repository", git("status", "--porcelain").trim() === "", "Everything is committed", "Commit your changes.");
}

async function databaseChecks() {
  const url = process.env.DATABASE_URL ?? "";
  const hosted = Boolean(url) && !/@(127\.0\.0\.1|localhost)[:/]/.test(url);
  check("Database", hosted, "DATABASE_URL points to a hosted database", "Put the Supabase string in .env.");
  if (!hosted) return;

  const pool = createPool(url);
  try {
    const health = await databaseHealth(pool);
    check("Database", health.database === "ok", "Database is reachable and has tables", "npm run db:migrate");
    if (health.database !== "ok") return;
    check("Database", health.migrations === expectedMigrations(), "All migrations are applied", "npm run db:migrate");
    const triaged = health.triaged > 0 && health.triaged === health.requests;
    check("Database", triaged, `Every request is triaged (${health.triaged}/${health.requests})`, "npm run pipeline");
    const synthetic = await pool.query("select 1 from associations where code ~ '^(DEMO|SAMP)' limit 1");
    check("Database", !synthetic.rowCount, "Holds no synthetic data", "Use a database that only has the real files.");
  } finally {
    await pool.end();
  }
}

function submissionChecks() {
  const hasOutput = existsSync("triage_output.csv");
  check("Submission", hasOutput, "triage_output.csv exists (from the real files)", "npm run pipeline");
  const aiUse = readFileSync("AI_USE.md", "utf8");
  const reviewed = !aiUse.includes("**Draft.") && !aiUse.includes("_To be filled in by the author");
  check(
    "Submission",
    reviewed,
    "AI_USE.md has your own corrections",
    "Fill in your section and remove the draft note.",
  );
  const readme = readFileSync("README.md", "utf8");
  check("Submission", /Live app: https:\/\//.test(readme), "README has the live app link", "Add the Vercel URL.");
}

run(async () => {
  repositoryChecks();
  await databaseChecks();
  submissionChecks();

  let area = "";
  for (const c of checks) {
    if (c.area !== area) console.log(`\n${(area = c.area)}`);
    console.log(`  ${c.ok ? "ok     " : "MISSING"}  ${c.label}${c.ok ? "" : `\n           -> ${c.fix}`}`);
  }
  console.log("\nSet in Vercel (cannot be checked from here): DATABASE_URL, APP_USER, APP_PASSWORD.");
  const open = checks.filter((c) => !c.ok).length;
  console.log(open ? `${open} item(s) still open.` : "All automatic checks passed.");
  process.exitCode = open ? 1 : 0;
});
