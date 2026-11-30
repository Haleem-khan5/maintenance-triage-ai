/** Who may be dispatched for a work item, and the sentence that explains it. */
import type { Flag } from "../extraction";
import { eligibleVendors, type Association, type Eligibility } from "../policy";
import type { Vendor } from "../policy";
import type { WorkItemFacts } from "./types";

export type VendorOutcome = Eligibility & {
  text: string;
  reason: string;
  suggestedId: string | null;
  flags: Flag[];
};

export function vendorOutcome(
  facts: WorkItemFacts,
  association: Association | null,
  associationKnown: boolean,
  vendors: Vendor[],
): VendorOutcome {
  const { kind, responsibility, category } = facts;
  const none = (text: string, reason: string): VendorOutcome => ({
    text,
    reason,
    eligible: [],
    rejected: [],
    suggestedId: null,
    flags: [],
  });

  if (responsibility === "owner") return none("not applicable", "The association does not dispatch for owner items.");
  if (kind !== "maintenance") return none("not applicable", "Not a maintenance item.");
  if (responsibility !== "association" || !associationKnown || category === "unknown" || !association?.city) {
    return none(
      "not determined",
      "Vendors cannot be matched until association, responsibility and kind of work are known.",
    );
  }

  const { eligible, rejected } = eligibleVendors(vendors, category, association.city);
  if (!eligible.length) {
    const why = rejected.map((r) => `${r.name}: ${r.why}`).join(". ");
    const reason = rejected.length
      ? `No eligible ${category} vendor for ${association.city}. ${why}.`
      : `No vendor on file does ${category} work.`;
    return { ...none("no eligible vendor", reason), rejected };
  }

  const excluded = rejected.map((r) => `${r.name} (${r.why})`).join(", ");
  const quoted = eligible.filter((v) => facts.estimates.some((e) => e.vendorId === v.id));
  const onlyChoice = eligible.length === 1 ? eligible[0] : undefined;
  return {
    eligible,
    rejected,
    text: eligible.map((v) => v.name).join("; "),
    reason:
      `Trade ${category}, serves ${association.city}, insurance valid.` + (excluded ? ` Excluded ${excluded}.` : ""),
    suggestedId: (quoted.length === 1 ? quoted[0] : onlyChoice)?.id ?? null,
    flags: quotesFromOthers(facts, eligible),
  };
}

function quotesFromOthers(facts: WorkItemFacts, eligible: Vendor[]): Flag[] {
  return facts.estimates
    .filter((e) => (e.vendorId || e.vendorName) && !eligible.some((v) => v.id === e.vendorId))
    .map((e) => ({
      code: "estimate_vendor_ineligible",
      message: `Estimate ${e.id} is from ${e.vendorName ?? "an unknown vendor"}, which is not eligible for this work.`,
    }));
}
