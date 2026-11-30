import { defineConfig } from "vitest/config";
// Database tests share one database, so test files run one at a time.
export default defineConfig({ test: { include: ["tests/**/*.test.ts"], fileParallelism: false } });
