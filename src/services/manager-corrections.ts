/**
 * Manager corrections to how a message was understood or grouped. A person fixes the type or the
 * grouping; the rules then recompute urgency, vendors and approval from scratch.
 */
import type pg from "pg";
import { inTransaction } from "../db/client";
import { insertCorrection } from "../db/corrections";
import { findWorkItem, mergeTargets } from "../db/work-items";
import type { Correction } from "../domain/triage/types";
import { REQUEST_TYPES } from "../domain/taxonomy";
import { ActionRefused } from "./errors";
import { lockForRebuild, rebuildFromStored } from "./rebuild";

export type CorrectionInput = {
  workItemId: string;
  actor: string;
  note: string;
  seenSignature: string;
} & (
  | { kind: "set_type"; requestId: string; requestType: string }
  | { kind: "split"; requestId: string }
  | { kind: "merge"; targetItemId: string }
);

/** Returns the work item that now holds the corrected message, or null if it needs none. */
export async function applyCorrection(pool: pg.Pool, input: CorrectionInput): Promise<string | null> {
  const actor = input.actor.trim();
  const note = input.note.trim();
  if (actor.length < 2) throw new ActionRefused("Enter your name; every correction is recorded with who made it.");
  if (!note) throw new ActionRefused("Say why you are correcting this.");

  return inTransaction(pool, async (c) => {
    await lockForRebuild(c);
    const item = await findWorkItem(c, input.workItemId);
    if (!item) throw new ActionRefused("Work item not found. It may have been moved; go back to the queue.");
    if (item.decision.signature !== input.seenSignature)
      throw new ActionRefused("This item changed since you opened it. Reload and review it again.");
    if (item.status === "approved") {
      throw new ActionRefused("This item is approved and work may be under way. Close it or override something first.");
    }
    const ids = item.facts.requestIds;
    const records: Omit<Correction, "actor" | "note">[] = [];
    let moved: string;

    if (input.kind === "merge") {
      const target = (await mergeTargets(c, item)).find((t) => t.id === input.targetItemId);
      if (!target) throw new ActionRefused("Choose an earlier, unfinished item of the same association.");
      const anchor = (
        await c.query("select facts->'requestIds'->>0 as anchor from work_items where id = $1", [target.id])
      ).rows[0].anchor;
      for (const requestId of ids) records.push({ requestId, kind: "link", value: anchor });
      moved = ids[0];
    } else {
      if (!ids.includes(input.requestId)) throw new ActionRefused("That message is not on this item.");
      moved = input.requestId;
      if (input.kind === "split") {
        if (input.requestId === ids[0])
          throw new ActionRefused("This is the first report. Separate the other messages from it instead.");
        records.push({ requestId: input.requestId, kind: "split", value: null });
      } else {
        if (!(REQUEST_TYPES as readonly string[]).includes(input.requestType))
          throw new ActionRefused("Unknown request type.");
        const current = (
          await c.query("select request_type from request_triage where request_id = $1", [input.requestId])
        ).rows[0];
        if (current?.request_type === input.requestType) throw new ActionRefused("The message already has that type.");
        records.push({ requestId: input.requestId, kind: "set_type", value: input.requestType });
      }
    }

    for (const r of records) {
      await insertCorrection(c, { ...r, madeOn: item.id, actor, note });
    }
    const result = await rebuildFromStored(c);
    const now = result.rows.find((r) => r.requestId === moved)!.workItemId;
    // If the rules could not honour the correction, nothing is saved.
    if (input.kind === "merge" && now !== input.targetItemId)
      throw new ActionRefused("These could not be merged, so nothing was changed.");
    return now;
  });
}
