/** Is the deployment able to serve? Reports counts only: no data and no connection details. */
import { readdirSync } from "node:fs";
import { join } from "node:path";
import type { Db } from "../db/types";

export type Health = { database: "ok" | "unreachable"; migrations: number; requests: number; triaged: number };

export async function databaseHealth(db: Db): Promise<Health> {
  try {
    const { rows } = await db.query(
      `select (select count(*)::int from schema_migrations) as migrations,
              (select count(*)::int from requests) as requests,
              (select count(*)::int from request_triage) as triaged`,
    );
    return { database: "ok", ...rows[0] };
  } catch (err) {
    console.error("health check failed:", (err as Error).message);
    return { database: "unreachable", migrations: 0, requests: 0, triaged: 0 };
  }
}

/** For command-line checks only: how many migrations this copy of the code expects. */
export const expectedMigrations = (root = process.cwd()) =>
  readdirSync(join(root, "supabase/migrations")).filter((file) => file.endsWith(".sql")).length;
