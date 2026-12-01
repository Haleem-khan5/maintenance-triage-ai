import { AS_OF } from "../domain/taxonomy";

export type VendorRow = {
  sourceRow: number;
  name: string;
  phone: string | null;
  email: string | null;
  trades: string[];
  cities: string[];
  insuranceExpires: string | null;
};

export type MergedVendor = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  insuranceExpires: string | null;
  insuranceStatus: "known" | "missing" | "conflicting";
  trades: string[];
  cities: string[];
  sourceRows: number[];
};

export type VendorIssue = { sourceRow: number; field: string; rawValue: string; problem: string; resolution: string };

const LOOKALIKE_PREFIX = 9;
const LEGAL = new Set(["inc", "incorporated", "llc", "co", "company", "corp", "corporation", "ltd", "the", "and"]);

export const vendorNameKey = (name: string) =>
  name
    .toLowerCase()
    .replace(/\bl\.l\.c\.?/g, "llc")
    .replace(/\boc\b/g, "orange county")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((w) => w && !LEGAL.has(w))
    .join(" ");

const shared = (a: string | null, b: string | null) => a !== null && a === b;
const differ = (a: string | null, b: string | null) => a !== null && b !== null && a !== b;

/** Ignores spacing, so "AquaPro" and "Aqua Pro" compare as the same name. */
const compactName = (name: string) => vendorNameKey(name).replace(/ /g, "");

/**
 * Same company when the normalized name matches and the contact details do not both contradict it,
 * or when a contact detail matches and one name contains the other. A similar name alone never merges.
 */
export function sameVendor(a: VendorRow, b: VendorRow): boolean {
  const [ka, kb] = [vendorNameKey(a.name), vendorNameKey(b.name)];
  if (compactName(a.name) === compactName(b.name)) return !(differ(a.phone, b.phone) && differ(a.email, b.email));
  const contact = shared(a.phone, b.phone) || shared(a.email, b.email);
  const [short, long] = ka.length <= kb.length ? [ka, kb] : [kb, ka];
  return contact && short.length >= 5 && ` ${long} `.includes(` ${short} `);
}

export function mergeVendors(rows: VendorRow[]) {
  const issues: VendorIssue[] = [];
  const groups: VendorRow[][] = [];
  for (const row of rows) {
    const group = groups.find((g) => g.some((other) => sameVendor(other, row)));
    if (group) group.push(row);
    else groups.push([row]);
  }

  const usedIds = new Set<string>();
  const vendors: MergedVendor[] = groups.map((group) => {
    const name = [...group].sort((a, b) => b.name.length - a.name.length || a.sourceRow - b.sourceRow)[0].name;
    let id = vendorNameKey(name).replace(/ /g, "-") || `row-${group[0].sourceRow}`;
    if (usedIds.has(id)) id = `${id}-${group[0].sourceRow}`;
    usedIds.add(id);

    const dates = [...new Set(group.map((r) => r.insuranceExpires).filter((d): d is string => d !== null))].sort();
    let insuranceStatus: MergedVendor["insuranceStatus"] = "known";
    let insuranceExpires: string | null = dates[0] ?? null;
    if (dates.length === 0) insuranceStatus = "missing";
    else if (dates.some((d) => d >= AS_OF) !== dates.every((d) => d >= AS_OF)) {
      insuranceStatus = "conflicting";
      insuranceExpires = null;
    }

    const contact = (key: "phone" | "email") => {
      const values = [...new Set(group.map((r) => r[key]).filter((v): v is string => v !== null))];
      if (values.length > 1) {
        issues.push({
          sourceRow: group[0].sourceRow,
          field: key,
          rawValue: values.join(" / "),
          problem: `duplicate records for "${name}" disagree on ${key}`,
          resolution: "kept the first value; all raw rows retained in vendor_source_rows",
        });
      }
      return values[0] ?? null;
    };

    if (group.length > 1) {
      issues.push({
        sourceRow: group[0].sourceRow,
        field: "vendor_name",
        rawValue: group.map((r) => r.name).join(" / "),
        problem: `duplicate vendor records (rows ${group.map((r) => r.sourceRow).join(", ")})`,
        resolution: `merged into "${name}"; trades and cities combined`,
      });
    }
    if (insuranceStatus === "conflicting") {
      issues.push({
        sourceRow: group[0].sourceRow,
        field: "insurance_expiration",
        rawValue: dates.join(" / "),
        problem: `duplicate records for "${name}" disagree on whether insurance is valid on ${AS_OF}`,
        resolution: "marked conflicting; vendor is not eligible until a person confirms",
      });
    } else if (dates.length > 1) {
      issues.push({
        sourceRow: group[0].sourceRow,
        field: "insurance_expiration",
        rawValue: dates.join(" / "),
        problem: `duplicate records for "${name}" have different insurance dates`,
        resolution: "kept the earlier date; both give the same eligibility",
      });
    }
    if (insuranceStatus === "missing") {
      issues.push({
        sourceRow: group[0].sourceRow,
        field: "insurance_expiration",
        rawValue: "",
        problem: `no insurance date for "${name}"`,
        resolution: "kept as missing; vendor is not eligible",
      });
    }

    return {
      id,
      name,
      phone: contact("phone"),
      email: contact("email"),
      insuranceExpires,
      insuranceStatus,
      trades: [...new Set(group.flatMap((r) => r.trades))].sort(),
      cities: [...new Set(group.flatMap((r) => r.cities))].sort(),
      sourceRows: group.map((r) => r.sourceRow),
    };
  });

  // Look-alikes that stayed separate are worth a person's eye. A first word that many vendors
  // share (a city or county, say) says nothing, so the first distinctive word is compared.
  const words = vendors.map((v) => vendorNameKey(v.name).split(" "));
  const tooCommon = (w: string) => words.filter((all) => all.includes(w)).length > Math.max(3, vendors.length / 3);
  const lead = words.map((all) => all.find((w) => !tooCommon(w)));
  for (let i = 0; i < vendors.length; i++) {
    for (let j = i + 1; j < vendors.length; j++) {
      // "Greenline Landscaping" and "Green Line Landscape" share no first word but are plainly alike.
      const [x, y] = [compactName(vendors[i].name), compactName(vendors[j].name)];
      const samePrefix = x.slice(0, LOOKALIKE_PREFIX) === y.slice(0, LOOKALIKE_PREFIX) && !tooCommon(words[i][0]);
      if ((lead[i] && lead[i] === lead[j]) || samePrefix) {
        issues.push({
          sourceRow: vendors[j].sourceRows[0],
          field: "vendor_name",
          rawValue: `${vendors[i].name} / ${vendors[j].name}`,
          problem: "similar vendor names",
          resolution: "kept as separate companies (not enough evidence they are one)",
        });
      }
    }
  }
  return { vendors, issues };
}

/** Maps a free-text vendor name (e.g. on an estimate) to exactly one vendor, or none. */
export function matchVendorName(name: string, vendors: { id: string; names: string[] }[]): string | null {
  const key = compactName(name);
  const hits = vendors.filter((v) => v.names.some((n) => compactName(n) === key));
  return hits.length === 1 ? hits[0].id : null;
}
