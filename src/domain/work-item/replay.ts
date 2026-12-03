/** Applies what managers did, oldest first, on top of the facts the engine found. */
import { responsibilityFor } from "../policy";
import type { Category, Responsibility, Urgency } from "../taxonomy";
import { parseMoney } from "../values";
import type { Action, Reference, WorkItemFacts } from "./types";
import { validateOverride } from "./validate-override";

export type ReplayedState = {
  facts: WorkItemFacts;
  estimateOverride: number | null;
  closed: boolean;
  closedReason: string;
  /** The latest approval that nothing has since cancelled. It may still be out of date. */
  approval: Action | null;
};

export function replayActions(facts: WorkItemFacts, reference: Reference, actions: Action[]): ReplayedState {
  const closedByMessage = facts.closedByRequestId !== null;
  const state: ReplayedState = {
    facts: { ...facts },
    estimateOverride: null,
    closed: closedByMessage,
    closedReason: closedByMessage ? `Closed: ${facts.closedByRequestId} reports the issue is resolved.` : "",
    approval: null,
  };

  for (const action of actions) {
    if (action.action === "close") {
      Object.assign(state, { closed: true, closedReason: `Closed by ${action.actor}.`, approval: null });
    } else if (action.action === "reopen") {
      Object.assign(state, { closed: false, approval: null });
    } else if (action.action === "approve") {
      state.approval = action;
    } else if (isUsableOverride(action, reference)) {
      applyOverride(state, action);
      state.approval = null;
    }
  }
  return state;
}

// An old override can stop being valid, for example if an association leaves the data.
function isUsableOverride(action: Action, reference: Reference) {
  return (
    Boolean(action.field) && action.newValue !== null && !validateOverride(action.field!, action.newValue, reference)
  );
}

/** The reason shown beside a corrected value names the person, so no old explanation survives. */
function applyOverride(state: ReplayedState, action: Action) {
  const { facts } = state;
  const value = action.newValue!;
  const reason = `Set by ${action.actor}: ${action.note ?? ""}`.trim();

  switch (action.field) {
    case "association_code":
      Object.assign(facts, { associationCode: value, associationConflict: null, associationReason: reason });
      break;
    case "urgency":
      // A person has now judged the urgency, so nothing is waiting on confirmation.
      Object.assign(facts, { urgency: value as Urgency, urgencyReason: reason, dispatchHeld: false });
      break;
    case "responsibility":
      Object.assign(facts, { responsibility: value as Responsibility, responsibilityReason: reason });
      break;
    case "estimate":
      state.estimateOverride = parseMoney(value).value;
      break;
    case "category":
      Object.assign(facts, { category: value as Category, categoryReason: reason });
      // Naming the kind of work turns a routing check into a maintenance item.
      if (facts.kind === "routing_review") becomeMaintenance(facts);
      break;
  }
}

function becomeMaintenance(facts: WorkItemFacts) {
  facts.kind = "maintenance";
  if (facts.responsibility !== "not_applicable") return;
  const { value, reason } = responsibilityFor(facts.component, "unclear");
  Object.assign(facts, { responsibility: value, responsibilityReason: reason });
}
