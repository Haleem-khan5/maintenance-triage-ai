/** The append-only log of what managers did to work items. */
import type { Action } from "../domain/work-item";
import type { Db } from "./types";

export async function loadActions(
  db: Db,
  workItemId: string,
): Promise<(Action & { createdAt: Date; oldValue: string | null })[]> {
  const { rows } = await db.query(
    `select action, actor, note, field, old_value as "oldValue", new_value as "newValue", vendor_id as "vendorId",
       board_reference as "boardReference", decision_signature as "decisionSignature", created_at as "createdAt"
     from work_item_actions where work_item_id = $1 order by id`,
    [workItemId],
  );
  return rows;
}

export type NewAction = Action & { workItemId: string; oldValue: string | null };

export async function insertAction(db: Db, a: NewAction) {
  await db.query(
    `insert into work_item_actions (work_item_id, action, actor, note, field, old_value, new_value, vendor_id,
       board_reference, decision_signature)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [
      a.workItemId,
      a.action,
      a.actor,
      a.note,
      a.field,
      a.oldValue,
      a.newValue,
      a.vendorId,
      a.boardReference,
      a.decisionSignature,
    ],
  );
}
