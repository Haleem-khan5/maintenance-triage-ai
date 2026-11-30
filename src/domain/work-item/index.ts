/** Work items: their facts, the decision derived from them, and what a manager may do. */
import { urgencyRank, type Urgency } from "../taxonomy";

export * from "./types";
export { decideWorkItem } from "./decide";
export { checkApproval } from "./approval-check";
export { OVERRIDABLE, validateOverride, type OverrideField } from "./validate-override";

export const moreUrgent = (a: Urgency, b: Urgency) => (urgencyRank(a) <= urgencyRank(b) ? a : b);
