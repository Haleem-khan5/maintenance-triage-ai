import { mergeTargets } from "../db/work-items";
import { loadActions } from "../db/actions";
import { loadCorrections } from "../db/corrections";
import { loadReference } from "../db/reference";
import { loadTriageRows } from "../db/triage-rows";
import type { WorkItemDecision, WorkItemFacts } from "../domain/work-item";
import { db } from "./db";
import { STATUS_FILTERS, type QueueFilter } from "./filters";

export type ItemRow = { id: string; facts: WorkItemFacts; decision: WorkItemDecision; opened_at: Date | null };

export async function queue({ association, status, urgency, search }: QueueFilter): Promise<ItemRow[]> {
  // The search text is literal: %, _ and \ are not wildcards.
  const like = search ? `%${search.replace(/[\\%_]/g, "\\$&")}%` : "";
  const { rows } = await db().query(
    `select w.id, w.facts, w.decision, w.opened_at from work_items w
     where w.status = any($1) and ($2 = '' or w.association_code = $2) and ($3 = '' or w.urgency = $3)
       and ($4 = '' or w.id ilike $4 or w.category ilike $4 or w.decision->>'vendorText' ilike $4
            or exists (select 1 from requests r where w.facts->'requestIds' ? r.id
                       and (r.message ilike $4 or r.address ilike $4 or r.sender_name ilike $4 or r.id ilike $4)))
     order by array_position(array['emergency','high','normal','low'], w.urgency),
              array_position(array['needs_review','open','approved','closed'], w.status), w.opened_at nulls last, w.id`,
    [STATUS_FILTERS[status], association, urgency, like],
  );
  return rows;
}

export async function counts(association = "") {
  const { rows } = await db().query(
    "select status, urgency, count(*)::int n from work_items where $1 = '' or association_code = $1 group by 1, 2",
    [association],
  );
  return rows as { status: string; urgency: string; n: number }[];
}

export const reference = () => loadReference(db());

export type ItemDetail = NonNullable<Awaited<ReturnType<typeof itemDetail>>>;

export async function itemDetail(id: string) {
  const item = (
    await db().query(
      "select id, kind, status, association_code, facts, decision, opened_at from work_items where id = $1",
      [id],
    )
  ).rows[0] as (ItemRow & { kind: string; status: string; association_code: string | null }) | undefined;
  if (!item) return null;
  const ids = item.facts.requestIds;
  const { rows } = await db().query(
    `select id, received_at, channel, sender_name, sender_email, sender_phone, address, message
     from requests where id = any($1) order by received_at nulls last, id`,
    [ids],
  );
  const decisions = new Map((await loadTriageRows(db(), ids)).map((r) => [r.requestId, r]));
  const messages = (
    rows as {
      id: string;
      received_at: Date | null;
      channel: string | null;
      sender_name: string | null;
      sender_email: string | null;
      sender_phone: string | null;
      address: string | null;
      message: string;
    }[]
  ).map((m) => ({ ...m, decision: decisions.get(m.id) ?? null }));
  return {
    item,
    messages,
    history: await loadActions(db(), id),
    corrections: (await loadCorrections(db())).filter((c) => ids.includes(c.requestId) || c.madeOn === id),
    notifications: await notifications(ids),
    mergeTargets: await mergeTargets(db(), item),
    reference: await reference(),
  };
}

export type Notification = {
  id: number;
  kind: "owner_reply" | "manager_emergency";
  request_id: string;
  recipient: string | null;
  body: string;
  status: "not_sent" | "sent_outside_app" | "withdrawn";
  sent_by: string | null;
  sent_at: Date | null;
  work_item_id: string | null;
};

export async function notifications(requestIds: string[] | null = null): Promise<Notification[]> {
  const { rows } = await db().query(
    `select n.*, t.work_item_id from notifications n left join request_triage t on t.request_id = n.request_id
     where n.status <> 'withdrawn' and ($1::text[] is null or n.request_id = any($1))
     order by (n.status = 'not_sent') desc, (n.kind = 'manager_emergency') desc, n.request_id`,
    [requestIds],
  );
  return rows;
}

export async function allMessages() {
  const decisions = new Map((await loadTriageRows(db())).map((r) => [r.requestId, r]));
  const { rows } = await db().query(
    `select r.id, r.received_at, r.message, t.work_item_id, w.status as item_status
     from requests r join request_triage t on t.request_id = r.id left join work_items w on w.id = t.work_item_id
     order by r.received_at nulls last, r.id`,
  );
  return (
    rows as {
      id: string;
      received_at: Date | null;
      message: string;
      work_item_id: string | null;
      item_status: string | null;
    }[]
  ).map((r) => ({ ...r, decision: decisions.get(r.id)! }));
}

export async function dataIssues() {
  const { rows } = await db().query("select * from data_issues order by source_file, source_row, field");
  return rows as {
    id: number;
    source_file: string;
    source_row: number;
    field: string;
    raw_value: string;
    problem: string;
    resolution: string;
  }[];
}
