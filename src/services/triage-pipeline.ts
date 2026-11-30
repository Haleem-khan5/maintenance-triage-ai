/** The pipeline: read each message, then decide and save everything together. */
import type pg from "pg";
import { inTransaction } from "../db/client";
import { llmCache } from "../db/llm-cache";
import { loadRequests } from "../db/requests";
import type { Analysis } from "../domain/extraction";
import { MAX_MESSAGE_CHARS } from "../domain/taxonomy";
import type { RequestInput } from "../domain/triage/types";
import { withoutInstructions } from "../reading/keywords";
import { extractWithModel, openAiClient, type LlmResult, type ModelClient } from "../reading/model-client";
import { reconcile } from "../reading/reconcile";
import { PipelineError } from "./errors";
import { decide, loadTriageInput, lockForRebuild, persist, rebuildFromStored } from "./rebuild";

export type TriageOptions = {
  /** Pass null to force the keyword reader. */
  client?: ModelClient | null;
  model?: string;
  apiKey?: string;
  delayMs?: number;
};

export async function triage(pool: pg.Pool, options: TriageOptions = {}) {
  const model = options.model ?? "gpt-4o-mini";
  const fromKey = options.apiKey ? openAiClient(options.apiKey, model) : null;
  const client = options.client !== undefined ? options.client : fromKey;

  const requests = await loadRequests(pool);
  if (!requests.length) throw new PipelineError("There are no requests in the database. Run the ingestion first.");
  const { analyses, fallbacks, failures } = await readMessages(pool, requests, client, model, options.delayMs);

  // Decided and saved under one lock, so a correction made while the model was reading is not lost.
  const result = await inTransaction(pool, async (c) => {
    await lockForRebuild(c);
    const decided = decide(await loadTriageInput(c, analyses));
    await persist(c, decided, analyses);
    return decided;
  });

  return { ...result, fallbacks, failures, modelUsed: client ? model : null };
}

async function readMessages(
  pool: pg.Pool,
  requests: RequestInput[],
  client: ModelClient | null,
  model: string,
  delayMs: number | undefined,
) {
  const analyses = new Map<string, Analysis>();
  const failureCounts = new Map<string, number>();
  let fatal: LlmResult | null = null;
  let fallbacks = 0;

  // One at a time stays within rate limits; a month of mail is small.
  for (const request of requests) {
    // Sentences that give orders are removed before the model reads the message.
    const readable = withoutInstructions(request.message).slice(0, MAX_MESSAGE_CHARS);
    let result: LlmResult | null = fatal;
    if (!fatal && client && readable) {
      result = await extractWithModel(readable, { client, model, cache: llmCache(pool, model), delayMs });
      // A bad key or model name fails every call, so stop asking and flag the rest with the same reason.
      if (!result.ok && result.fatal) fatal = result;
    }
    if (result && !result.ok) failureCounts.set(result.error, (failureCounts.get(result.error) ?? 0) + 1);

    const analysis = reconcile(request.message, result);
    if (analysis.source === "rules_fallback") fallbacks++;
    analyses.set(request.id, analysis);
  }
  return { analyses, fallbacks, failures: [...failureCounts] };
}

/** Re-applies the current rules to saved readings. No model is called. */
export const rebuild = (pool: pg.Pool) =>
  inTransaction(pool, async (c) => {
    await lockForRebuild(c);
    return rebuildFromStored(c);
  });
