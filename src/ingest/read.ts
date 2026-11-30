/** Turns a CSV/TSV/delimited text, JSON, JSON Lines or .xlsx file into rows of strings. */
import { readFileSync, statSync } from "node:fs";
import { basename, extname } from "node:path";
import { parse } from "csv-parse/sync";
import readXlsxFile from "read-excel-file/node";
import { IngestError } from "./errors";

export const SUPPORTED_EXTENSIONS = [".csv", ".tsv", ".txt", ".psv", ".json", ".jsonl", ".ndjson", ".xlsx"];
export const MAX_FILE_BYTES = 20 * 1024 * 1024;

/** warnings apply only if this reading is the one chosen. */
export type Sheet = { label: string; records: string[][]; warnings?: string[] };
/** A delimiter the file could not be parsed with. If it is the file's real one, the file is broken. */
export type Failed = { delimiter: string; error: string; lines: string[] };
/** A text file may be read with several delimiters; the caller picks the reading whose headers make sense. */
export type Candidates = { sheets: Sheet[]; notes: string[]; failed?: Failed[] };

export async function readSource(path: string): Promise<Candidates> {
  const name = basename(path);
  const size = statSync(path).size;
  if (size === 0) throw new IngestError(`${name} is empty.`);
  if (size > MAX_FILE_BYTES) throw new IngestError(`${name} is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.`);
  const bytes = readFileSync(path);

  if (bytes.subarray(0, 4).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]))) {
    throw new IngestError(`${name} is an old-style .xls (or password-protected) workbook. Save it as .xlsx or CSV.`);
  }
  if (bytes.subarray(0, 4).toString("latin1") === "%PDF") throw new IngestError(`${name} is a PDF, not a table.`);
  // Content decides over extension: a workbook renamed to .csv is still a workbook.
  if (bytes.subarray(0, 2).toString("latin1") === "PK") return readWorkbook(path, name);
  if (extname(path).toLowerCase() === ".xlsx") throw new IngestError(`${name} is not a valid .xlsx workbook.`);

  const { text, notes } = decode(bytes, name);
  if (!text.trim()) throw new IngestError(`${name} contains only blank space.`);
  const trimmed = text.trimStart();
  if (/^</.test(trimmed)) throw new IngestError(`${name} looks like HTML or XML (a saved web page?), not a table.`);
  const extension = extname(path).toLowerCase();
  if (/^[[{]/.test(trimmed) || [".json", ".jsonl", ".ndjson"].includes(extension)) {
    return { sheets: [{ label: name, records: readJson(text, name) }], notes };
  }
  return { ...readDelimited(text, name), notes };
}

export function decode(bytes: Buffer, name: string): { text: string; notes: string[] } {
  const notes: string[] = [];
  let text: string;
  if (bytes[0] === 0xff && bytes[1] === 0xfe) text = new TextDecoder("utf-16le").decode(bytes);
  else if (bytes[0] === 0xfe && bytes[1] === 0xff) text = new TextDecoder("utf-16be").decode(bytes);
  else {
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      text = new TextDecoder("windows-1252").decode(bytes);
      notes.push("file is not valid UTF-8; read as Windows-1252. Check accented characters");
    }
  }
  if (text.includes("\u0000")) throw new IngestError(`${name} is a binary file, not text.`);
  if (text.includes("�")) notes.push("file contains unreadable replacement characters from an earlier bad export");
  return { text: text.replace(/^\uFEFF/, ""), notes };
}

