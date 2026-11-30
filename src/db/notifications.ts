/** Records of owner replies and manager notices. Nothing here sends anything. */
import type { NotificationSource, WantedNotification } from "../domain/notifications";
import type { Db } from "./types";

export async function loadNotificationSources(db: Db): Promise<NotificationSource[]> {
  const { rows } = await db.query(
    `select w.id as "workItemId", w.facts, w.decision, r.sender_name as "senderName", r.sender_email as "senderEmail",
       r.sender_phone as "senderPhone", t.owner_reply as "ownerReply", t.extraction as analysis
     from work_items w
     join requests r on r.id = w.facts->'requestIds'->>0
     left join request_triage t on t.request_id = r.id
     where w.in_latest_run and w.kind = 'maintenance' order by w.id`,
  );
  return rows;
}

/** A record already marked as sent is never rewritten. */
export async function upsertNotification(db: Db, n: WantedNotification) {
  await db.query(
    `insert into notifications (kind, request_id, recipient, body) values ($1,$2,$3,$4)
     on conflict (kind, request_id) do update set recipient = excluded.recipient, body = excluded.body,
       status = 'not_sent'
     where notifications.status <> 'sent_outside_app'`,
    [n.kind, n.requestId, n.recipient, n.body],
  );
}

export async function withdrawUnsentExcept(db: Db, wanted: WantedNotification[]) {
  await db.query(
    `update notifications set status = 'withdrawn'
     where status = 'not_sent' and not (kind || ' ' || request_id = any($1))`,
    [wanted.map((n) => `${n.kind} ${n.requestId}`)],
  );
}

export async function recordSent(db: Db, id: number, actor: string): Promise<boolean> {
  const { rowCount } = await db.query(
    `update notifications set status = 'sent_outside_app', sent_by = $2, sent_at = now()
     where id = $1 and status = 'not_sent'`,
    [id, actor],
  );
  return rowCount === 1;
}
