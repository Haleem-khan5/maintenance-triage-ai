import type { Flag } from "../extraction";
import type { Approval, Association, Vendor } from "../policy";
import type { Category, Component, Responsibility, Urgency } from "../taxonomy";

export type EstimateFact = {
  id: string;
  amountCents: number | null;
  vendorId: string | null;
  vendorName: string | null;
};

export type WorkItemFacts = {
  kind: "maintenance" | "routing_review";
  title: string;
  associationCode: string | null;
  associationConflict: string | null;
  associationReason: string;
  category: Category;
  categoryReason: string;
  component: Component;
  urgency: Urgency;
  urgencyReason: string;
  /** The only ground for this emergency is a reading no one has confirmed, so nothing is dispatched yet. */
  dispatchHeld?: boolean;
  responsibility: Responsibility;
  responsibilityReason: string;
  estimates: EstimateFact[];
  flags: Flag[];
  requestIds: string[];
  closedByRequestId: string | null;
};

export type Reference = { associations: Association[]; vendors: Vendor[] };

export type Action = {
  action: "approve" | "override" | "close" | "reopen";
  actor: string;
  note: string | null;
  field: string | null;
  newValue: string | null;
  vendorId: string | null;
  boardReference: string | null;
  decisionSignature: string | null;
};

export type WorkItemDecision = {
  kind: WorkItemFacts["kind"];
  associationCode: string | null;
  associationReason: string;
  category: Category;
  categoryReason: string;
  urgency: Urgency;
  urgencyReason: string;
  responsibility: Responsibility;
  responsibilityReason: string;
  estimateCents: number | null;
  eligible: { id: string; name: string }[];
  rejected: { id: string; name: string; why: string }[];
  suggestedVendorId: string | null;
  vendorText: string;
  vendorReason: string;
  approval: Approval;
  blockers: string[];
  flags: Flag[];
  status: "open" | "needs_review" | "approved" | "closed";
  statusReason: string;
  approved: { actor: string; vendorId: string | null } | null;
  signature: string;
};
