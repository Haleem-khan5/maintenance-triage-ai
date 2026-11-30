/** Runs the rules over readings and saves the result. Used by the pipeline and by manager corrections. */
import type pg from "pg";
import { loadActions } from "../db/actions";
import { loadCorrections } from "../db/corrections";
import { loadEstimates, loadReference } from "../db/reference";
import { loadRequests } from "../db/requests";
import { saveTriageRow, storedAnalyses } from "../db/triage-rows";
import { saveWorkItem } from "../db/work-items";
import type { Analysis } from "../domain/extraction";
import { runTriage, type TriageInput } from "../domain/triage/run-triage";
import { verifyRun } from "../domain/verify";
import { decideWorkItem } from "../domain/work-item";
import { PipelineError } from "./errors";
import { syncNotifications } from "./notifications";

type Result = ReturnType<typeof runTriage>;

/** Takes the same locks for every writer, so a manager action cannot interleave with a rebuild. */
export async function lockForRebuild(c: pg.PoolClient) {
  await c.query("select pg_advisory_xact_lock(724003)");
  await c.query("lock table work_items in exclusive mode");
}

/** Decides, then refuses the whole run if any result breaks a business rule. */
export function decide(input: TriageInput): Result {
  const result = runTriage(input);
  const violations = verifyRun({ ...input, rows: result.rows, workItems: result.workItems });
  if (violations.length) {
    const list = violations.join("\n - ");
    throw new PipelineError(
      `The results broke ${violations.length} business rule check(s), so nothing was saved:\n - ${list}`,
    );
  }
  return result;
}

/** Loads everything the rules need apart from the readings themselves. */
export async function loadTriageInput(c: pg.PoolClient, analyses: Map<string, Analysis>): Promise<TriageInput> {
  return {
    requests: await loadRequests(c),
    analyses,
    reference: await loadReference(c),
    estimates: await loadEstimates(c),
    corrections: await loadCorrections(c),
  };
}

/** Must be called inside a transaction that holds the rebuild locks. */
export async function persist(c: pg.PoolClient, result: Result, analyses: Map<string, Analysis>) {
  const reference = await loadReference(c);
  await c.query("delete from request_triage");
  await c.query("update work_items set in_latest_run = false");
  for (const item of result.workItems) {
    // What managers did is replayed on top of the new facts.
    const actions = await loadActions(c, item.id);
    await saveWorkItem(c, item.id, item.facts, decideWorkItem(item.facts, reference, actions), item.openedAt);
  }
  for (const row of result.rows) await saveTriageRow(c, row, analyses.get(row.requestId)!);
  await retireOldItems(c, result);
  await syncNotifications(c);
}

/** Items no longer produced are removed, unless a person acted on them: that history must survive. */
async function retireOldItems(c: pg.PoolClient, result: Result) {
  await c.query(
    `delete from work_items w where not in_latest_run
       and not exists (select 1 from work_item_actions a where a.work_item_id = w.id)`,
  );
  const placed = new Map(result.rows.map((r) => [r.requestId, r.workItemId]));
  const corrected = new Set((await loadCorrections(c)).map((x) => x.requestId));
  const orphans = await c.query("select id, facts, decision from work_items where not in_latest_run");

  for (const { id, facts, decision } of orphans.rows) {
    const ids: string[] = facts.requestIds;
    const movedByPerson = ids.every((requestId) => corrected.has(requestId));
    const destinations = [...new Set(ids.map((requestId) => placed.get(requestId)).filter(Boolean))].join(", ");
    const status = movedByPerson || decision.status === "closed" ? "closed" : "needs_review";
    const statusReason = movedByPerson
      ? `A person moved its messages${destinations ? ` to ${destinations}` : " out of maintenance"}.`
      : "No longer produced by the latest pipeline run, but a person has acted on it. Check and close.";
    await c.query("update work_items set status = $2, decision = $3 where id = $1", [
      id,
      status,
      JSON.stringify({ ...decision, status, statusReason }),
    ]);
  }
}

/** Re-applies the rules to the readings already saved. Never calls a model. */
export async function rebuildFromStored(c: pg.PoolClient): Promise<Result> {
  const analyses = await storedAnalyses(c);
  const input = await loadTriageInput(c, analyses);
  const unread = input.requests.filter((r) => !analyses.has(r.id));
  if (!input.requests.length || unread.length) {
    const count = unread.length || "No";
    throw new PipelineError(`${count} request(s) have not been read yet. Run triage first: npm run triage`);
  }
  const result = decide(input);
  await persist(c, result, analyses);
  return result;
}
