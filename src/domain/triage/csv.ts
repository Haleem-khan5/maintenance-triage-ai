/** The output file: one row per request with every decision and its reason. */
import type { RequestDecision } from "./types";

export const OUTPUT_COLUMNS: [string, (r: RequestDecision) => string][] = [
  ["request_id", (r) => r.requestId],
  ["association", (r) => r.associationCode ?? "unknown"],
  ["association_reason", (r) => r.associationReason],
  ["request_type", (r) => r.requestType],
  ["route_to", (r) => r.routeTo],
  ["request_type_reason", (r) => r.typeReason],
  ["category", (r) => r.category],
  ["category_reason", (r) => r.categoryReason],
  ["urgency", (r) => r.urgency],
  ["urgency_reason", (r) => r.urgencyReason],
  ["responsibility", (r) => r.responsibility],
  ["responsibility_reason", (r) => r.responsibilityReason],
  ["work_item", (r) => r.workItemId ?? "none"],
  ["link_type", (r) => r.linkType],
  ["link_reason", (r) => r.linkReason],
  ["eligible_vendor", (r) => r.vendor],
  ["vendor_reason", (r) => r.vendorReason],
  ["approval_path", (r) => r.approvalPath],
  ["approval_reason", (r) => r.approvalReason],
  ["needs_human_review", (r) => (r.needsHumanReview ? "yes" : "no")],
  ["review_reasons", (r) => r.reviewReasons.join(" | ")],
  ["owner_reply", (r) => r.ownerReply ?? ""],
  ["extraction_source", (r) => r.extractionSource],
];

export function toCsv(rows: RequestDecision[]): string {
  // Cells that a spreadsheet would run as a formula are prefixed: message text is untrusted.
  const cell = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;
  const sorted = [...rows].sort((a, b) => a.requestId.localeCompare(b.requestId, "en", { numeric: true }));
  return (
    [
      OUTPUT_COLUMNS.map(([h]) => h).join(","),
      ...sorted.map((r) => OUTPUT_COLUMNS.map(([, get]) => cell(get(r))).join(",")),
    ].join("\n") + "\n"
  );
}
