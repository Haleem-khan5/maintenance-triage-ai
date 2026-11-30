/** Validated model output, so a repeated run does not pay for the same reading twice. */
import type { Extraction } from "../domain/extraction";
import type { Db } from "./types";

export const llmCache = (db: Db, model: string) => ({
  async get(key: string) {
    return (await db.query("select output from llm_cache where input_hash = $1", [key])).rows[0]?.output;
  },
  async set(key: string, value: Extraction) {
    await db.query("insert into llm_cache (input_hash, model, output) values ($1,$2,$3) on conflict do nothing", [
      key,
      model,
      value,
    ]);
  },
});
