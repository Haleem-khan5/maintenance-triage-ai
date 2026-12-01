import type { Analysis } from "../extraction";
import type { Responsibility, RequestType, Urgency } from "../taxonomy";

export type RequestInput = {
  id: string;
  receivedAt: string | null; // ISO 8601
  channel: string | null;
  senderName: string | null;
  senderEmail: string | null;
  senderPhone: string | null;
  associationCode: string | null;
  associationCodeRaw: string | null;
  address: string | null;
  message: string;
  receivedNote?: string | null;
};

export type LinkType = "new" | "duplicate" | "follow_up" | "closure" | "none";

/** One output row: every decision about one message, each with its reason. */
export type RequestDecision = {
  requestId: string;
  associationCode: string | null;
  associationReason: string;
  requestType: RequestType;
  typeReason: string;
  routeTo: string;
  category: string;
  categoryReason: string;
  urgency: Urgency;
  urgencyReason: string;
  responsibility: Responsibility;
  responsibilityReason: string;
  workItemId: string | null;
  linkType: LinkType;
  linkReason: string;
  vendor: string;
  vendorReason: string;
  approvalPath: string;
  approvalReason: string;
  needsHumanReview: boolean;
  reviewReasons: string[];
  ownerReply: string | null;
  extractionSource: Analysis["source"];
};

/** A person's correction to one message. The rules still decide everything that follows from it. */
export type Correction = {
  requestId: string;
  kind: "set_type" | "link" | "split";
  /** set_type: the request type; link: the first message of the work item it belongs to; split: null. */
  value: string | null;
  actor: string;
  note: string;
};
