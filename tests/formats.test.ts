// The same data in different file types, encodings and layouts must load identically.
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parse } from "csv-parse/sync";
import writeXlsxFile from "write-excel-file/node";
import { describe, expect, it } from "vitest";
import { REQUEST_COLUMNS } from "../src/ingest/columns";
import { discover, readOverrides } from "../src/ingest/discover";
import { mapColumns, readTable } from "../src/ingest/table";

const source: string[][] = parse(readFileSync("fixtures/demo/option_a/requests.csv", "utf8"), { trim: true });
const [header, ...body] = source;
const folder = () => mkdtempSync(join(tmpdir(), "triage-"));
const file = (name: string, content: string | Buffer, dir = folder()) => {
  const path = join(dir, name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
  return path;
};
const delimited = (rows: string[][], d: string) =>
  rows.map((r) => r.map((v) => `"${v.replace(/"/g, '""')}"`).join(d)).join("\n");
const read = async (path: string) => {
  const table = await readTable(path, REQUEST_COLUMNS);
  const fields = ["id", "received", "channel", "senderName", "association", "address", "message"];
  return { ...table, data: table.rows.map((r) => fields.map((f) => r.get(f) ?? "")) };
};
const expected = async () => (await read("fixtures/demo/option_a/requests.csv")).data;
const objects = () => body.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i]])));

describe("any supported format loads the same", () => {
  it.each([
    ["semicolons", "requests.csv", () => delimited(source, ";")],
    ["tabs", "requests.tsv", () => delimited(source, "\t")],
    ["pipes", "requests.txt", () => delimited(source, "|")],
    [
      "Windows line endings and a byte-order mark",
      "requests.csv",
      () => "\uFEFF" + delimited(source, ",").replace(/\n/g, "\r\n"),
    ],
    ["UTF-16", "requests.csv", () => Buffer.from("\uFEFF" + delimited(source, "\t"), "utf16le")],
    [
      "a title above the header",
      "requests.csv",
      () => `Maintenance export\nGenerated 11/01/2026\n\n${delimited(source, ",")}`,
    ],
    [
      "a repeated header and blank rows",
      "requests.csv",
      () => delimited([header, ...body.slice(0, 5), header, header.map(() => ""), ...body.slice(5)], ","),
    ],
    ["a JSON array", "requests.json", () => JSON.stringify(objects())],
    ["wrapped JSON", "requests.json", () => JSON.stringify({ exported: "today", data: objects() })],
    [
      "JSON Lines",
      "requests.jsonl",
      () =>
        objects()
          .map((o) => JSON.stringify(o))
          .join("\n"),
    ],
  ])("%s", async (_, name, make) => {
    expect((await read(file(name, make()))).data).toEqual(await expected());
  });

  it("an Excel workbook, even when misnamed .csv", async () => {
    const rows = source.map((r) => r.map((value) => ({ value, type: String })));
    const buffer = await writeXlsxFile(rows).toBuffer();
    expect((await read(file("requests.xlsx", buffer))).data).toEqual(await expected());
    expect((await read(file("requests.csv", buffer))).data).toEqual(await expected());
  });

  it("nested JSON", async () => {
    const nested = [
      {
        requestId: "N-1",
        receivedAt: "2026-10-01",
        hoa: "X",
        sender: { name: "Jo", email: "jo@x.example" },
        messageText: "hi",
      },
    ];
    const table = await readTable(file("requests.json", JSON.stringify(nested)), REQUEST_COLUMNS);
    expect(["id", "senderName", "senderEmail", "message"].map((f) => table.rows[0].get(f))).toEqual([
      "N-1",
      "Jo",
      "jo@x.example",
      "hi",
    ]);
  });

  it("Windows-1252 accents, and says so", async () => {
    const text = "request_id,received_at,association_code,message\nA,2026-10-01,X,todavía sale agua";
    const table = await read(file("requests.csv", Buffer.from(text, "latin1")));
    expect(table.rows[0].get("message")).toBe("todavía sale agua");
    expect(table.notes.some((n) => /Windows-1252/.test(n.problem))).toBe(true);
  });

  it("renamed and reordered headers, reporting every guess", async () => {
    const renamed = [
      "Msg #",
      "Date Received",
      "Source",
      "Resident Name",
      "Sender E-mail",
      "Phone",
      "HOA",
      "Property Address",
      "Resident Message Text",
    ];
    const table = await read(file("requests.csv", delimited([renamed, ...body], ",")));
    expect(table.data).toEqual(await expected());
    expect(table.notes.filter((n) => n.problem === "column matched by a similar name").length).toBeGreaterThan(0);
  });
});

