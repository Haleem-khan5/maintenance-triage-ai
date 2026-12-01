import type { RequestInput } from "../domain/triage/types";
import type { Db } from "./types";

export async function loadRequests(db: Db): Promise<RequestInput[]> {
  const { rows } = await db.query(
    `select id, received_at, channel, sender_name as "senderName", sender_email as "senderEmail", sender_phone as "senderPhone",
       association_code as "associationCode", association_code_raw as "associationCodeRaw", address, message, received_note as "receivedNote"
     from requests order by received_at nulls last, id`,
  );
  return rows.map(({ received_at, ...r }) => ({
    ...r,
    receivedAt: received_at ? (received_at as Date).toISOString() : null,
  }));
}
