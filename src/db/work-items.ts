import type { WorkItemDecision, WorkItemFacts } from "../domain/work-item";
import type { Db } from "./types";

export type StoredItem = {
  id: string;
  kind: string;
  status: string;
  association_code: string | null;
  facts: WorkItemFacts;
  decision: WorkItemDecision;
  opened_at: Date | null;
};

export const STORED_ITEM_COLUMNS = "id, kind, status, association_code, facts, decision, opened_at";

export async function findWorkItem(db: Db, id: string): Promise<StoredItem | null> {
  const { rows } = await db.query(`select ${STORED_ITEM_COLUMNS} from work_items where id = $1`, [id]);
  return rows[0] ?? null;
}

/** Items this one may be merged into: an earlier, unfinished maintenance item of the same association. */
export async function mergeTargets(db: Db, item: StoredItem): Promise<{ id: string; title: string }[]> {
  if (!item.association_code || !item.opened_at || item.status === "approved") return [];
  const { rows } = await db.query(
    `select id, facts->>'title' as title from work_items
     where kind = 'maintenance' and in_latest_run and status in ('open','needs_review') and association_code = $1
       and id <> $2 and opened_at < $3 order by opened_at desc`,
    [item.association_code, item.id, item.opened_at],
  );
  return rows;
}

export async function saveWorkItem(
  db: Db,
  id: string,
  facts: WorkItemFacts,
  decision: WorkItemDecision,
  openedAt: string | null,
) {
  await db.query(
    `insert into work_items (id, kind, facts, association_code, category, urgency, responsibility, approval_path, status, decision, opened_at, in_latest_run, estimate_cents)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,true,$12)
     on conflict (id) do update set kind=$2, facts=$3, association_code=$4, category=$5, urgency=$6, responsibility=$7,
       approval_path=$8, status=$9, decision=$10, opened_at=$11, in_latest_run=true,
       estimate_cents=$12,
      updated_at = case when work_items.decision is distinct from excluded.decision then now() else work_items.updated_at end`,
    [
      id,
      decision.kind,
      JSON.stringify(facts),
      decision.associationCode,
      decision.category,
      decision.urgency,
      decision.responsibility,
      decision.approval.path,
      decision.status,
      JSON.stringify(decision),
      openedAt,
      decision.estimateCents,
    ],
  );

  await db.query("delete from work_item_vendors where work_item_id = $1", [id]);
  const vendors = [
    ...decision.eligible.map((v) => ({
      id: v.id,
      eligible: true,
      reason: "Trade matches, serves the city, insurance valid.",
    })),
    ...decision.rejected.map((v) => ({ id: v.id, eligible: false, reason: v.why })),
  ];
  for (const v of vendors) {
    await db.query("insert into work_item_vendors values ($1,$2,$3,$4)", [id, v.id, v.eligible, v.reason]);
  }
  await db.query("delete from work_item_flags where work_item_id = $1", [id]);
  const flags = [
    ...decision.blockers.map((message, i) => ["blocker", i + 1, null, message]),
    ...decision.flags.map((f, i) => ["review", i + 1, f.code, f.message]),
  ];
  for (const f of flags) await db.query("insert into work_item_flags values ($1,$2,$3,$4,$5)", [id, ...f]);
}
