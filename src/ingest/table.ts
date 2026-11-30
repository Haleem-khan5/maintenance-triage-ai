/** Finds the header row and maps whatever the columns are called onto our field names. */
import { basename } from "node:path";
import { IngestError } from "./errors";
import { readSource } from "./read";

export type Row = Record<string, string>;
export type ColumnSpec = Record<string, { aliases: string[]; required?: boolean }>;
export type MappedRow = { sourceRow: number; raw: Row; get: (field: string) => string | undefined };

const HEADER_SEARCH_DEPTH = 10;

export const headerKey = (h: string) =>
  h
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, "")
    .replace(/#/g, " number ")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

const WORD_FORMS: Record<string, string> = {
  assoc: "association",
  assn: "association",
  exp: "expiration",
  expiry: "expiration",
  expires: "expiration",
  expire: "expiration",
  expiring: "expiration",
  msg: "message",
  tel: "phone",
  telephone: "phone",
  mobile: "phone",
  amt: "amount",
  dt: "date",
  num: "number",
  no: "number",
  ins: "insurance",
  desc: "description",
  addr: "address",
  mail: "email",
  cities: "city",
  trades: "trade",
  streets: "street",
  services: "service",
  areas: "area",
  vendors: "vendor",
  units: "unit",
  notes: "note",
  names: "name",
};
const FILLER = new Set(["the", "of", "a", "e"]);

const tokens = (key: string) => {
  const words = key
    .replace(/e_mail/g, "email")
    .split("_")
    .filter(Boolean);
  return [...new Set(words.map((w) => WORD_FORMS[w] ?? w).filter((w) => !FILLER.has(w)))].sort();
};

export type Mapping = {
  columns: Record<string, number>;
  how: Record<string, "chosen by you" | "exact" | "similar">;
  ambiguous: Record<string, string[]>;
};

/** Tiers run in order, and a column claimed by an earlier tier cannot be claimed again. */
export function mapColumns(header: string[], spec: ColumnSpec, overrides: Record<string, string> = {}): Mapping {
  const keys = header.map(headerKey);
  const result: Mapping = { columns: {}, how: {}, ambiguous: {} };
  const used = new Set<number>();
  const claim = (field: string, index: number, how: Mapping["how"][string]) => {
    result.columns[field] = index;
    result.how[field] = how;
    used.add(index);
  };

  for (const [field, wanted] of Object.entries(overrides)) {
    const index = keys.indexOf(headerKey(wanted));
    if (index >= 0) claim(field, index, "chosen by you");
  }
  for (const [field, { aliases }] of Object.entries(spec)) {
    if (field in result.columns) continue;
    const index = aliases.map((a) => keys.findIndex((k, i) => k === a && !used.has(i))).find((i) => i >= 0);
    if (index !== undefined) claim(field, index, "exact");
  }

  const similar: ((header: string[], alias: string[]) => boolean)[] = [
    // Same words in any order or common abbreviation.
    (h, a) => h.join(" ") === a.join(" "),
    // Extra words around a specific (two or more word) alias.
    (h, a) => a.length >= 2 && a.every((w) => h.includes(w)),
  ];
  for (const test of similar) {
    const proposals = Object.entries(spec)
      .filter(([field]) => !(field in result.columns))
      .map(([field, { aliases }]) => ({
        field,
        indexes: keys
          .map((_, i) => i)
          .filter((i) => !used.has(i) && aliases.some((a) => test(tokens(keys[i]), tokens(a)))),
      }));
    for (const { field, indexes } of proposals) {
      const contested = indexes.length === 1 && proposals.filter((p) => p.indexes.includes(indexes[0])).length > 1;
      if (indexes.length === 1 && !contested && !used.has(indexes[0])) claim(field, indexes[0], "similar");
      else if (indexes.length) result.ambiguous[field] = indexes.map((i) => header[i]);
    }
  }
  for (const field of Object.keys(result.columns)) delete result.ambiguous[field];
  return result;
}

export type TableNote = { row: number; field: string; raw: string; problem: string; resolution: string };

/**
 * Reads one dataset. Nothing is inferred from cell values: if a required column cannot be identified
 * from its header, the load stops, because guessing a column would be worse than failing.
 */
export async function readTable(
  path: string,
  spec: ColumnSpec,
  options: { overrides?: Record<string, string>; allowEmpty?: boolean } = {},
) {
  const name = basename(path);
  const { sheets, notes: fileNotes, failed = [] } = await readSource(path);
  const scoreOf = (record: string[]) => {
    const mapping = mapColumns(record, spec, options.overrides);
    const required = Object.keys(spec).filter((f) => spec[f].required && f in mapping.columns).length;
    return { mapping, score: required * 100 + Object.keys(mapping.columns).length };
  };

  const readings = sheets.flatMap((sheet) =>
    sheet.records
      .slice(0, HEADER_SEARCH_DEPTH)
      .map((record, headerIndex) => ({ sheet, headerIndex, header: record, ...scoreOf(record) })),
  );
  if (!readings.length) throw new IngestError(`${name} has no rows.`);
  const best = readings.reduce((a, b) => (b.score > a.score ? b : a));
  const { header, mapping, headerIndex, sheet } = best;
  // If a delimiter that failed to parse explains the header better, that is the real format and the file is broken.
  for (const f of failed) {
    const naive = f.lines.map(
      (line) => scoreOf(line.split(f.delimiter).map((c) => c.trim().replace(/^"|"$/g, ""))).score,
    );
    if (Math.max(0, ...naive) > best.score)
      throw new IngestError(`${name} could not be parsed (check for an unclosed quote). ${f.error}`);
  }

  for (const [field, wanted] of Object.entries(options.overrides ?? {})) {
    if (mapping.how[field] !== "chosen by you") {
      throw new IngestError(
        `${name}: the override says "${field}" is in column "${wanted}", but there is no such column. Columns: ${header.join(" | ")}`,
      );
    }
  }
  const missing = Object.keys(spec).filter((f) => spec[f].required && !(f in mapping.columns));
  if (missing.length) {
    const hints = missing.map((f) =>
      mapping.ambiguous[f] ? `"${f}" could be any of: ${mapping.ambiguous[f].join(", ")}` : `"${f}" not found`,
    );
    throw new IngestError(
      `${name}: required column(s) missing: ${hints.join("; ")}.\nColumns read (${sheet.label}): ${header.join(" | ")}\n` +
        `Fix: name the column in columns.override.json next to the data, for example {"columns":{"<dataset>":{"${missing[0]}":"<your header>"}}}.`,
    );
  }

  const notes: TableNote[] = [];
  const note = (row: number, field: string, raw: string, problem: string, resolution: string) =>
    notes.push({ row, field, raw, problem, resolution });
  for (const text of [...fileNotes, ...(sheet.warnings ?? [])]) note(0, "file", "", text, "loaded as read");
  if (headerIndex > 0) note(0, "header", "", `${headerIndex} line(s) before the header row`, "skipped");
  const others = sheets.filter((s) => s !== sheet && s.label.startsWith("sheet"));
  if (others.length)
    note(
      0,
      "file",
      others.map((s) => s.label).join(", "),
      "workbook has other sheets",
      `only ${sheet.label} was loaded`,
    );

  for (const [field, how] of Object.entries(mapping.how)) {
    if (how !== "exact") {
      note(
        0,
        field,
        header[mapping.columns[field]],
        how === "similar" ? "column matched by a similar name" : "column chosen in columns.override.json",
        `used as "${field}"${how === "similar" ? "; confirm this is right" : ""}`,
      );
    }
  }
  for (const [field, candidates] of Object.entries(mapping.ambiguous)) {
    note(
      0,
      field,
      candidates.join(" | "),
      "several columns could hold this field",
      "none used; value treated as unknown",
    );
  }
  const repeated = header.filter((h, i) => h && header.indexOf(h) !== i);
  if (repeated.length)
    note(0, "header", repeated.join(" | "), "repeated column names", "the first matching column is used");
  const used = new Set(Object.values(mapping.columns));
  const unmapped = header.filter((h, i) => h && !used.has(i));
  if (unmapped.length)
    note(
      0,
      "header",
      unmapped.join(" | "),
      "columns not used by the model",
      "preserved in the raw JSON where the table has one",
    );

  const body = sheet.records.slice(headerIndex + 1);
  const rows: MappedRow[] = [];
  body.forEach((values, i) => {
    const sourceRow = headerIndex + i + 2;
    if (values.every((v) => !v)) return;
    if (values.length > 1 && values.join("\u0001") === header.join("\u0001")) {
      note(sourceRow, "row", "", "header row repeated inside the data", "skipped");
      return;
    }
    if (values.length !== header.length && sheet.label.endsWith("separated")) {
      note(
        sourceRow,
        "row",
        `${values.length} of ${header.length} columns`,
        "row has the wrong number of columns",
        "extra values ignored, missing values treated as unknown; check by hand",
      );
    }
    rows.push({
      sourceRow,
      raw: Object.fromEntries(header.map((h, j) => [h || `column_${j + 1}`, values[j] ?? ""])),
      get: (field) => (field in mapping.columns ? (values[mapping.columns[field]] ?? "") : undefined),
    });
  });

  if (!rows.length && !options.allowEmpty) throw new IngestError(`${name} has a header but no data rows.`);
  // A required column that is blank on every row almost always means the wrong column or a broken export.
  for (const field of Object.keys(spec).filter((f) => spec[f].required && f !== "limit" && f !== "insurance")) {
    if (rows.length > 1 && rows.every((r) => !r.get(field)?.trim())) {
      throw new IngestError(
        `${name}: column "${header[mapping.columns[field]]}" (used as "${field}") is empty on every row.`,
      );
    }
  }
  return { rows, notes };
}
