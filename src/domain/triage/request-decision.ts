/** Step 3 of triage: combine what a message said, where it went, and its work item's decision. */
import { ownerReply } from "../owner-reply";
import { ROUTES } from "../taxonomy";
import type { WorkItemDecision } from "../work-item";
import type { Assessment } from "./assess";
import type { Placement } from "./placement";
import type { RequestDecision } from "./types";

export function toRequestDecision(a: Assessment, placement: Placement, item: WorkItemDecision | null): RequestDecision {
  const { request, reading, association } = a;
  const reviewReasons = collectReviewReasons(a, item);
  return {
    requestId: request.id,
    associationCode: association.code,
    associationReason: association.reason,
    requestType: a.type,
    typeReason: a.typeReason,
    routeTo: ROUTES[a.type],
    category: a.type === "maintenance" || a.resolved ? reading.category : "not_applicable",
    categoryReason: a.categoryReason,
    urgency: a.urgency.urgency,
    urgencyReason: a.urgency.reason,
    responsibility: a.responsibility.value,
    responsibilityReason: a.responsibility.reason,
    workItemId: placement.item?.id ?? null,
    linkType: placement.linkType,
    linkReason: placement.linkReason,
    ...vendorAndApproval(placement, item),
    needsHumanReview: reviewReasons.length > 0,
    reviewReasons,
    ownerReply: a.responsibility.value === "owner" ? ownerReply(request, a.urgency.urgency, a.hazards) : null,
    extractionSource: reading.source,
  };
}

/** This message's own flags come first, then problems raised elsewhere on the same work item. */
function collectReviewReasons(a: Assessment, item: WorkItemDecision | null): string[] {
  const ownPrefix = `${a.request.id}: `;
  const fromItem =
    item?.status === "needs_review"
      ? [...item.blockers, ...item.flags.map((f) => f.message).filter((m) => !m.startsWith(ownPrefix))]
      : [];
  return [...new Set([...a.flags.map((f) => f.message), ...fromItem])];
}

function vendorAndApproval(placement: Placement, item: WorkItemDecision | null) {
  if (placement.linkType === "closure") {
    return {
      vendor: "not applicable",
      vendorReason: "Closing message; no dispatch.",
      approvalPath: "none",
      approvalReason: "Closes the work item; nothing to approve.",
    };
  }
  const repeat = placement.linkType === "duplicate" || placement.linkType === "follow_up";
  const approvalReason = item?.approval.reason ?? "Not a maintenance dispatch; nothing to approve.";
  return {
    vendor: item?.vendorText ?? "not applicable",
    vendorReason: item?.vendorReason ?? "Not a maintenance dispatch.",
    approvalPath: item?.approval.path ?? "none",
    approvalReason: repeat
      ? `Handled once on ${placement.item!.id}; no new dispatch. ${approvalReason}`
      : approvalReason,
  };
}
