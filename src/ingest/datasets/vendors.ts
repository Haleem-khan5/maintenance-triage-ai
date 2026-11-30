import { AS_OF, normalizeTrade } from "../../domain/taxonomy";
import { cleanText } from "../../domain/values";
import type { IssueLog } from "../issue-log";
import { mergeVendors, type MergedVendor, type VendorRow } from "../merge-vendors";
import { normalizeCity, parseDateTime, parseEmail, parsePhone, splitList } from "../normalize";
import type { MappedRow } from "../table";

export type VendorData = { sourceRows: VendorRow[]; vendors: MergedVendor[] };

export function parseVendors(rows: MappedRow[], file: string, log: IssueLog): VendorData {
  const sourceRows = rows.map((row) => parseRow(row, file, log));
  const { vendors, issues } = mergeVendors(sourceRows);

  for (const i of issues) {
    log.add({ file, row: i.sourceRow, field: i.field, raw: i.rawValue, problem: i.problem, resolution: i.resolution });
  }
  for (const v of vendors) {
    if (v.insuranceExpires && v.insuranceExpires < AS_OF) {
      log.add({
        file,
        row: v.sourceRows[0],
        field: "insurance_expiration",
        raw: v.insuranceExpires,
        problem: `insurance for "${v.name}" expired before ${AS_OF}`,
        resolution: "kept; vendor is not eligible",
      });
    }
  }
  return { sourceRows, vendors };
}

function parseRow(row: MappedRow, file: string, log: IssueLog): VendorRow {
  const name = cleanText(row.get("name"));
  if (!name) log.missing(file, row.sourceRow, "name", "loaded under a placeholder name; check by hand");
  const trades = parseTrades(row, file, log);
  const cities = parseCities(row, file, log);
  const insurance = log.clean(file, row, "insurance", parseDateTime);
  return {
    sourceRow: row.sourceRow,
    name: name ?? `(unnamed row ${row.sourceRow})`,
    phone: log.clean(file, row, "phone", parsePhone),
    email: log.clean(file, row, "email", parseEmail),
    trades,
    cities,
    insuranceExpires: insurance?.date ?? null,
  };
}

function parseTrades(row: MappedRow, file: string, log: IssueLog): string[] {
  return splitList(row.get("trade")).flatMap((raw) => {
    const trade = normalizeTrade(raw);
    if (trade) return [trade];
    const resolution = "not mapped; vendor cannot be matched on it";
    log.add({ file, row: row.sourceRow, field: "trade", raw, problem: "unrecognized trade", resolution });
    return [];
  });
}

function parseCities(row: MappedRow, file: string, log: IssueLog): string[] {
  const cities = splitList(row.get("cities")).flatMap((raw) => {
    const { value, note } = normalizeCity(raw);
    if (note) {
      const resolution = "treated as serving every association city";
      log.add({ file, row: row.sourceRow, field: "cities", raw, problem: note, resolution });
    }
    return value ? [value] : [];
  });
  if (!cities.length) log.missing(file, row.sourceRow, "cities", "vendor serves no known city, so it is not eligible");
  return cities;
}
