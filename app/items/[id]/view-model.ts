/** Turns stored data into what the item page displays. No rules are decided here. */
import { money, type Association } from "../../../src/domain/policy";
import { CATEGORIES, REQUEST_TYPES, URGENCIES } from "../../../src/domain/taxonomy";
import type { Reference } from "../../../src/domain/work-item";
import { PATH_LABEL, words } from "../../../src/web/format";
import type { ItemDetail } from "../../../src/web/queries";

export type Fact = { label: string; value: string; why: string; wide?: boolean };
export type Choice = [value: string, label: string];

export function decisionFacts(detail: ItemDetail, association: Association | undefined): Fact[] {
  const d = detail.item.decision;
  const first = detail.messages.find((m) => m.id === detail.item.facts.requestIds[0])?.decision;
  const fact = (label: string, value: string, why: string, wide = false): Fact => ({ label, value, why, wide });
  return [
    fact("Request type", first ? words(first.requestType) : "unknown", first?.typeReason ?? ""),
    fact(
      "Send to",
      first ? words(first.routeTo) : "unknown",
      first ? `Follows from the request type (${first.requestId}).` : "",
    ),
    fact(
      "Association",
      association ? `${association.name} (${association.code})` : "Unknown",
      d.associationReason ?? "",
    ),
    fact("Kind of work", words(d.category), d.categoryReason ?? ""),
    fact("Urgency", d.urgency, d.urgencyReason),
    fact("Responsibility", words(d.responsibility), d.responsibilityReason),
    fact("Vendor", d.vendorText, d.vendorReason, true),
    fact("Estimate", money(d.estimateCents), `Manager limit: ${money(association?.managerLimitCents ?? null)}.`, true),
    fact("Approval", PATH_LABEL[d.approval.path], d.approval.reason, true),
  ];
}

const same = (value: string): Choice => [value, words(value)];

export function overrideOptions(reference: Reference) {
  return {
    estimate: { label: "Estimate amount", values: null },
    urgency: { label: "Urgency", values: URGENCIES.map(same) },
    responsibility: { label: "Responsibility", values: ["association", "owner"].map(same) },
    category: { label: "Kind of work", values: CATEGORIES.filter((c) => c !== "unknown").map(same) },
    association_code: {
      label: "Association",
      values: reference.associations.map((a): Choice => [a.code, `${a.code} – ${a.name}`]),
    },
  };
}

const isStillOpen = ({ item }: ItemDetail) => !["closed", "approved"].includes(item.decision.status);

export function approveProps(detail: ItemDetail) {
  const d = detail.item.decision;
  if (!isStillOpen(detail) || d.kind !== "maintenance") return null;
  return {
    vendors: d.eligible,
    suggested: d.suggestedVendorId,
    needsBoard: d.approval.path === "board" || d.approval.boardRequiredAboveCap || d.approval.limitUnknownOnly,
    needsNote: d.flags.length > 0,
    owner: d.responsibility === "owner",
    blockers: d.blockers,
  };
}

/** Corrections are offered while the item is still being worked. */
export function correctionProps(detail: ItemDetail) {
  if (!isStillOpen(detail)) return null;
  const anchor = detail.item.facts.requestIds[0];
  return {
    messages: detail.messages
      .filter((m) => m.decision)
      .map((m) => ({ id: m.id, type: m.decision!.requestType, first: m.id === anchor })),
    types: REQUEST_TYPES.map(same),
    targets: detail.mergeTargets,
  };
}

/** Manager actions and corrections in one list, oldest first. */
export function timeline({ history, corrections, reference }: ItemDetail) {
  const vendorName = (id: string) => reference.vendors.find((v) => v.id === id)?.name ?? id;
  const actions = history.map((h) => {
    const what =
      h.action === "override"
        ? `changed ${words(h.field!)} from "${h.oldValue}" to "${h.newValue}"`
        : `chose "${h.action}"`;
    const vendor = h.vendorId ? `, vendor ${vendorName(h.vendorId)}` : "";
    const board = h.boardReference ? `, board ref ${h.boardReference}` : "";
    return { at: h.createdAt, actor: h.actor, note: h.note, what: what + vendor + board };
  });
  const fixes = corrections.map((c) => {
    const what = {
      set_type: `set ${c.requestId} to ${words(c.value ?? "")}`,
      split: `separated ${c.requestId}`,
      link: `linked ${c.requestId} to the item first reported by ${c.value}`,
    }[c.kind];
    return { at: c.createdAt, actor: c.actor, note: c.note as string | null, what };
  });
  return [...actions, ...fixes].sort((a, b) => a.at.getTime() - b.at.getTime());
}
