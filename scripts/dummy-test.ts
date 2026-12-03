// Triages the made-up month in fixtures/dummy_month and compares it with the expected answers.
// By default never calls a model. Two runs: keyword rules alone, then hand-written readings standing in for the model,
// which tests the loader and business rules on the assumption that every message was read correctly.
// With --model, one run with the real model (OPENAI_API_KEY). Answers are saved in out/, so a rerun is free.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parse } from "csv-parse/sync";
import type pg from "pg";
import { createPool } from "../src/db/client";
import { migrate } from "../src/db/migrate";
import { loadRequests } from "../src/db/requests";
import { toCsv } from "../src/domain/triage/csv";
import type { RequestDecision } from "../src/domain/triage/types";
import { ingest } from "../src/ingest/ingest";
import { withoutInstructions } from "../src/reading/keywords";
import { triage } from "../src/services/triage-pipeline";
import { run } from "./env";

const URL_DUMMY = "postgres://postgres@127.0.0.1:54329/hoa_dummy";
const DIR = "fixtures/dummy_month";
const SAVED = "out/dummy_model_answers.json";

type Expected = Record<string, string>;
const read = <T>(path: string) => parse(readFileSync(path), { columns: true }) as T;

function compare(rows: RequestDecision[], expected: Expected[]) {
  const byId = new Map(rows.map((r) => [r.requestId, r]));
  const misses: string[] = [];
  let checked = 0;
  const check = (id: string, field: string, want: string, got: string, ok: boolean) => {
    if (want === "*") return;
    checked++;
    if (!ok) misses.push(`${id} ${field}: expected ${want}, got ${got}`);
  };
  const oneOf = (want: string, got: string) => want.split("|").includes(got);

  for (const e of expected) {
    const id = e.request_id!;
    const r = byId.get(id);
    if (!r) {
      misses.push(`${id}: no output row`);
      continue;
    }
    check(id, "type", e.request_type!, r.requestType, oneOf(e.request_type!, r.requestType));
    check(id, "urgency", e.urgency!, r.urgency, oneOf(e.urgency!, r.urgency));
    check(id, "responsibility", e.responsibility!, r.responsibility, oneOf(e.responsibility!, r.responsibility));
    check(id, "approval", e.approval_path!, r.approvalPath, oneOf(e.approval_path!, r.approvalPath));
    const [type, target] = e.link!.split(":");
    const item = r.workItemId ?? "none";
    const linked = oneOf(type!, r.linkType) && (!target || item === `WI-${target}`);
    check(id, "link", e.link!, `${r.linkType}:${item}`, linked);
    const vendor = r.vendor.toLowerCase().replace(/\s/g, "");
    const want = e.vendor === "none" ? "noeligiblevendor" : e.vendor!;
    check(id, "vendor", e.vendor!, r.vendor, vendor.startsWith(want));
  }
  return { checked, misses };
}

type Answer = { input_hash: string; model: string; output: unknown };

async function restoreAnswers(pool: pg.Pool) {
  if (!existsSync(SAVED)) return;
  for (const a of JSON.parse(readFileSync(SAVED, "utf8")) as Answer[]) {
    await pool.query("insert into llm_cache (input_hash, model, output) values ($1, $2, $3)", [
      a.input_hash,
      a.model,
      JSON.stringify(a.output),
    ]);
  }
}

async function saveAnswers(pool: pg.Pool) {
  const { rows } = await pool.query<Answer>("select input_hash, model, output from llm_cache order by input_hash");
  writeFileSync(SAVED, JSON.stringify(rows, null, 2));
}

run(async () => {
  const useModel = process.argv.includes("--model");
  const apiKey = process.env.OPENAI_API_KEY;
  if (useModel && !apiKey) throw new Error("--model needs OPENAI_API_KEY in .env");
  const modes = useModel ? (["model"] as const) : (["keywords", "stand-in"] as const);
  const pool = createPool(URL_DUMMY);
  const expected = read<Expected[]>(`${DIR}/expected.csv`);
  const readings = JSON.parse(readFileSync(`${DIR}/stand_in_readings.json`, "utf8")) as Record<string, unknown>;
  mkdirSync("out", { recursive: true });
  try {
    // The last run is left in the database, so the app can show it.
    for (const mode of modes) {
      await pool.query("drop schema public cascade; create schema public");
      await migrate(pool);
      await ingest(pool, `${DIR}/data`);
      const byText = new Map((await loadRequests(pool)).map((r) => [withoutInstructions(r.message), readings[r.id]]));
      const client = mode === "keywords" ? null : async (text: string) => JSON.stringify(byText.get(text));
      if (mode === "model") await restoreAnswers(pool);
      const result = await triage(
        pool,
        mode === "model" ? { apiKey, model: process.env.OPENAI_MODEL || undefined } : { client, model: "stand-in" },
      );
      if (mode === "model") await saveAnswers(pool);
      writeFileSync(`out/dummy_${mode}.csv`, toCsv(result.rows));
      for (const [error, count] of result.failures) console.warn(`   WARNING (${count}): ${error}`);
      const { checked, misses } = compare(result.rows, expected);
      const flagged = result.rows.filter((r) => r.needsHumanReview);
      console.log(
        `\n== ${mode}: ${result.rows.length} requests, ${result.workItems.length} work items, ` +
          `${flagged.length} flagged, ${result.fallbacks} read by keywords`,
      );
      console.log(`   ${checked - misses.length} of ${checked} expected answers matched`);
      for (const miss of misses) {
        const id = miss.slice(0, 4);
        console.log(`   - ${miss}${flagged.some((r) => r.requestId === id) ? "  [flagged]" : "  [NOT flagged]"}`);
      }
    }
  } finally {
    await pool.end();
  }
});
