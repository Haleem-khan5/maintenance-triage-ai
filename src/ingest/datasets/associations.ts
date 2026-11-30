import { cleanText, parseMoney, streetKey } from "../../domain/values";
import { IngestError } from "../errors";
import type { IssueLog } from "../issue-log";
import { normalizeCity, splitList } from "../normalize";
import type { MappedRow } from "../table";

export type AssociationRecord = {
  code: string;
  name: string;
  city: string | null;
  units: number | null;
  limit: number | null;
  streets: string[];
};

export function parseAssociations(rows: MappedRow[], file: string, log: IssueLog): AssociationRecord[] {
  const records = rows.map((row) => parseRow(row, file, log));

  const repeated = records.map((a) => a.code).filter((code, i, all) => all.indexOf(code) !== i);
  if (repeated.length) {
    const codes = [...new Set(repeated)].join(", ");
    throw new IngestError(
      `${file}: association code(s) ${codes} appear more than once. Which row is right cannot be guessed.`,
    );
  }
  reportGaps(records, file, log);
  return records;
}

function parseRow(row: MappedRow, file: string, log: IssueLog): AssociationRecord {
  const code = cleanText(row.get("code"))?.toUpperCase();
  if (!code) throw new IngestError(`${file} row ${row.sourceRow}: association code is blank.`);

  const limit = log.clean(file, row, "limit", parseMoney);
  if (limit === null) {
    const resolution = "kept NULL; spending decisions go to human review";
    log.missing(file, row.sourceRow, "manager_limit", resolution, row.get("limit"));
  }
  const unitsText = cleanText(row.get("units"));
  const units = unitsText && /^\d+$/.test(unitsText) && Number(unitsText) > 0 ? Number(unitsText) : null;
  if (units === null) log.missing(file, row.sourceRow, "units", "kept NULL", row.get("units"));

  return {
    code,
    name: cleanText(row.get("name")) ?? code,
    city: log.clean(file, row, "city", normalizeCity),
    units,
    limit,
    streets: [...new Set(splitList(row.get("streets")).map(streetKey))],
  };
}

function reportGaps(records: AssociationRecord[], file: string, log: IssueLog) {
  for (const a of records) {
    if (!a.streets.length) log.missing(file, 0, "streets", `${a.code}: addresses cannot be checked against it`);
    if (!a.city) log.missing(file, 0, "city", `${a.code}: no vendor can be matched`);
    for (const street of a.streets) {
      const sharedBy = records.filter((b) => b.streets.includes(street)).map((b) => b.code);
      if (sharedBy.length > 1 && sharedBy[0] === a.code) {
        log.add({
          file,
          row: 0,
          field: "streets",
          raw: street,
          problem: `street listed for ${sharedBy.join(" and ")}`,
          resolution: "this street alone cannot identify an association",
        });
      }
    }
  }
}
