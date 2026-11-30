/**
 * Small parsers that both the loader and the business rules need.
 * Each cleaner returns the cleaned value (or null = unknown) plus a note when something was off.
 */
export type Cleaned<T> = { value: T | null; note?: string };

const BLANK = /^(|n\/?a|none|null|nil|tbd|unknown|pending|-+|—|\?+)$/i;
export const isBlank = (s: string | undefined | null) => s == null || BLANK.test(s.trim());

export function cleanText(s: string | undefined | null): string | null {
  return isBlank(s) ? null : s!.trim().replace(/\s+/g, " ");
}

export function parseMoney(raw: string | undefined): Cleaned<number> {
  if (isBlank(raw)) return { value: null };
  let s = raw!
    .trim()
    .replace(/^(usd|us(?=\$))\s*/i, "")
    .replace(/\s*usd$/i, "")
    .replace(/\$/g, "")
    .trim();
  let multiplier = 1;
  if (/^[\d.,]+\s*k$/i.test(s)) {
    multiplier = 1000;
    s = s.replace(/\s*k$/i, "");
  }
  if (!/^(\d{1,3}(,\d{3})+|\d+)(\.\d{1,2})?$/.test(s)) {
    return { value: null, note: "not a single unambiguous amount; treated as unknown" };
  }
  const cents = Math.round(Number(s.replace(/,/g, "")) * multiplier * 100);
  return { value: cents, note: multiplier > 1 ? "expanded 'k' shorthand" : undefined };
}

/** The marker for a vendor who states county-wide coverage. */
export const COUNTYWIDE = "*";

const SUFFIXES: Record<string, string> = {
  st: "street",
  ave: "avenue",
  av: "avenue",
  rd: "road",
  dr: "drive",
  ln: "lane",
  ct: "court",
  cir: "circle",
  blvd: "boulevard",
  pl: "place",
  ter: "terrace",
  pkwy: "parkway",
  wy: "way",
  hwy: "highway",
  trl: "trail",
};

export function streetKey(raw: string): string {
  const words = raw.toLowerCase().replace(/[.,]/g, " ").split(/\s+/).filter(Boolean);
  return words.map((w, i) => (i > 0 && SUFFIXES[w]) || w).join(" ");
}

export type ParsedAddress = { number: string | null; street: string | null; unit: string | null };

/** Finds the first known community street inside a free-form address. */
export function parseAddress(address: string | null, knownStreets: string[]): ParsedAddress {
  if (!address) return { number: null, street: null, unit: null };
  const unit = address.match(/(?:\b(?:unit|apt|apartment|suite|ste)\b\.?\s*#?\s*|#\s*)([a-z0-9-]+)/i)?.[1] ?? null;
  const key = ` ${streetKey(address.replace(/#/g, " # "))} `;
  const street = [...knownStreets].sort((a, b) => b.length - a.length).find((s) => key.includes(` ${s} `)) ?? null;
  const number = address.match(/^\s*(\d+)\b/)?.[1] ?? null;
  return { number, street, unit: unit?.toLowerCase() ?? null };
}
