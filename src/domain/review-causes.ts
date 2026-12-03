/**
 * Why an unfinished work item still needs a person, grouped by what would resolve it. Derived from the
 * decisions already made; it changes none of them.
 */
import type { WorkItemDecision, WorkItemFacts, Reference } from "./work-item";
import { resolveEstimate } from "./work-item/estimate";

/** "information" is missing from the data; "decision" is a judgement the data cannot make. */
export type CauseKind = "information" | "decision";
export type Cause = {
  /** Items sharing a key are resolved by the same piece of work. */
  key: string;
  kind: CauseKind;
  title: string;
  how: string;
};

export type OpenWorkItem = { id: string; facts: WorkItemFacts; decision: WorkItemDecision };

export type Gap = Cause & {
  items: { item: OpenWorkItem; onlyThis: boolean }[];
  /** Items with nothing else in the way: after this, only the manager's approval is left. */
  clears: number;
};

export type GapReport = {
  total: number;
  /** Nothing is in the way; a manager only has to approve. */
  ready: OpenWorkItem[];
  /** Nothing is missing, but something was flagged and should be read first. */
  checkOnly: OpenWorkItem[];
  waiting: OpenWorkItem[];
  gaps: Gap[];
};

const label = (s: string) => (s === "hvac" ? "HVAC" : s.replace(/_/g, " "));
const information = (key: string, title: string, how: string): Cause => ({ key, kind: "information", title, how });
const decision = (key: string, title: string, how: string): Cause => ({ key, kind: "decision", title, how });

export function causesFor({ facts, decision: d }: OpenWorkItem, reference: Reference): Cause[] {
  if (d.kind === "routing_review") {
    return [decision("routing", "Decide where the message belongs", "Set a category to queue it, or close it.")];
  }
  const causes: Cause[] = [];
  const association = reference.associations.find((a) => a.code === d.associationCode);
  const conflicting = Boolean(facts.associationConflict && d.blockers.includes(facts.associationConflict));
  if (!association || conflicting) {
    causes.push(decision("association", "Confirm which association it is", "Override the association on the item."));
  }
  if (d.responsibility === "unclear") {
    causes.push(
      decision("responsibility", "Decide who is responsible", "Override responsibility: association or owner."),
    );
  }
  if (d.responsibility !== "association") return causes;

  if (d.category === "unknown") {
    causes.push(decision("category", "Name the kind of work", "Override the kind of work, so vendors can be matched."));
  }
  if (facts.dispatchHeld && d.approval.path === "needs_human_review" && d.urgency === "emergency") {
    causes.push(
      decision("emergency", "Confirm a doubtful emergency", "Override urgency: Emergency, or the correct level."),
    );
  }
  if (d.vendorText === "no eligible vendor" && association) {
    const why = d.rejected.map((r) => `${r.name}: ${r.why}`).join(". ");
    causes.push(
      information(
        `vendor:${d.category}:${association.city}`,
        `Get an eligible ${label(d.category)} vendor for ${association.city}`,
        why ? `${why}. Update the vendor records and reload.` : "No vendor on file does this work. Add one and reload.",
      ),
    );
  }
  // Emergencies may be dispatched without a limit or an estimate.
  if (d.urgency === "emergency") return causes;

  if (association && association.managerLimitCents === null) {
    causes.push(
      information(
        `limit:${association.code}`,
        `Record the manager approval limit for ${association.code}`,
        "Add it to the associations data and reload. Until then, an item with an estimate needs a board reference.",
      ),
    );
  }
  if (d.estimateCents === null) {
    causes.push(
      resolveEstimate(facts.estimates, null).conflict
        ? decision(
            "estimate-conflict",
            "Choose between differing estimates",
            "Override the estimate with the one that applies.",
          )
        : information("estimate", "Get a usable estimate", "Ask a vendor for an amount, then override the estimate."),
    );
  }
  return causes;
}

/** Flags that are not already counted as a cause of their own. */
const hasOtherFlags = (item: OpenWorkItem) => item.decision.flags.some((f) => f.code !== "emergency_on_hold");

export function gapReport(items: OpenWorkItem[], reference: Reference): GapReport {
  const open = items.filter((i) => i.decision.status === "open" || i.decision.status === "needs_review");
  const report: GapReport = { total: open.length, ready: [], checkOnly: [], waiting: [], gaps: [] };
  const gaps = new Map<string, Gap>();

  for (const item of open) {
    const causes = causesFor(item, reference);
    if (!causes.length) {
      (item.decision.status === "open" ? report.ready : report.checkOnly).push(item);
      continue;
    }
    report.waiting.push(item);
    for (const cause of causes) {
      const gap = gaps.get(cause.key) ?? { ...cause, items: [], clears: 0 };
      // Answering a classification question can expose further gaps, so only missing data counts as clearing.
      const onlyThis = causes.length === 1 && !hasOtherFlags(item);
      gap.items.push({ item, onlyThis });
      if (onlyThis && cause.kind === "information") gap.clears++;
      gaps.set(cause.key, gap);
    }
  }
  report.gaps = [...gaps.values()].sort(
    (a, b) => b.clears - a.clears || b.items.length - a.items.length || a.title.localeCompare(b.title),
  );
  return report;
}
