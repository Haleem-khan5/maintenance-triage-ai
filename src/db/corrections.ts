/** The append-only log of manager corrections to individual messages. */
import type { Correction } from "../domain/triage/types";
import type { Db } from "./types";

export async function loadCorrections(db: Db): Promise<(Correction & { madeOn: string; createdAt: Date })[]> {
  const { rows } = await db.query(
    `select request_id as "requestId", kind, value, made_on as "madeOn", actor, note, created_at as "createdAt"
     from request_corrections order by id`,
  );
  return rows;
}

export async function insertCorrection(db: Db, c: Correction & { madeOn: string }) {
  await db.query(
    "insert into request_corrections (request_id, kind, value, made_on, actor, note) values ($1,$2,$3,$4,$5,$6)",
    [c.requestId, c.kind, c.value, c.madeOn, c.actor, c.note],
  );
}
