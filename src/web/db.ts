import { createPool } from "../db/client";

const globalForPool = globalThis as unknown as { pool?: ReturnType<typeof createPool> };
export const db = () => (globalForPool.pool ??= createPool());
