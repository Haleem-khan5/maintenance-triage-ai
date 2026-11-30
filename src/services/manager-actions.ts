/** Approve, override, close and reopen: the only ways a person changes a work item. */
import type pg from "pg";
import { insertAction, loadActions } from "../db/actions";
import { inTransaction } from "../db/client";
import { loadReference } from "../db/reference";
import { saveWorkItem } from "../db/work-items";
import {
  checkApproval,
  decideWorkItem,
  validateOverride,
  type Action,
  type Reference,
  type WorkItemDecision,
  type WorkItemFacts,
} from "../domain/work-item";
import { ActionRefused } from "./errors";
import { syncNotifications } from "./notifications";

export type ActionInput = {
  workItemId: string;
  action: Action["action"];
  actor: string;
  note?: string | null;
  field?: string | null;
  newValue?: string | null;
  vendorId?: string | null;
  boardReference?: string | null;
  /** Signature of the decision the person was looking at. */
  seenSignature?: string | null;
};

/** Rules are checked here, on the server, against the current state, while the row is locked. */
export async function applyAction(pool: pg.Pool, input: ActionInput): Promise<WorkItemDecision> {
  const actor = input.actor.trim();
  const note = input.note?.trim() || null;
  if (actor.length < 2) throw new ActionRefused("Enter your name; every action is recorded with who did it.");

  return inTransaction(pool, async (c) => {
    const found = await c.query("select facts, opened_at from work_items where id = $1 for update", [input.workItemId]);
    if (!found.rowCount) throw new ActionRefused("Work item not found.");
    const facts = found.rows[0].facts as WorkItemFacts;
    const reference = await loadReference(c);
    const history = await loadActions(c, input.workItemId);
    const current = decideWorkItem(facts, reference, history);

    const refusal = whyRefused(input, note, current, reference);
    if (refusal) throw new ActionRefused(refusal);

    const isOverride = input.action === "override";
    const isApproval = input.action === "approve";
    const action: Action = {
      action: input.action,
      actor,
      note,
      field: isOverride ? input.field! : null,
      newValue: isOverride ? input.newValue! : null,
      vendorId: isApproval ? input.vendorId || null : null,
      boardReference: isApproval ? input.boardReference?.trim() || null : null,
      decisionSignature: current.signature,
    };
    const oldValue = isOverride ? valueBefore(current, input.field!) : null;
    await insertAction(c, { ...action, workItemId: input.workItemId, oldValue });

    const next = decideWorkItem(facts, reference, [...history, action]);
    const openedAt = (found.rows[0].opened_at as Date | null)?.toISOString() ?? null;
    await saveWorkItem(c, input.workItemId, facts, next, openedAt);
    await syncNotifications(c);
    return next;
  });
}

function whyRefused(
  input: ActionInput,
  note: string | null,
  current: WorkItemDecision,
  reference: Reference,
): string | null {
  const closed = current.status === "closed";
  switch (input.action) {
    case "approve":
      if (input.seenSignature !== current.signature) {
        return "This item changed since you opened it. Reload and review it again.";
      }
      return checkApproval(current, {
        vendorId: input.vendorId || null,
        boardReference: input.boardReference || null,
        note,
      });
    case "override":
      if (closed) return "Reopen the item before changing it.";
      if (!note) return "Say why you are overriding this.";
      return validateOverride(input.field ?? "", input.newValue ?? "", reference);
    case "close":
      if (closed) return "The item is already closed.";
      return note ? null : "Say why you are closing this.";
    case "reopen":
      return closed ? null : "The item is not closed.";
    default:
      return "Unknown action.";
  }
}

function valueBefore(d: WorkItemDecision, field: string): string {
  const values: Record<string, string> = {
    association_code: d.associationCode ?? "unknown",
    category: d.category,
    urgency: d.urgency,
    responsibility: d.responsibility,
    estimate: d.estimateCents === null ? "unknown" : String(d.estimateCents / 100),
  };
  return values[field];
}
