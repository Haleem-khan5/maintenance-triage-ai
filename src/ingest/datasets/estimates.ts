import { createHash } from "node:crypto";
import { cleanText, isBlank, parseMoney } from "../../domain/values";
import type { IssueLog } from "../issue-log";
import { matchVendorName } from "../merge-vendors";
import { parseDateTime } from "../normalize";
import type { MappedRow } from "../table";
import type { VendorData } from "./vendors";

export type EstimateRecord = {
  id: string;
  requestId: string | null;
  ref: string | null;
  vendorId: string | null;
  vendorRaw: string | null;
  amount: number | null;
  date: string | null;
  description: string | null;
  raw: Record<string, string>;
};

const LARGE_ESTIMATE_CENTS = 100_000_000;

export function parseEstimates(
  rows: MappedRow[],
  file: string,
  log: IssueLog,
  requestIds: string[],
  vendorData: VendorData,
): EstimateRecord[] {
  if (!rows.length) {
    const resolution = "spending approvals will go to human review";
    log.add({ file, row: 0, field: "file", raw: "", problem: "no estimates in the file", resolution });
  }
  // An estimate may use any spelling that appeared in the vendor file.
  const vendorNames = vendorData.vendors.map((v) => ({
    id: v.id,
    names: vendorData.sourceRows.filter((r) => v.sourceRows.includes(r.sourceRow)).map((r) => r.name),
  }));
  const requestsByKey = new Map(requestIds.map((id) => [id.toLowerCase(), id]));

  const byId = new Map<string, EstimateRecord>();
  for (const row of rows) {
    const id =
      cleanText(row.get("id")) ??
      `EST-${createHash("sha256").update(JSON.stringify(row.raw)).digest("hex").slice(0, 10)}`;
    const ref = cleanText(row.get("request"));
    const requestId = ref ? (requestsByKey.get(ref.toLowerCase()) ?? null) : null;
    if (!requestId) {
      const resolution = "loaded unlinked; not used for approvals";
      log.add({
        file,
        row: row.sourceRow,
        field: "request_id",
        raw: ref ?? "",
        problem: "estimate does not match any request",
        resolution,
      });
    }
    const vendorRaw = cleanText(row.get("vendor"));
    const vendorId = vendorRaw ? matchVendorName(vendorRaw, vendorNames) : null;
    if (!vendorId) {
      const resolution = "kept raw name; engine flags the work item";
      log.add({
        file,
        row: row.sourceRow,
        field: "vendor",
        raw: vendorRaw ?? "",
        problem: "estimate vendor not found in vendors.csv",
        resolution,
      });
    }
    const amount = parseAmount(row, file, log);
    if (byId.has(id)) {
      const resolution = isBlank(row.get("id"))
        ? "identical row loaded once"
        : "kept the first occurrence; check by hand";
      log.add({ file, row: row.sourceRow, field: "id", raw: id, problem: "repeated estimate id", resolution });
      continue;
    }
    byId.set(id, {
      id,
      requestId,
      ref,
      vendorId,
      vendorRaw,
      amount,
      date: log.clean(file, row, "date", parseDateTime)?.date ?? null,
      description: cleanText(row.get("description")),
      raw: row.raw,
    });
  }
  return [...byId.values()];
}

function parseAmount(row: MappedRow, file: string, log: IssueLog): number | null {
  let amount = log.clean(file, row, "amount", parseMoney);
  const cell = { file, row: row.sourceRow, field: "amount", raw: row.get("amount") ?? "" };
  if (amount === 0) {
    log.add({ ...cell, problem: "estimate of zero is not a real quote", resolution: "treated as unknown" });
    amount = null;
  } else if (amount !== null && amount > LARGE_ESTIMATE_CENTS) {
    log.add({ ...cell, problem: "estimate over $1,000,000", resolution: "kept; check it is not a typing error" });
  }
  if (amount === null) {
    log.missing(file, row.sourceRow, "amount", "kept NULL; approval goes to human review", row.get("amount"));
  }
  return amount;
}
