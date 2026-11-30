// Exit code 0 when the local demo database already holds triaged data.
import { createPool } from "../src/db/client";

const pool = createPool();
try {
  const { rows } = await pool.query("select count(*)::int n from request_triage");
  process.exitCode = rows[0].n > 0 ? 0 : 1;
} catch {
  process.exitCode = 1;
} finally {
  await pool.end();
}
