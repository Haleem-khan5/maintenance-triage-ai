import pg from "pg";

// DATE columns stay as 'YYYY-MM-DD' strings: no timezone shifting of insurance dates.
pg.types.setTypeParser(1082, (v) => v);
// BIGINT cents fit comfortably in a JS number.
pg.types.setTypeParser(20, (v) => Number(v));

export function createPool(url = process.env.DATABASE_URL): pg.Pool {
  if (!url) throw new Error("DATABASE_URL is not set (see .env.example)");
  const local = /@(127\.0\.0\.1|localhost)[:/]/.test(url);
  const ca = process.env.DATABASE_CA_CERT;
  return new pg.Pool({
    connectionString: url,
    // Small on purpose: every serverless instance opens its own pool against the shared pooler.
    max: 3,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
    // Supabase uses its own CA. Provide DATABASE_CA_CERT to verify the server certificate.
    ssl: local ? undefined : ca ? { ca, rejectUnauthorized: true } : { rejectUnauthorized: false },
  });
}

export async function inTransaction<T>(pool: pg.Pool, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const out = await fn(client);
    await client.query("commit");
    return out;
  } catch (err) {
    await client.query("rollback");
    throw err;
  } finally {
    client.release();
  }
}
