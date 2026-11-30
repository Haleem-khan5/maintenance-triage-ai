import { config } from "dotenv";
import { IngestError } from "../src/ingest/errors";
import { PipelineError } from "../src/services/errors";

config({ path: [".env.local", ".env"], quiet: true });

/** Turns expected failures into a readable message and a non-zero exit code. */
export function explain(err: unknown): string {
  if (err instanceof IngestError) return `Input problem. Nothing was changed.\n\n${err.message}`;
  if (err instanceof PipelineError) return err.message;
  const code = (err as { code?: string }).code;
  const message = (err as Error).message ?? String(err);
  if (code === "ECONNREFUSED" || code === "ENOTFOUND" || code === "ETIMEDOUT") {
    return `Cannot reach the database (${message}). Check DATABASE_URL, or start the local one: npm run db:local`;
  }
  if (code === "28P01") return "The database rejected the username or password in DATABASE_URL.";
  if (code === "3D000") return `That database does not exist: ${message}`;
  if (code === "42P01") return `A table is missing (${message}). Run: npm run db:migrate`;
  if (code?.startsWith("23")) return `The data broke a database constraint, so nothing was changed: ${message}`;
  return (err as Error).stack ?? message;
}

export async function run(task: () => Promise<void>) {
  try {
    await task();
  } catch (err) {
    console.error(`\n${explain(err)}\n`);
    process.exitCode = 1;
  }
}
