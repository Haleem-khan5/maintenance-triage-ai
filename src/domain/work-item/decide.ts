/**
 * A work item's decision = engine facts + manager actions replayed in order, run through the same
 * business rules. A manager corrects facts; they cannot type in an approval path or an ineligible vendor.
 */
import { createHash } from "node:crypto";
import type { Flag } from "../extraction";
import { approvalFor, type Approval, type Association } from "../policy";
import { resolveEstimate } from "./estimate";
import { replayActions, type ReplayedState } from "./replay";
import type { Action, Reference, WorkItemDecision, WorkItemFacts } from "./types";
import { vendorOutcome } from "./vendor-outcome";

export function decideWorkItem(facts: WorkItemFacts, reference: Reference, actions: Action[] = []): WorkItemDecision {
  const state = replayActions(facts, reference, actions);
  const current = state.facts;
  const association = reference.associations.find((a) => a.code === current.associationCode) ?? null;
  const associationKnown = association !== null && current.associationConflict === null;

  const estimate = resolveEstimate(current.estimates, state.estimateOverride);
  const vendors = vendorOutcome(current, association, associationKnown, reference.vendors);
  const approval = decideApproval(current, association, associationKnown, estimate);
  const blockers = findBlockers(current, association, approval, vendors.text);
  const flags = [...current.flags, ...vendors.flags];

  // Everything an approver relies on. If any of it changes, an earlier approval no longer counts.
  const signature = sign([
    current.kind,
    current.associationCode,
    current.associationConflict,
    current.category,
    current.urgency,
    current.responsibility,
    approval.path,
    estimate.cents,
    vendors.eligible.map((v) => v.id),
    flags.map((f) => f.code + f.message).sort(),
    [...current.requestIds].sort(),
  ]);
  const approvalStillCurrent = state.approval?.decisionSignature === signature;
  if (state.approval && !approvalStillCurrent) {
    flags.push({
      code: "approval_stale",
      message: `${state.approval.actor} approved an earlier version of this item. Something changed since; review again.`,
    });
  }
  const approvedBy = approvalStillCurrent ? state.approval : null;

  return {
    kind: current.kind,
    associationCode: current.associationCode,
    associationReason: current.associationReason,
    category: current.category,
    categoryReason: current.categoryReason,
    urgency: current.urgency,
    urgencyReason: current.urgencyReason,
    responsibility: current.responsibility,
    responsibilityReason: current.responsibilityReason,
    estimateCents: estimate.cents,
    eligible: vendors.eligible.map(({ id, name }) => ({ id, name })),
    rejected: vendors.rejected,
    suggestedVendorId: vendors.suggestedId,
    vendorText: vendors.text,
    vendorReason: vendors.reason,
    approval,
    blockers,
    flags,
    ...decideStatus(state, approvedBy, blockers, flags),
    approved: approvedBy ? { actor: approvedBy.actor, vendorId: approvedBy.vendorId } : null,
    signature,
  };
}

function decideApproval(
  facts: WorkItemFacts,
  association: Association | null,
  associationKnown: boolean,
  estimate: { cents: number | null; conflict: boolean },
): Approval {
  if (facts.kind === "routing_review") {
    return {
      path: "needs_human_review",
      reason: "A person must decide where this goes.",
      boardRequiredAboveCap: false,
      limitUnknownOnly: false,
    };
  }
  const approval = approvalFor({
    responsibility: facts.responsibility,
    urgency: facts.urgency,
    associationKnown,
    categoryKnown: facts.category !== "unknown",
    estimateCents: estimate.cents,
    estimateConflict: estimate.conflict,
    limitCents: association?.managerLimitCents ?? null,
  });
  if (!facts.dispatchHeld || approval.path !== "emergency_dispatch") return approval;
  return {
    path: "needs_human_review",
    reason: "Emergency not yet confirmed: override urgency to Emergency to allow dispatch, or set the correct urgency.",
    boardRequiredAboveCap: false,
    limitUnknownOnly: false,
  };
}

/** Problems that must be fixed, not merely acknowledged, before anything can be approved. */
function findBlockers(
  facts: WorkItemFacts,
  association: Association | null,
  approval: Approval,
  vendorText: string,
): string[] {
  const blockers: string[] = [];
  if (facts.associationConflict) blockers.push(facts.associationConflict);
  else if (!association) blockers.push("Association unknown.");
  if (approval.path === "needs_human_review") blockers.push(approval.reason);
  if (vendorText === "no eligible vendor") blockers.push("No eligible vendor: nothing can be dispatched.");
  return [...new Set(blockers)];
}

function decideStatus(
  state: ReplayedState,
  approvedBy: Action | null,
  blockers: string[],
  flags: Flag[],
): Pick<WorkItemDecision, "status" | "statusReason"> {
  if (state.closed) return { status: "closed", statusReason: state.closedReason || "Closed." };
  if (approvedBy) return { status: "approved", statusReason: `Approved by ${approvedBy.actor}.` };
  if (blockers.length || flags.length) {
    const reasons = new Set([...blockers, ...flags.map((f) => f.message)]);
    return { status: "needs_review", statusReason: [...reasons].join(" ") };
  }
  return { status: "open", statusReason: "Ready for approval." };
}

const sign = (parts: unknown[]) => createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 16);
