/**
 * Last gate before anything is saved: re-checks the finished decisions against the business rules,
 * written separately from the code that made them. Any violation stops the run.
 */
import type { RequestDecision, RequestInput } from "./triage/types";
import { AS_OF, URGENCIES } from "./taxonomy";
import type { Reference, WorkItemDecision, WorkItemFacts } from "./work-item";

export function verifyRun(input: {
  requests: RequestInput[];
  rows: RequestDecision[];
  workItems: { id: string; facts: WorkItemFacts; decision: WorkItemDecision }[];
  reference: Reference;
}): string[] {
  const bad: string[] = [];
  const items = new Map(input.workItems.map((w) => [w.id, w]));

  const ids = input.rows.map((r) => r.requestId);
  for (const r of input.requests) {
    const count = ids.filter((id) => id === r.id).length;
    if (count !== 1) bad.push(`${r.id}: expected exactly one output row, found ${count}`);
  }

  for (const row of input.rows) {
    const reasons = [
      row.associationReason,
      row.typeReason,
      row.categoryReason,
      row.urgencyReason,
      row.responsibilityReason,
      row.linkReason,
      row.vendorReason,
      row.approvalReason,
    ];
    if (reasons.some((r) => !r?.trim())) bad.push(`${row.requestId}: a decision has no reason`);
    if (!(URGENCIES as readonly string[]).includes(row.urgency)) bad.push(`${row.requestId}: invalid urgency`);
    if (row.workItemId && !items.has(row.workItemId))
      bad.push(`${row.requestId}: links to a work item that does not exist`);
    if (!row.workItemId && row.linkType !== "none") bad.push(`${row.requestId}: linked without a work item`);
    if (row.needsHumanReview && !row.reviewReasons.length) bad.push(`${row.requestId}: flagged without saying why`);
  }

  for (const { id, facts, decision: d } of input.workItems) {
    const association = input.reference.associations.find((a) => a.code === d.associationCode);
    const limit = association?.managerLimitCents ?? null;
    for (const { id: vendorId, name } of d.eligible) {
      const v = input.reference.vendors.find((x) => x.id === vendorId);
      if (!v || !v.trades.includes(d.category)) bad.push(`${id}: ${name} does not do ${d.category} work`);
      if (
        !v ||
        !(v.cities.includes("*") || v.cities.some((c) => c.toLowerCase() === association?.city?.toLowerCase()))
      ) {
        bad.push(`${id}: ${name} does not serve this city`);
      }
      if (!v || v.insuranceStatus !== "known" || !v.insuranceExpires || v.insuranceExpires < AS_OF) {
        bad.push(`${id}: ${name} has no valid insurance on ${AS_OF}`);
      }
    }
    if (d.eligible.length && (d.responsibility !== "association" || d.kind !== "maintenance")) {
      bad.push(`${id}: vendors offered for something the association does not dispatch`);
    }
    const path = d.approval.path;
    if ((path === "manager" || path === "board") && (limit === null || d.estimateCents === null)) {
      bad.push(`${id}: ${path} approval without a known limit and estimate`);
    }
    if (path === "manager" && limit !== null && d.estimateCents !== null && d.estimateCents > limit)
      bad.push(`${id}: manager path above the limit`);
    if (path === "board" && limit !== null && d.estimateCents !== null && d.estimateCents <= limit)
      bad.push(`${id}: board path within the limit`);
    if (path === "emergency_dispatch" && (d.urgency !== "emergency" || d.responsibility !== "association")) {
      bad.push(`${id}: emergency dispatch without an association emergency`);
    }
    if (path === "emergency_dispatch" && (d.estimateCents ?? 0) > 500_000 && !d.approval.boardRequiredAboveCap) {
      bad.push(`${id}: over $5,000 without requiring the board`);
    }
    if (d.status === "approved") bad.push(`${id}: the pipeline approved something; only people approve`);
    if (d.status === "open" && (d.blockers.length || d.flags.length))
      bad.push(`${id}: marked ready despite open problems`);
    if (!facts.requestIds.length) bad.push(`${id}: work item with no message`);
  }
  return bad;
}
