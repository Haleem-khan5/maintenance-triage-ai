import type pg from "pg";
import { loadNotificationSources, recordSent, upsertNotification, withdrawUnsentExcept } from "../db/notifications";
import { wantedNotifications } from "../domain/notifications";

/** Brings the records in line with the current decisions. Safe to run any number of times. */
export async function syncNotifications(c: pg.PoolClient) {
  const wanted = wantedNotifications(await loadNotificationSources(c));
  for (const notification of wanted) await upsertNotification(c, notification);
  await withdrawUnsentExcept(c, wanted);
}

/** A person says they sent it themselves. Returns false if it was already handled. */
export const markSent = (pool: pg.Pool, id: number, actor: string) => recordSent(pool, id, actor.trim());
