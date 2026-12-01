import { createHash } from "node:crypto";
import { AS_OF, MAX_MESSAGE_CHARS } from "../../domain/taxonomy";
import { cleanText, parseAddress } from "../../domain/values";
import type { IssueLog } from "../issue-log";
import { parseDateTime, parseEmail, parsePhone, type ParsedDateTime } from "../normalize";
import type { MappedRow } from "../table";
import type { AssociationRecord } from "./associations";

export type RequestRecord = {
  id: string;
  sourceRow: number;
  /** Local wall-clock time, with an offset only when the file gave one. */
  receivedLocal: string | null;
  hasOffset: boolean;
  /** Set when the received time had to be interpreted; a person should confirm it. */
  receivedNote: string | null;
  channel: string | null;
  name: string | null;
  email: string | null;
  phone: string | null;
  code: string | null;
  codeRaw: string | null;
  address: string | null;
  message: string;
  raw: Record<string, string>;
};

type Context = { file: string; log: IssueLog; associations: AssociationRecord[] };

/** Parses every row and settles repeated ids: identical rows load once, different ones both load. */
export function parseRequests(
  rows: MappedRow[],
  file: string,
  log: IssueLog,
  associations: AssociationRecord[],
): RequestRecord[] {
  const byId = new Map<string, RequestRecord>();
  for (const row of rows) {
    const request = parseRow(row, { file, log, associations });
    const existing = byId.get(request.id);
    if (existing) {
      const repeat = { file, row: row.sourceRow, field: "id", raw: request.id };
      if (JSON.stringify(existing.raw) === JSON.stringify(request.raw)) {
        log.add({ ...repeat, problem: "exact duplicate row", resolution: "loaded once" });
        continue;
      }
      request.id = `${request.id}-row${row.sourceRow}`;
      log.add({
        ...repeat,
        problem: "same request id used for different content",
        resolution: `loaded as ${request.id}`,
      });
    }
    byId.set(request.id, request);
  }
  return [...byId.values()];
}

function parseRow(row: MappedRow, context: Context): RequestRecord {
  const message = parseMessage(row, context);
  const id = parseId(row, context);
  if (!message) context.log.missing(context.file, row.sourceRow, "message", "kept empty; flagged for human review");
  const when = parseReceived(row, context);
  const sender = parseSender(row, context);
  const { code, codeRaw } = parseAssociationCode(row, context);
  const address = parseStreetAddress(row, context, code);
  return {
    id,
    sourceRow: row.sourceRow,
    receivedLocal: when ? `${when.date} ${when.time ?? "00:00"}${when.offset ?? ""}` : null,
    hasOffset: Boolean(when?.offset),
    receivedNote: when?.note ?? null,
    channel:
      cleanText(row.get("channel"))
        ?.toLowerCase()
        .replace(/[\s-]+/g, "_") ?? null,
    ...sender,
    code,
    codeRaw,
    address,
    message,
    raw: row.raw,
  };
}

function parseMessage(row: MappedRow, { file, log }: Context): string {
  // Postgres rejects NUL; other control characters are noise from bad exports.
  // eslint-disable-next-line no-control-regex
  const message = (row.get("message") ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ").trim();
  if (message.length > MAX_MESSAGE_CHARS) {
    log.add({
      file,
      row: row.sourceRow,
      field: "message",
      raw: `${message.length} characters`,
      problem: "unusually long message",
      resolution: `kept in full; only the first ${MAX_MESSAGE_CHARS} characters are read, and the row is flagged`,
    });
  }
  return message;
}

function parseId(row: MappedRow, { file, log }: Context): string {
  const given = cleanText(row.get("id"));
  if (given) return given;
  // Derived from the contents, so loading the same file again gives the same id.
  const id = `GEN-${createHash("sha256").update(JSON.stringify(row.raw)).digest("hex").slice(0, 10)}`;
  log.missing(file, row.sourceRow, "id", `generated stable id ${id} from the row contents`);
  return id;
}

type Received = ParsedDateTime & { note: string | null };

function parseReceived(row: MappedRow, { file, log }: Context): Received | null {
  let when = log.clean(file, row, "received", parseDateTime);
  const raw = row.get("received") ?? "";
  const cell = { file, row: row.sourceRow, field: "received", raw };
  let note: string | null = null;

  // A message cannot arrive after the day the backlog is processed. If only the day-first reading is
  // possible, use it, and have a person confirm.
  const swapped = when && when.date > AS_OF ? readDayFirst(raw) : null;
  if (swapped && swapped.date <= AS_OF) {
    note = `"${raw}" was read as ${swapped.date} (day/month), because month/day would be after ${AS_OF}.`;
    log.add({
      ...cell,
      problem: "month/day reading is after the processing date",
      resolution: `read as ${swapped.date}; flagged`,
    });
    when = swapped;
  }
  if (when && when.date > AS_OF) {
    const resolution = "kept; the row is flagged for human review";
    log.add({ ...cell, problem: `received after the processing date ${AS_OF}`, resolution });
  }
  if (!when)
    log.missing(file, row.sourceRow, "received_at", "kept NULL; ordered last and flagged", row.get("received"));
  else if (!when.time) log.add({ ...cell, problem: "date has no time", resolution: "stored as midnight Pacific time" });
  return when ? { ...when, note } : null;
}

function readDayFirst(raw: string): ParsedDateTime | null {
  const match = raw.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})(.*)$/);
  return match ? parseDateTime(`${match[2]}/${match[1]}/${match[3]}${match[4]}`).value : null;
}