function readDelimited(text: string, name: string): { sheets: Sheet[]; failed: Failed[] } {
  const sheets: Sheet[] = [];
  const failed: Failed[] = [];
  const lines = text
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .slice(0, 10);
  for (const [delimiter, label] of [
    [",", "comma"],
    [";", "semicolon"],
    ["\t", "tab"],
    ["|", "pipe"],
  ]) {
    const options = {
      delimiter,
      skip_empty_lines: true,
      skip_records_with_empty_values: true,
      relax_column_count: true,
      trim: true,
    };
    try {
      sheets.push({ label: `${label}-separated`, records: parse(text, options) });
    } catch (err) {
      // A stray quote inside a value (5" pipe) is recoverable. An unterminated quote is not:
      // it would silently swallow the rows after it.
      const message = err instanceof Error ? err.message : String(err);
      if (/INVALID_OPENING_QUOTE|Invalid Opening Quote/i.test(message)) {
        try {
          sheets.push({
            label: `${label}-separated`,
            records: parse(text, { ...options, relax_quotes: true }),
            warnings: ["a stray quote character was kept as ordinary text; check the affected rows"],
          });
          continue;
        } catch {
          /* reported below */
        }
      }
      failed.push({ delimiter, error: message, lines });
    }
  }
  if (!sheets.length)
    throw new IngestError(`${name} could not be parsed (check for an unclosed quote). ${failed[0]?.error}`);
  return { sheets, failed };
}

function flatten(value: unknown, prefix: string, out: Record<string, string>) {
  if (value === null || value === undefined) out[prefix] = "";
  else if (Array.isArray(value)) {
    if (value.some((v) => typeof v === "object" && v !== null)) out[prefix] = JSON.stringify(value);
    else out[prefix] = value.join("; ");
  } else if (typeof value === "object") {
    for (const [k, v] of Object.entries(value)) flatten(v, prefix ? `${prefix}_${k}` : k, out);
  } else out[prefix] = String(value);
}

function readJson(text: string, name: string): string[][] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (whole) {
    try {
      data = text
        .split(/\r?\n/)
        .filter((l) => l.trim())
        .map((line, i) => {
          try {
            return JSON.parse(line);
          } catch {
            throw new IngestError(`${name}: line ${i + 1} is not valid JSON.`);
          }
        });
    } catch (lines) {
      if (/^\s*\{[^\n]*\}\s*(\n|$)/.test(text)) throw lines;
      throw new IngestError(`${name} is not valid JSON: ${(whole as Error).message}`);
    }
  }
  if (!Array.isArray(data)) {
    const arrays = Object.values(data as object).filter(Array.isArray);
    data = arrays.length === 1 ? arrays[0] : [data];
  }
  const objects = (data as unknown[]).map((item, i) => {
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      throw new IngestError(`${name}: record ${i + 1} is not an object.`);
    }
    const out: Record<string, string> = {};
    flatten(item, "", out);
    return out;
  });
  const header = [...new Set(objects.flatMap((o) => Object.keys(o)))];
  return [header, ...objects.map((o) => header.map((h) => (o[h] ?? "").trim()))];
}

function excelCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) {
    const iso = value.toISOString();
    const time = iso.slice(11, 16);
    return time === "00:00" ? iso.slice(0, 10) : `${iso.slice(0, 10)} ${time}`;
  }
  // Excel stores 450.1 as 450.10000000000002.
  if (typeof value === "number")
    return String(Math.abs(value * 100 - Math.round(value * 100)) < 1e-6 ? Math.round(value * 100) / 100 : value);
  return String(value).trim();
}

async function readWorkbook(path: string, name: string): Promise<Candidates> {
  let workbook: Awaited<ReturnType<typeof readXlsxFile>>;
  try {
    workbook = await readXlsxFile(path);
  } catch (err) {
    throw new IngestError(`${name} could not be opened as an .xlsx workbook: ${(err as Error).message}`);
  }
  const sheets = workbook
    .map((s) => ({
      label: `sheet "${s.sheet}"`,
      records: s.data.map((row) => row.map(excelCell)).filter((row) => row.some(Boolean)),
    }))
    .filter((s) => s.records.length);
  if (!sheets.length) throw new IngestError(`${name} has no data in any sheet.`);
  return { sheets, notes: [] };
}
