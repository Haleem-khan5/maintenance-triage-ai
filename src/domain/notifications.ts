/** Who should be told what, given the current decisions. */
import type { Analysis } from "./extraction";
import { ownerReply } from "./owner-reply";
import type { WorkItemDecision, WorkItemFacts } from "./work-item";

export type NotificationSource = {
  workItemId: string;
  facts: WorkItemFacts;
  decision: WorkItemDecision;
  /** Sender of the first message on the item. */
  senderName: string | null;
  senderEmail: string | null;
  senderPhone: string | null;
  ownerReply: string | null;
  analysis: Analysis | null;
};

export type WantedNotification = {
  kind: "owner_reply" | "manager_emergency";
  requestId: string;
  recipient: string | null;
  body: string;
};

const FRONT_DESK = /^(front ?desk|office|reception|staff)$/i;

/** One reply per owner item and one manager notice per maintenance emergency. */
export function wantedNotifications(sources: NotificationSource[]): WantedNotification[] {
  return sources.flatMap((source) => {
    const wanted: WantedNotification[] = [];
    if (source.decision.responsibility === "owner") wanted.push(replyToOwner(source));
    if (source.decision.urgency === "emergency") wanted.push(alertManager(source));
    return wanted;
  });
}

function replyToOwner(source: NotificationSource): WantedNotification {
  // A front-desk note relays someone else's call, so the desk is not the owner.
  const relayed = FRONT_DESK.test(source.senderName ?? "");
  const hazards = (source.analysis?.hazards ?? []).map((h) => h.type);
  const greeting = { senderName: relayed ? null : source.senderName };
  return {
    kind: "owner_reply",
    requestId: source.facts.requestIds[0],
    recipient: relayed ? null : (source.senderEmail ?? source.senderPhone),
    body: source.ownerReply ?? ownerReply(greeting, source.decision.urgency, hazards),
  };
}

function alertManager({ workItemId, facts, decision }: NotificationSource): WantedNotification {
  const association = decision.associationCode;
  return {
    kind: "manager_emergency",
    requestId: facts.requestIds[0],
    recipient: association ? `Manager of ${association}` : null,
    body:
      `Emergency on ${workItemId} (${association ?? "association unknown"}): ${facts.title} ` +
      `${decision.urgencyReason} ` +
      // A company name may already end with a period ("Inc.").
      `Vendor: ${decision.vendorText.replace(/\.$/, "")}. Approval: ${decision.approval.reason}`,
  };
}
