/** Loads one folder of raw files: find them, read and clean them, then save them together. */
import { basename } from "node:path";
import type pg from "pg";
import { parseAssociations } from "./datasets/associations";
import { parseEstimates } from "./datasets/estimates";
import { parseRequests } from "./datasets/requests";
import { parseVendors } from "./datasets/vendors";
import { DATASETS, discover, readOverrides, type Dataset } from "./discover";
import { IngestError } from "./errors";
import { IssueLog } from "./issue-log";
import { save } from "./save";
import { readTable, type MappedRow } from "./table";

type Tables = Record<Dataset, { file: string; rows: MappedRow[] }>;

export async function ingest(pool: pg.Pool, dataDir: string) {
  const log = new IssueLog();
  const tables = await readAllTables(dataDir, log);
  const { associations: a, vendors: v, requests: r, estimates: e } = tables;

  const associations = parseAssociations(a.rows, a.file, log);
  const vendorData = parseVendors(v.rows, v.file, log);
  const requests = parseRequests(r.rows, r.file, log, associations);
  const estimates = parseEstimates(
    e.rows,
    e.file,
    log,
    requests.map((x) => x.id),
    vendorData,
  );

  await save(pool, { associations, vendorData, vendorFileRows: v.rows, requests, estimates, issues: log.entries });

  return {
    associations: associations.length,
    vendorRows: vendorData.sourceRows.length,
    vendors: vendorData.vendors.length,
    requests: requests.length,
    estimates: estimates.length,
    issues: log.entries.length,
  };
}

/** All four files are read before anything is written, and every bad file is reported at once. */
async function readAllTables(dataDir: string, log: IssueLog): Promise<Tables> {
  const overrides = readOverrides(dataDir);
  const paths = discover(dataDir, overrides);
  const tables = {} as Tables;
  const failures: string[] = [];

  for (const dataset of Object.keys(DATASETS) as Dataset[]) {
    const file = basename(paths[dataset]);
    try {
      const { rows, notes } = await readTable(paths[dataset], DATASETS[dataset].columns, {
        overrides: overrides.columns?.[dataset] as Record<string, string> | undefined,
        allowEmpty: dataset === "estimates",
      });
      tables[dataset] = { file, rows };
      for (const note of notes) log.add({ file, ...note });
    } catch (err) {
      if (!(err instanceof IngestError)) throw err;
      failures.push(err.message);
    }
  }
  if (failures.length) throw new IngestError(failures.join("\n\n"));
  return tables;
}
