// Integration tests against a real Postgres. Set TEST_DATABASE_URL to a database that may be wiped.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPool } from "../src/db/client";
import { migrate } from "../src/db/migrate";
import { applyAction } from "../src/services/manager-actions";
import { ingest } from "../src/ingest/ingest";
import { triage } from "../src/services/triage-pipeline";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("database pipeline", () => {
  let pool: ReturnType<typeof createPool>;
  const snapshot = async () => {
    const out: Record<string, unknown> = {};
    for (const [table, order] of [
      ["associations", "code"],
      ["vendors", "id"],
      ["vendor_trades", "vendor_id, trade"],
      ["requests", "id"],
      ["estimates", "id"],
      ["data_issues", "source_file, source_row, field, problem, raw_value"],
      ["request_triage", "request_id"],
    ]) {
      out[table] = (await pool.query(`select * from ${table} order by ${order}`)).rows.map(({ id: rowId, ...r }) =>
        table === "data_issues" ? r : { rowId, ...r },
      );
    }
    out.work_items = (await pool.query("select id, status, decision from work_items order by id")).rows;
    return out;
  };

  beforeAll(async () => {
    pool = createPool(url);
    await pool.query("drop schema public cascade; create schema public");
    await migrate(pool);
    await ingest(pool, "fixtures/sample");
    await triage(pool, { client: null });
  });
  afterAll(() => pool?.end());

  it("is idempotent: loading and triaging twice changes nothing", async () => {
    const before = await snapshot();
    expect(await migrate(pool)).toEqual([]);
    await ingest(pool, "fixtures/sample");
    await triage(pool, { client: null });
    expect(await snapshot()).toEqual(before);
  });

  it("records who and when, enforces rules server-side, and survives a re-run", async () => {
    const id = "WI-S-01";
    const signature = async () =>
      (await pool.query("select decision->>'signature' s from work_items where id=$1", [id])).rows[0].s;
    const approve = {
      workItemId: id,
      action: "approve" as const,
      actor: "Test Manager",
      note: "checked",
      vendorId: "test-gatekeepers",
    };
    await expect(applyAction(pool, { ...approve, actor: " ", seenSignature: await signature() })).rejects.toThrow(
      /name/,
    );
    await expect(applyAction(pool, { ...approve, seenSignature: "old" })).rejects.toThrow(/changed/);
    await applyAction(pool, { workItemId: id, action: "reopen", actor: "Test Manager" }).catch(() => {});
    await applyAction(pool, {
      workItemId: "WI-S-07",
      action: "override",
      actor: "Test Manager",
      note: "new quote",
      field: "estimate",
      newValue: "900",
    });
    await triage(pool, { client: null });
    const item = (await pool.query("select approval_path from work_items where id='WI-S-07'")).rows[0];
    expect(item.approval_path).toBe("manager");
    const log = (
      await pool.query(
        "select actor, old_value, new_value, created_at from work_item_actions where work_item_id='WI-S-07'",
      )
    ).rows;
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ actor: "Test Manager", old_value: "3800", new_value: "900" });
    expect(log[0].created_at).toBeInstanceOf(Date);
  });

  it("keeps the audit log append-only", async () => {
    await expect(pool.query("update work_item_actions set actor='x y'")).rejects.toThrow(/append-only/);
    await expect(pool.query("delete from work_item_actions")).rejects.toThrow(/append-only/);
  });
});
