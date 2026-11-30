/** Queue filters live in the URL, so a view can be bookmarked and "back" returns to it. */
import { URGENCIES } from "../domain/taxonomy";

export const STATUS_FILTERS = {
  active: ["needs_review", "open", "approved"],
  needs_review: ["needs_review"],
  open: ["open"],
  approved: ["approved"],
  closed: ["closed"],
} as const;
export type StatusFilter = keyof typeof STATUS_FILTERS;
export type QueueFilter = { association: string; status: StatusFilter; urgency: string; search: string };

type Raw = { association?: unknown; status?: unknown; urgency?: unknown; q?: unknown };
const one = (v: unknown) => (typeof v === "string" ? v : "");

/** Anything unrecognized falls back to the default rather than reaching the database. */
export function parseFilter(raw: Raw): QueueFilter {
  const status = one(raw.status);
  const urgency = one(raw.urgency);
  return {
    association: one(raw.association).slice(0, 40),
    status: Object.hasOwn(STATUS_FILTERS, status) ? (status as StatusFilter) : "active",
    urgency: (URGENCIES as readonly string[]).includes(urgency) ? urgency : "",
    search: one(raw.q).trim().slice(0, 100),
  };
}

export function filterQuery(f: QueueFilter): string {
  const params = new URLSearchParams();
  if (f.association) params.set("association", f.association);
  if (f.status !== "active") params.set("status", f.status);
  if (f.urgency) params.set("urgency", f.urgency);
  if (f.search) params.set("q", f.search);
  return params.toString();
}

export const queueHref = (f: QueueFilter) => (filterQuery(f) ? `/?${filterQuery(f)}` : "/");

/** The item link carries the current view, so the item page can return to it and step through it. */
export function itemHref(id: string, f: QueueFilter) {
  const from = filterQuery(f);
  return `/items/${encodeURIComponent(id)}${from ? `?from=${encodeURIComponent(from)}` : ""}`;
}
