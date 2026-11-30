import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type pg from "pg";
import { inTransaction } from "./client";

export async function migrate(pool: pg.Pool, dir = join(process.cwd(), "supabase/migrations")) {
  await pool.query(
    "create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())",
  );
  const applied: string[] = [];
  for (const file of readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    await inTransaction(pool, async (c) => {
      await c.query("select pg_advisory_xact_lock(724001)");
      const done = await c.query("select 1 from schema_migrations where name = $1", [file]);
      if (done.rowCount) return;
      await c.query(readFileSync(join(dir, file), "utf8"));
      await c.query("insert into schema_migrations (name) values ($1)", [file]);
      applied.push(file);
    });
  }
  return applied;
}
