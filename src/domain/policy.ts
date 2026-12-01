/** The business rules. Pure functions: no I/O, no model. */
import { COUNTYWIDE } from "./values";
import {
  AS_OF,
  ASSOCIATION_COMPONENTS,
  EMERGENCY_CAP_CENTS,
  EMERGENCY_HAZARDS,
  HIGH_HAZARDS,
  OWNER_COMPONENTS,
  type ApprovalPath,
  type Category,
  type Component,
  type Hazard,
  type Responsibility,
  type Urgency,
} from "./taxonomy";

export type Vendor = {
  id: string;
  name: string;
  trades: string[];
  cities: string[];
  insuranceExpires: string | null;
  insuranceStatus: "known" | "missing" | "conflicting";
};
export type Association = {
  code: string;
  name: string;
  city: string | null;
  managerLimitCents: number | null;
  streets: string[];
};

export const money = (cents: number | null) =>
  cents === null
    ? "unknown"
    : `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0 })}`;

const label = (s: string) => s.replace(/_/g, " ");

/** Urgency comes from described conditions only. There is no input for how loudly it was said. */
export function urgencyFor(input: { hazards: Hazard[]; cosmetic: boolean; informational: boolean }): {
  urgency: Urgency;
  reason: string;
} {
  const emergency = input.hazards.filter((h) => (EMERGENCY_HAZARDS as readonly string[]).includes(h));
  if (emergency.length)
    return { urgency: "emergency", reason: `Active risk or active damage: ${emergency.map(label).join(", ")}.` };
  const high = input.hazards.filter((h) => (HIGH_HAZARDS as readonly string[]).includes(h));
  if (high.length)
    return { urgency: "high", reason: `Safety or security risk without active damage: ${high.map(label).join(", ")}.` };
  if (input.cosmetic) return { urgency: "low", reason: "Cosmetic only." };
  if (input.informational) return { urgency: "low", reason: "Informational only." };
  return { urgency: "normal", reason: "Needs repair; no safety risk described." };
}

export function responsibilityFor(
  component: Component,
  location: "common_area" | "inside_unit" | "unclear",
): { value: Responsibility; reason: string } {
  if (component === "common_area" && location === "inside_unit") {
    return { value: "unclear", reason: "The message places this both inside a unit and in a shared area." };
  }
  if ((ASSOCIATION_COMPONENTS as readonly string[]).includes(component)) {
    return { value: "association", reason: `${label(component)} is a common-area item the association maintains.` };
  }
  if ((OWNER_COMPONENTS as readonly string[]).includes(component)) {
    return location === "inside_unit"
      ? { value: "owner", reason: `${label(component)} inside a unit is the owner's responsibility.` }
      : {
          value: "unclear",
          reason: `${label(component)} is usually the owner's, but the message does not place it inside a unit.`,
        };
  }
  // The brief's list of what the association maintains is about common areas, wherever the exact part is unnamed.
  if (component === "unknown" && location === "common_area") {
    return { value: "association", reason: "The message places the problem in a shared area." };
  }
  return { value: "unclear", reason: "The message does not identify what failed, so ownership cannot be decided." };
}

export type Eligibility = { eligible: Vendor[]; rejected: { id: string; name: string; why: string }[] };

export function eligibleVendors(vendors: Vendor[], category: Category, city: string | null, asOf = AS_OF): Eligibility {
  const out: Eligibility = { eligible: [], rejected: [] };
  if (category === "unknown" || !city) return out;
  for (const v of vendors.filter((v) => v.trades.includes(category))) {
    const why: string[] = [];
    if (!v.cities.includes(COUNTYWIDE) && !v.cities.some((c) => c.toLowerCase() === city.toLowerCase()))
      why.push(`does not serve ${city}`);
    if (v.insuranceStatus === "missing") why.push("no insurance information");
    else if (v.insuranceStatus === "conflicting") why.push("records conflict on whether insurance is valid");
    else if (!v.insuranceExpires || v.insuranceExpires < asOf) why.push(`insurance expired ${v.insuranceExpires}`);
    if (why.length) out.rejected.push({ id: v.id, name: v.name, why: why.join("; ") });
    else out.eligible.push(v);
  }
  out.eligible.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

export type Approval = {
  path: ApprovalPath;
  reason: string;
  boardRequiredAboveCap: boolean;
  limitUnknownOnly: boolean;
};

export function approvalFor(input: {
  responsibility: Responsibility;
  urgency: Urgency;
  associationKnown: boolean;
  categoryKnown: boolean;
  estimateCents: number | null;
  estimateConflict: boolean;
  limitCents: number | null;
}): Approval {
  const make = (path: ApprovalPath, reason: string, extra: Partial<Approval> = {}): Approval => ({
    path,
    reason,
    boardRequiredAboveCap: false,
    limitUnknownOnly: false,
    ...extra,
  });

  if (input.responsibility === "not_applicable") return make("none", "Not a maintenance dispatch; nothing to approve.");
  if (input.responsibility === "owner")
    return make("none", "Owner responsibility: no vendor is dispatched; reply to the owner.");
  if (!input.associationKnown) return make("needs_human_review", "The association is not known with confidence.");
  if (input.responsibility === "unclear") return make("needs_human_review", "Responsibility is unclear.");
  if (!input.categoryKnown) return make("needs_human_review", "The kind of work is unknown.");

  if (input.urgency === "emergency") {
    const above = input.estimateCents !== null && input.estimateCents > EMERGENCY_CAP_CENTS;
    return make(
      "emergency_dispatch",
      above
        ? `Emergency: may dispatch now up to ${money(EMERGENCY_CAP_CENTS)}; estimate ${money(input.estimateCents)} needs board approval above that. Notify the manager.`
        : `Emergency: may dispatch now up to ${money(EMERGENCY_CAP_CENTS)} without prior approval. Notify the manager; anything above needs the board.`,
      { boardRequiredAboveCap: above },
    );
  }
  if (input.estimateConflict)
    return make("needs_human_review", "Estimates disagree; a person must pick which amount applies.");
  if (input.limitCents === null) {
    return make("needs_human_review", "The association's manager approval limit is unknown.", {
      limitUnknownOnly: input.estimateCents !== null,
    });
  }
  if (input.estimateCents === null) return make("needs_human_review", "No usable estimate yet.");
  return input.estimateCents <= input.limitCents
    ? make(
        "manager",
        `Estimate ${money(input.estimateCents)} is at or under the ${money(input.limitCents)} manager limit.`,
      )
    : make("board", `Estimate ${money(input.estimateCents)} is above the ${money(input.limitCents)} manager limit.`);
}
