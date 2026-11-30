/** Cleaners used only while loading files: dates, phones, emails, cities and lists. */
import { COUNTYWIDE, isBlank, type Cleaned } from "../domain/values";

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

export type ParsedDateTime = { date: string; time: string | null; offset: string | null };

export function parseDateTime(raw: string | undefined): Cleaned<ParsedDateTime> {
  if (isBlank(raw)) return { value: null };
  let s = raw!.trim().replace(/^(mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,?\s+/i, "");
  const zone = s.match(/\s+(P[SD]T)$/i);
  if (zone) s = `${s.slice(0, zone.index)} ${zone[1].toUpperCase() === "PDT" ? "-07:00" : "-08:00"}`;
  const serial = s.match(/^(\d{5})(\.\d+)?$/);
  if (serial && +serial[1] >= 40000 && +serial[1] <= 60000) {
    const at = new Date(Date.UTC(1899, 11, 30) + Math.round(Number(s) * 1440) * 60_000).toISOString();
    return {
      value: { date: at.slice(0, 10), time: serial[2] ? at.slice(11, 16) : null, offset: null },
      note: "read as an Excel serial date",
    };
  }
  if (/^(1[5-9]\d{8})(\d{3})?$/.test(s)) {
    const at = new Date(s.length === 13 ? Number(s) : Number(s) * 1000).toISOString();
    return { value: { date: at.slice(0, 10), time: at.slice(11, 16), offset: "Z" }, note: "read as a Unix timestamp" };
  }
  let y: number, m: number, d: number;
  let rest = "";
  let note: string | undefined;
  let match: RegExpMatchArray | null;

  if ((match = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(.*)$/))) {
    [y, m, d] = [+match[1], +match[2], +match[3]];
    rest = match[4];
  } else if ((match = s.match(/^(\d{1,2})([/\-.])(\d{1,2})\2(\d{2}|\d{4})(?!\d)(.*)$/))) {
    [m, d, y] = [+match[1], +match[3], +match[4]];
    if (y < 100) y += 2000;
    if (m > 12 && d <= 12) {
      [m, d] = [d, m];
      note = "read as day/month because month > 12";
    }
    rest = match[5];
  } else if ((match = s.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})(.*)$/))) {
    m = MONTHS.indexOf(match[1].slice(0, 3).toLowerCase()) + 1;
    [d, y] = [+match[2], +match[3]];
    rest = match[4];
  } else if ((match = s.match(/^(\d{1,2})[\s-]([A-Za-z]{3,9})\.?[\s-](\d{2}|\d{4})(?!\d)(.*)$/))) {
    m = MONTHS.indexOf(match[2].slice(0, 3).toLowerCase()) + 1;
    d = +match[1];
    y = +match[3] < 100 ? 2000 + +match[3] : +match[3];
    rest = match[4];
  } else {
    return { value: null, note: "unrecognized date format; treated as unknown" };
  }

  if (y < 2000 || y > 2100) return { value: null, note: "implausible year; treated as unknown" };
  const check = new Date(Date.UTC(y, m - 1, d));
  if (m < 1 || check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) {
    return { value: null, note: "not a real calendar date; treated as unknown" };
  }

  let time: string | null = null;
  let offset: string | null = null;
  const tail = rest.trim().replace(/^(T|,|at\s)\s*/i, "");
  if (tail) {
    const t = tail.match(/^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?\s*([ap]\.?m\.?)?\s*(Z|[+-]\d{2}:?\d{2})?$/i);
    if (!t) return { value: null, note: "unrecognized time format; treated as unknown" };
    let hour = +t[1];
    if (t[3]) hour = (hour % 12) + (/^p/i.test(t[3]) ? 12 : 0);
    if (hour > 23 || +t[2] > 59) return { value: null, note: "impossible time; treated as unknown" };
    time = `${String(hour).padStart(2, "0")}:${t[2]}`;
    offset = t[4] ?? null;
  }
  const date = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return { value: { date, time, offset }, note };
}

export function parsePhone(raw: string | undefined): Cleaned<string> {
  if (isBlank(raw)) return { value: null };
  const ext = raw!.match(/\s*(?:x|ext\.?)\s*(\d+)\s*$/i);
  const base = ext ? raw!.slice(0, ext.index) : raw!;
  let digits = base.replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("1")) digits = digits.slice(1);
  if (digits.length !== 10) return { value: null, note: "not a 10-digit US number; treated as unknown" };
  return { value: `+1${digits}`, note: ext ? `dropped extension ${ext[1]}` : undefined };
}

export function parseEmail(raw: string | undefined): Cleaned<string> {
  if (isBlank(raw)) return { value: null };
  const inner = raw!.match(/<([^>]+)>/)?.[1] ?? raw!;
  const s = inner
    .trim()
    .replace(/^mailto:/i, "")
    .toLowerCase();
  return /^[^\s@,;]+@[^\s@,;]+\.[a-z]{2,}$/.test(s)
    ? { value: s }
    : { value: null, note: "malformed email; treated as unknown" };
}

const CITY_ALIASES: Record<string, string> = {
  "newport bch": "newport beach",
  "huntington bch": "huntington beach",
  "laguna bch": "laguna beach",
  "mission vjo": "mission viejo",
  rsm: "rancho santa margarita",
  "santa ana city": "santa ana",
};

export function normalizeCity(raw: string | undefined): Cleaned<string> {
  if (isBlank(raw)) return { value: null };
  let s = raw!
    .toLowerCase()
    .replace(/,?\s*(ca|calif\.?|california)\b\.?/g, "")
    .replace(/\b\d{5}\b/g, "");
  s = s.replace(/[._-]/g, " ").replace(/\s+/g, " ").trim();
  if (/^(all( of)? )?(orange county|oc)$|^(county ?wide|all oc( cities)?)$/.test(s)) {
    return { value: COUNTYWIDE, note: "county-wide coverage statement" };
  }
  s = CITY_ALIASES[s] ?? s;
  if (!s) return { value: null };
  return { value: s.replace(/\b[a-z]/g, (c) => c.toUpperCase()) };
}

export const splitList = (raw: string | undefined): string[] =>
  isBlank(raw)
    ? []
    : raw!.split(/\s*(?:[;|\n]|,(?!\s*(?:CA|Calif)\b)|\s\/\s|\/|\s&\s|\sand\s)\s*/i).filter((s) => !isBlank(s));