function parseSender(row: MappedRow, { file, log }: Context) {
  const contact = row.get("senderContact");
  const contactIsEmail = contact?.includes("@");
  let email = log.clean(file, row, "senderEmail", parseEmail);
  let phone = log.clean(file, row, "senderPhone", parsePhone);
  if (!email && contactIsEmail) email = log.clean(file, row, "senderContact", parseEmail);
  if (!phone && contact && !contactIsEmail) phone = log.clean(file, row, "senderContact", parsePhone);

  // A single "from" column sometimes holds an email address or phone number instead of a name.
  let name = cleanText(row.get("senderName"));
  if (name?.includes("@")) {
    email ??= parseEmail(name).value;
    name = name.match(/^(.*?)\s*</)?.[1]?.replace(/"/g, "") || null;
  } else if (name && parsePhone(name).value) {
    phone ??= parsePhone(name).value;
    name = null;
  }
  return { name, email, phone };
}

/** "mc-6", "MC 06" and "MC-06" are the same code: letters, then a number without leading zeros. */
const comparableCode = (code: string) =>
  code
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .replace(/(?<=\D)0+(?=\d)/, "");

function parseAssociationCode(row: MappedRow, { file, log, associations }: Context) {
  const codeRaw = cleanText(row.get("association"));
  const wanted = codeRaw ? comparableCode(codeRaw) : null;
  const match =
    associations.find((a) => comparableCode(a.code) === wanted) ??
    associations.find((a) => a.name.toLowerCase() === codeRaw?.toLowerCase());
  const code = match?.code ?? null;
  const cell = { file, row: row.sourceRow, field: "association_code", raw: codeRaw ?? "" };

  if (!codeRaw) {
    log.missing(file, row.sourceRow, "association_code", "kept NULL; engine tries to infer it from the street");
  } else if (!code) {
    const resolution = "stored NULL (raw value kept); engine tries the street";
    log.add({ ...cell, problem: "unknown association code", resolution });
  } else if (codeRaw !== code) {
    log.add({ ...cell, problem: "association code not in canonical form", resolution: `normalized to ${code}` });
  }
  return { code, codeRaw };
}

function parseStreetAddress(row: MappedRow, { file, log, associations }: Context, code: string | null): string | null {
  const address = cleanText(row.get("address"));
  const streets = associations.flatMap((a) => a.streets);
  const street = address ? parseAddress(address, streets).street : null;
  const owners = street ? associations.filter((a) => a.streets.includes(street)).map((a) => a.code) : [];
  if (code && owners.length && !owners.includes(code)) {
    log.add({
      file,
      row: row.sourceRow,
      field: "address",
      raw: address!,
      problem: `address is in ${owners.join("/")} but the record says ${code}`,
      resolution: "both kept; flagged for a person, with no vendor or approval until confirmed",
    });
  }
  if (!address) {
    log.missing(file, row.sourceRow, "address", "kept NULL");
  } else if (!street) {
    log.add({
      file,
      row: row.sourceRow,
      field: "address",
      raw: address,
      problem: "address matches no association street",
      resolution: "kept as written; cannot be used to verify the association",
    });
  }
  return address;
}
