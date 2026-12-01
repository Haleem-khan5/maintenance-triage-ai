/** Finds the four datasets in a folder, whatever the files are called, and reads the optional override file. */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, extname, join, relative, resolve, sep } from "node:path";
import { z } from "zod";
import { ASSOCIATION_COLUMNS, ESTIMATE_COLUMNS, REQUEST_COLUMNS, VENDOR_COLUMNS } from "./columns";
import { IngestError } from "./errors";
import { SUPPORTED_EXTENSIONS } from "./read";

export const DATASETS = {
  associations: { pattern: /associations?|hoas|communit(y|ies)/, columns: ASSOCIATION_COLUMNS },
  vendors: { pattern: /vendors?|contractors?|suppliers?/, columns: VENDOR_COLUMNS },
  requests: { pattern: /requests?|messages|inbox|tickets/, columns: REQUEST_COLUMNS },
  estimates: { pattern: /estimates?|quotes?|bids/, columns: ESTIMATE_COLUMNS },
} as const;
export type Dataset = keyof typeof DATASETS;
const NAMES = Object.keys(DATASETS) as Dataset[];

export const OVERRIDE_FILE = "columns.override.json";

const perDataset = <T extends z.ZodType>(value: (name: Dataset) => T) =>
  z.strictObject(Object.fromEntries(NAMES.map((n) => [n, value(n).optional()])) as Record<Dataset, z.ZodOptional<T>>);

const OverrideSchema = z.strictObject({
  files: perDataset(() => z.string()).optional(),
  columns: perDataset((n) =>
    z.strictObject(Object.fromEntries(Object.keys(DATASETS[n].columns).map((f) => [f, z.string().optional()]))),
  ).optional(),
});
export type Overrides = z.infer<typeof OverrideSchema>;

export function readOverrides(dataDir: string): Overrides {
  const path = join(dataDir, OVERRIDE_FILE);
  if (!existsSync(path)) return {};
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(path, "utf8"));
  } catch (err) {
    throw new IngestError(`${OVERRIDE_FILE} is not valid JSON: ${(err as Error).message}`);
  }
  const parsed = OverrideSchema.safeParse(json);
  if (!parsed.success) {
    throw new IngestError(
      `${OVERRIDE_FILE} is invalid: ${parsed.error.issues.map((i) => `${i.path.join(".") || "file"}: ${i.message}`).join("; ")}`,
    );
  }
  return parsed.data;
}

function walk(dir: string, depth = 0): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    // Skips hidden files and the "~$name.xlsx" lock files Excel leaves behind.
    // The data pack also carries the other option's folder, which this project does not use.
    if (/^(\.|~\$)/.test(entry.name) || entry.name === "node_modules") return [];
    if (entry.isDirectory() && /^option[_ -]?b(?![a-z])/i.test(entry.name)) return [];
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return depth < 3 ? walk(path, depth + 1) : [];
    return entry.isFile() &&
      SUPPORTED_EXTENSIONS.includes(extname(entry.name).toLowerCase()) &&
      entry.name !== OVERRIDE_FILE
      ? [path]
      : [];
  });
}

export function discover(dataDir: string, overrides: Overrides = {}): Record<Dataset, string> {
  if (!existsSync(dataDir) || !statSync(dataDir).isDirectory())
    throw new IngestError(`Data folder "${dataDir}" does not exist.`);
  const files = walk(dataDir);
  const problems: string[] = [];
  const found = {} as Record<Dataset, string>;
  for (const dataset of NAMES) {
    const chosen = overrides.files?.[dataset];
    if (chosen) {
      const path = resolve(dataDir, chosen);
      if (!path.startsWith(resolve(dataDir) + sep) || !existsSync(path))
        problems.push(`${dataset}: "${chosen}" is not a file inside the data folder`);
      else found[dataset] = path;
      continue;
    }
    const stem = (p: string) => basename(p, extname(p)).toLowerCase();
    const exact = files.filter((f) => stem(f) === dataset);
    // Only whole words in the file name count, so "work_orders" never passes as another dataset.
    const loose = files.filter((f) =>
      stem(f)
        .split(/[^a-z]+/)
        .some((w) => new RegExp(`^(${DATASETS[dataset].pattern.source})$`).test(w)),
    );
    const matches = exact.length ? exact : loose;
    if (matches.length === 1) found[dataset] = matches[0];
    else if (!matches.length) problems.push(`${dataset}: no file found`);
    else problems.push(`${dataset}: several files match (${matches.map((m) => relative(dataDir, m)).join(", ")})`);
  }
  const claimed = Object.values(found);
  if (new Set(claimed).size !== claimed.length) problems.push("one file matched two datasets");
  if (problems.length) {
    throw new IngestError(
      `Could not identify the input files in "${dataDir}":\n - ${problems.join("\n - ")}\n` +
        `Supported types: ${SUPPORTED_EXTENSIONS.join(" ")}. To pick a file by hand, add to ${OVERRIDE_FILE}: {"files":{"requests":"path/in/folder.csv"}}`,
    );
  }
  return found;
}
