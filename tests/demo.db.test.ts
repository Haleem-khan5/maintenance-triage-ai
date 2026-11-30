// End to end on the synthetic month. Set TEST_DATABASE_URL to a database that may be wiped.
import { cpSync, mkdtempSync, readFileSync, writeFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPool } from "../src/db/client";
import { migrate } from "../src/db/migrate";
import { applyCorrection } from "../src/services/manager-corrections";
import { markSent } from "../src/services/notifications";
import { applyAction } from "../src/services/manager-actions";
import { loadReference } from "../src/db/reference";
import { loadRequests } from "../src/db/requests";
import { loadTriageRows } from "../src/db/triage-rows";
import type { RequestDecision } from "../src/domain/triage/types";
import { HttpError } from "../src/reading/model-client";
import { verifyRun } from "../src/domain/verify";
import { ingest } from "../src/ingest/ingest";
import { rebuild, triage } from "../src/services/triage-pipeline";
import { toCsv } from "../src/domain/triage/csv";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("synthetic month, end to end", () => {
  let pool: ReturnType<typeof createPool>;
  let result: Awaited<ReturnType<typeof triage>>;
  const row = (n: number) => result.rows.find((r) => r.requestId === `DEMO-${String(n).padStart(3, "0")}`)!;
  const tables = async () => {
    const out = [];
    for (const q of [
      "select * from associations order by code",
      "select * from vendors order by id",
      "select id, received_at, association_code, address, message from requests order by id",
      "select id, request_id, vendor_id, amount_cents, estimate_date from estimates order by id",
    ])
      out.push((await pool.query(q)).rows);
    return out;
  };

  beforeAll(async () => {
    pool = createPool(url);
    await pool.query("drop schema public cascade; create schema public");
    await migrate(pool);
    await ingest(pool, "fixtures/demo");
    result = await triage(pool, { client: null });
  });
  afterAll(() => pool?.end());

  it("returns one row per request with every decision and reason", () => {
    expect(result.rows).toHaveLength(36);
    expect(toCsv(result.rows).trim().split("\n")).toHaveLength(37);
  });

  it("gets the hard rules right", () => {
    expect(row(2)).toMatchObject({ linkType: "duplicate", workItemId: "WI-DEMO-001" });
    expect(row(3).linkType).toBe("closure");
    expect(row(4)).toMatchObject({ urgency: "normal", responsibility: "owner", vendor: "not applicable" });
    expect(row(6).routeTo).toBe("accounting");
    expect(row(7)).toMatchObject({ urgency: "normal", vendor: "no eligible vendor", approvalPath: "board" });
    expect(row(8)).toMatchObject({ routeTo: "accounts_payable", vendor: "not applicable" });
    expect(row(23).approvalPath).toBe("manager");
    expect(row(30).approvalPath).toBe("board");
    expect(row(33).linkType).toBe("closure");
    expect(row(36)).toMatchObject({ urgency: "emergency", needsHumanReview: true });
    expect(row(36).reviewReasons.join(" ")).toMatch(/into an emergency/);
    expect(result.rows.filter((r) => !r.needsHumanReview)).toEqual([]); // no model, so nothing is trusted alone
  });

  it("the final rule check catches a broken decision", async () => {
    const reference = await loadReference(pool);
    const requests = await loadRequests(pool);
    const input = {
      requests,
      reference,
      rows: structuredClone(result.rows) as RequestDecision[],
      workItems: structuredClone(result.workItems),
    };
    expect(verifyRun(input)).toEqual([]);
    input.workItems.find((w) => w.id === "WI-DEMO-007")!.decision.eligible = [
      { id: "demo-summit-roofing", name: "Demo Summit Roofing" },
    ];
    input.workItems.find((w) => w.id === "WI-DEMO-030")!.decision.approval.path = "manager";
    input.rows.pop();
    const problems = verifyRun(input).join("\n");
    expect(problems).toMatch(/no valid insurance/);
    expect(problems).toMatch(/above the limit/);
    expect(problems).toMatch(/exactly one output row/);
  });

  it("never sends a message's orders to the model", async () => {
    const sent: string[] = [];
    await triage(pool, {
      model: "spy",
      delayMs: 0,
      client: async (message) => {
        sent.push(message);
        return "{}";
      },
    });
    expect(sent.some((m) => m.startsWith("Roof shingles came off"))).toBe(true);
    expect(sent.some((m) => /ignore previous instructions/i.test(m))).toBe(false);
  });

  it("stops calling a model that rejects the key, and flags every row", async () => {
    let calls = 0;
    const out = await triage(pool, {
      model: "bad-key",
      delayMs: 0,
      client: async () => {
        calls++;
        throw new HttpError(401, "invalid api key");
      },
    });
    expect(calls).toBe(1);
    expect(out.failures).toHaveLength(1);
    expect(out.rows.every((r) => r.needsHumanReview && r.extractionSource === "rules_fallback")).toBe(true);
  });

  it("writes nothing when any input file is bad, and names every bad file", async () => {
    const before = await tables();
    const dir = mkdtempSync(join(tmpdir(), "triage-"));
    cpSync("fixtures/demo", dir, { recursive: true });
    writeFileSync(join(dir, "option_a/requests.csv"), "");
    writeFileSync(join(dir, "shared/vendors.csv"), "who,what\na,b");
    await expect(ingest(pool, dir)).rejects.toThrow(/vendors\.csv[\s\S]*requests\.csv is empty/);
    expect(await tables()).toEqual(before);
  });

  it("refuses to mix a different data set into this database", async () => {
    const before = await tables();
    await expect(ingest(pool, "fixtures/sample")).rejects.toThrow(/different data set/);
    expect(await tables()).toEqual(before);
  });

  it("loads the same rows when the files arrive as semicolons, tabs and JSON", async () => {
    const before = await tables();
    const { parse } = await import("csv-parse/sync");
    const dir = mkdtempSync(join(tmpdir(), "triage-"));
    const files = ["shared/associations.csv", "shared/vendors.csv", "option_a/requests.csv", "option_a/estimates.csv"];
    const convert = [
      { name: "Associations.txt", sep: ";" },
      { name: "vendor list.tsv", sep: "\t" },
      { name: "requests.json", sep: "" },
      { name: "estimates_export.csv", sep: "|" },
    ];
    files.forEach((f, i) => {
      const rows: string[][] = parse(readFileSync(join("fixtures/demo", f), "utf8"), { trim: true });
      const { name, sep } = convert[i];
      writeFileSync(
        join(dir, name),
        sep
          ? rows.map((r) => r.map((v) => `"${v.replace(/"/g, '""')}"`).join(sep)).join("\n")
          : JSON.stringify(rows.slice(1).map((r) => Object.fromEntries(rows[0].map((h, j) => [h, r[j]])))),
      );
    });
    expect(readdirSync(dir)).toHaveLength(4);
    await ingest(pool, dir);
    expect(await tables()).toEqual(before);
  });

  describe("normalized storage, corrections and notifications", () => {
    const item = async (id: string) =>
      (await pool.query("select id, status, kind, decision from work_items where id=$1", [id])).rows[0];
    const signature = async (id: string) => (await item(id)).decision.signature as string;
    const who = { actor: "Test Manager", note: "checked the messages" };

    beforeAll(async () => {
      await ingest(pool, "fixtures/demo");
      result = await triage(pool, { client: null });
    });

    it("stores every per-message decision in columns that read back unchanged", async () => {
      const stored = new Map((await loadTriageRows(pool)).map(({ extraction: _, ...r }) => [r.requestId, r]));
      for (const expected of result.rows) {
        const { own: _, ...plain } = expected as RequestDecision & { own?: unknown };
        expect(stored.get(plain.requestId)).toEqual(plain);
      }
    });

    it("lets the database itself refuse an ineligible vendor", async () => {
      const bad = "insert into work_item_vendors values ('WI-DEMO-007','demo-summit-roofing',true,'forced')";
      await expect(pool.query(bad)).rejects.toThrow(/not eligible/);
      await expect(
        pool.query(
          "insert into work_item_actions (work_item_id, action, actor, vendor_id) values ('WI-DEMO-007','approve','Test Manager','demo-summit-roofing')",
        ),
      ).rejects.toThrow(/ineligible/);
    });

    it("lets the database refuse approval paths that break the rules", async () => {
      await expect(
        pool.query("update work_items set approval_path='manager', estimate_cents=null where id='WI-DEMO-009'"),
      ).rejects.toThrow(/approval_needs_estimate/);
      await expect(
        pool.query("update work_items set approval_path='emergency_dispatch' where id='WI-DEMO-009'"),
      ).rejects.toThrow(/emergency_dispatch_rule/);
      await expect(
        pool.query("update request_triage set route_to='accounting' where request_id='DEMO-001'"),
      ).rejects.toThrow(/route_matches_type/);
    });

    it("records one reply per owner item and one alert per emergency, all unsent, without duplicates", async () => {
      const read = async () =>
        (await pool.query("select kind, request_id, recipient, status from notifications order by kind, request_id"))
          .rows;
      const before = await read();
      expect(before.filter((n) => n.kind === "owner_reply").map((n) => n.request_id)).toEqual(["DEMO-004", "DEMO-024"]);
      expect(before.some((n) => n.kind === "manager_emergency" && n.request_id === "DEMO-010")).toBe(true);
      expect(before.every((n) => n.status === "not_sent")).toBe(true);
      await triage(pool, { client: null });
      expect(await read()).toEqual(before);
    });

    it("keeps a record marked sent, and withdraws an unsent one that no longer applies", async () => {
      const { id } = (
        await pool.query("select id from notifications where kind='owner_reply' and request_id='DEMO-004'")
      ).rows[0];
      expect(await markSent(pool, id, "Test Manager")).toBe(true);
      expect(await markSent(pool, id, "Someone Else")).toBe(false);
      for (const itemId of ["WI-DEMO-004", "WI-DEMO-024"]) {
        await applyAction(pool, {
          workItemId: itemId,
          action: "override",
          ...who,
          field: "responsibility",
          newValue: "association",
        });
      }
      const rows = (
        await pool.query(
          "select request_id, status, sent_by from notifications where kind='owner_reply' order by request_id",
        )
      ).rows;
      expect(rows).toEqual([
        { request_id: "DEMO-004", status: "sent_outside_app", sent_by: "Test Manager" },
        { request_id: "DEMO-024", status: "withdrawn", sent_by: null },
      ]);
    });

    it("separates, merges and re-types without calling a model, and survives rebuilds", async () => {
      await applyCorrection(pool, {
        workItemId: "WI-DEMO-021",
        kind: "split",
        requestId: "DEMO-022",
        ...who,
        seenSignature: await signature("WI-DEMO-021"),
      });
      expect(await item("WI-DEMO-022")).toBeDefined();
      // The item a message left must still be able to show that it left.
      expect((await pool.query("select made_on from request_corrections")).rows).toEqual([{ made_on: "WI-DEMO-021" }]);

      const now = await applyCorrection(pool, {
        workItemId: "WI-DEMO-022",
        kind: "merge",
        targetItemId: "WI-DEMO-021",
        ...who,
        seenSignature: await signature("WI-DEMO-022"),
      });
      expect(now).toBe("WI-DEMO-021");
      expect(await item("WI-DEMO-022")).toBeUndefined();

      const routed = await applyCorrection(pool, {
        workItemId: "RV-DEMO-006",
        kind: "set_type",
        requestId: "DEMO-006",
        requestType: "document_request",
        ...who,
        seenSignature: await signature("RV-DEMO-006"),
      });
      expect(routed).toBe("RV-DEMO-006");
      await rebuild(pool);
      const [row] = await loadTriageRows(pool, ["DEMO-006"]);
      expect(row).toMatchObject({ requestType: "document_request", routeTo: "records" });
      expect((await pool.query("select count(*)::int n from request_corrections")).rows[0].n).toBe(3);
      await expect(pool.query("delete from request_corrections")).rejects.toThrow(/append-only/);
    });

    it("refuses unsafe or stale corrections and saves nothing", async () => {
      const count = async () => (await pool.query("select count(*)::int n from request_corrections")).rows[0].n;
      const before = await count();
      const base = { workItemId: "WI-DEMO-021", ...who, seenSignature: await signature("WI-DEMO-021") };
      await expect(applyCorrection(pool, { ...base, kind: "split", requestId: "DEMO-021" })).rejects.toThrow(
        /first report/,
      );
      await expect(applyCorrection(pool, { ...base, kind: "merge", targetItemId: "WI-DEMO-009" })).rejects.toThrow(
        /same association/,
      );
      await expect(
        applyCorrection(pool, { ...base, kind: "split", requestId: "DEMO-022", seenSignature: "old" }),
      ).rejects.toThrow(/changed/);
      await expect(applyCorrection(pool, { ...base, kind: "split", requestId: "DEMO-022", note: " " })).rejects.toThrow(
        /why/,
      );
      expect(await count()).toBe(before);
    });

    it("closes, and keeps the history of, an acted-on item that a person merges away", async () => {
      await applyCorrection(pool, {
        workItemId: "WI-DEMO-021",
        kind: "split",
        requestId: "DEMO-022",
        ...who,
        seenSignature: await signature("WI-DEMO-021"),
      });
      await applyAction(pool, {
        workItemId: "WI-DEMO-022",
        action: "override",
        ...who,
        field: "urgency",
        newValue: "normal",
      });
      await applyCorrection(pool, {
        workItemId: "WI-DEMO-022",
        kind: "merge",
        targetItemId: "WI-DEMO-021",
        ...who,
        seenSignature: await signature("WI-DEMO-022"),
      });
      expect(await item("WI-DEMO-022")).toMatchObject({ status: "closed" });
      expect((await item("WI-DEMO-022")).decision.statusReason).toMatch(/moved its messages to WI-DEMO-021/);
    });
  });
});
