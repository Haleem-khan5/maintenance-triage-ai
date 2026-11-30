/** Every data problem found while loading, with what was done about it. */
import type { Cleaned } from "../domain/values";
import type { MappedRow } from "./table";

export type Issue = {
  file: string;
  /** Row number counting the header as row 1; 0 means the whole file. */
  row: number;
  field: string;
  raw: string;
  problem: string;
  resolution: string;
};

export class IssueLog {
  readonly entries: Issue[] = [];

  add(issue: Issue) {
    this.entries.push(issue);
  }

  missing(file: string, row: number, field: string, resolution: string, raw = "") {
    this.add({ file, row, field, raw, problem: "value missing", resolution });
  }

  /** Runs a cleaner on one cell and records whatever it had to say. */
  clean<T>(file: string, row: MappedRow, field: string, cleaner: (raw: string | undefined) => Cleaned<T>) {
    const raw = row.get(field);
    const { value, note } = cleaner(raw);
    if (note) {
      const resolution = value === null ? "stored as NULL" : "stored the normalized value";
      this.add({ file, row: row.sourceRow, field, raw: raw ?? "", problem: note, resolution });
    }
    return value;
  }
}