describe("warnings are only about the reading that was used", () => {
  it("a clean file raises none; a real stray quote raises one", async () => {
    expect((await read("fixtures/demo/option_a/requests.csv")).notes.filter((n) => n.field === "file")).toEqual([]);
    const stray = await read(
      file("requests.csv", 'request_id,received_at,association_code,message\nA,2026-10-01,X,a 5" pipe broke'),
    );
    expect(stray.rows[0].get("message")).toBe('a 5" pipe broke');
    expect(stray.notes.some((n) => /stray quote/.test(n.problem))).toBe(true);
  });
});

describe("bad input stops with a clear message", () => {
  const rejects = (name: string, content: string | Buffer, message: RegExp) =>
    expect(readTable(file(name, content), REQUEST_COLUMNS)).rejects.toThrow(message);
  it("empty or blank files", async () => {
    await rejects("requests.csv", "", /empty/);
    await rejects("requests.csv", "  \n\n", /blank/);
    await rejects("requests.csv", header.join(","), /no data rows/);
  });
  it("unsupported content", async () => {
    await rejects("requests.csv", "%PDF-1.7 ...", /PDF/);
    await rejects("requests.csv", "<html><body>Sign in</body></html>", /HTML/);
    await rejects("requests.csv", Buffer.from([0x41, 0, 0x42, 0, 0, 1]), /binary/);
    await rejects("requests.xlsx", "just text", /not a valid/);
    await rejects("requests.xlsx", Buffer.from("PK\u0003\u0004 broken"), /could not be opened/);
    await rejects("requests.csv", Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 1]), /old-style/);
  });
  it("broken CSV or JSON", async () => {
    await rejects(
      "requests.csv",
      `${header.join(",")}\nA,2026-10-01,email,x,,,X,y,"never closed\nB,2026-10-02,email,x,,,X,y,z`,
      /unclosed quote/,
    );
    await rejects("requests.json", '[{"request_id": 1', /not valid JSON/);
    await rejects("requests.jsonl", '{"request_id":"a"}\n{oops', /line 2/);
    await rejects("requests.json", "[1,2]", /not an object/);
  });
  it("missing or empty required columns", async () => {
    await rejects("requests.csv", "request_id,received_at,association_code\n1,2026-10-01,X", /"message" not found/);
    await rejects(
      "requests.csv",
      "request_id,received_at,association_code,message\n1,2026-10-01,X,\n2,2026-10-02,X,",
      /empty on every row/,
    );
  });
});

describe("column matching does not guess", () => {
  it("leaves an ambiguous column unmapped", () => {
    const mapping = mapColumns(["resident message text", "staff message text"], {
      message: { aliases: ["message_text"], required: true },
    });
    expect(mapping.columns).toEqual({});
    expect(mapping.ambiguous.message).toHaveLength(2);
  });
  it("lets an override file settle it, and rejects typos in that file", async () => {
    const path = file("requests.csv", "request_id,received_at,association_code,Body A,Body B\n1,2026-10-01,X,no,yes");
    const table = await readTable(path, REQUEST_COLUMNS, { overrides: { message: "Body B" } });
    expect(table.rows[0].get("message")).toBe("yes");
    await expect(readTable(path, REQUEST_COLUMNS, { overrides: { message: "Nope" } })).rejects.toThrow(
      /no such column/,
    );
    const dir = folder();
    file("columns.override.json", '{"columns":{"requests":{"mesage":"Body B"}}}', dir);
    expect(() => readOverrides(dir)).toThrow(/invalid/);
  });
});

describe("finding files", () => {
  it("accepts differently named and nested files and ignores unrelated ones", () => {
    const dir = folder();
    for (const name of [
      "HOA Associations (1).xlsx",
      "x/Vendor_List.csv",
      "y/maintenance-requests.json",
      "y/Vendor-Quotes.tsv",
      "work_orders.csv",
      "~$requests.xlsx",
      "notes.pdf",
    ])
      file(name, "a", dir);
    // "Vendor-Quotes" matches two datasets, which must be reported rather than guessed.
    expect(() => discover(dir)).toThrow(/vendors: several files match/);
    const found = discover(dir, { files: { vendors: "x/Vendor_List.csv" } });
    expect(Object.values(found).map((p) => p.slice(dir.length + 1))).toEqual([
      "HOA Associations (1).xlsx",
      "x/Vendor_List.csv",
      "y/maintenance-requests.json",
      "y/Vendor-Quotes.tsv",
    ]);
  });
  it("names every missing file, and refuses paths outside the folder", () => {
    expect(() => discover(folder())).toThrow(/associations: no file found[\s\S]*estimates: no file found/);
    expect(() => discover(folder(), { files: { requests: "../../etc/hosts" } })).toThrow(/not a file inside/);
    expect(() => discover("/no/such/folder")).toThrow(/does not exist/);
  });
});
