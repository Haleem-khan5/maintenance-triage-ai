import { AS_OF } from "../domain/taxonomy";

export const words = (s: string) => s.replace(/_/g, " ");

const pacificDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" });

/** How long an unfinished item has waited, counted in Pacific calendar days up to the processing date. */
export function waiting(status: string, openedAt: Date | string | null): string | null {
  if (status === "closed" || status === "approved" || !openedAt) return null;
  const days = Math.round((Date.parse(AS_OF) - Date.parse(pacificDay.format(new Date(openedAt)))) / 86_400_000);
  if (days < 0) return null;
  if (days === 0) return "received today";
  return `waiting ${days} day${days === 1 ? "" : "s"}`;
}
export const when = (d: Date | string | null) =>
  d
    ? new Intl.DateTimeFormat("en-US", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "America/Los_Angeles",
      }).format(new Date(d))
    : "time unknown";
export const STATUS_LABEL: Record<string, string> = {
  needs_review: "Needs human review",
  open: "Ready for approval",
  approved: "Approved",
  closed: "Closed",
};
export const PATH_LABEL: Record<string, string> = {
  manager: "Manager can approve",
  board: "Board approval needed",
  emergency_dispatch: "Emergency dispatch",
  needs_human_review: "Needs human review",
  none: "No approval needed",
};

export const SHORT_STATUS: Record<string, string> = {
  needs_review: "Needs review",
  open: "Ready",
  approved: "Approved",
  closed: "Closed",
};

/** A message's warnings that the item's review panel is not already showing, such as those on a closed item. */
export function unshownWarnings(
  requestId: string,
  reasons: string[],
  item: { status: string; blockers: string[]; flags: { message: string }[] },
): string[] {
  if (item.status !== "needs_review") return reasons;
  const shown = new Set([...item.blockers, ...item.flags.map((f) => f.message)]);
  return reasons.filter((reason) => !shown.has(reason) && !shown.has(`${requestId}: ${reason}`));
}

/** The one thing a manager should know about a row: what blocks it, else the most specific warning. */
export function mainReason(d: {
  status: string;
  statusReason: string;
  blockers: string[];
  flags: { code: string; message: string }[];
}): string {
  if (d.status !== "needs_review") return d.statusReason;
  if (d.blockers.length) return d.blockers[0];
  const flag = d.flags.find((f) => f.code !== "model_unavailable");
  if (flag) return flag.message.replace(/^[^\s:]+: /, "");
  return d.flags.length ? "Read by keyword rules only: check the reading." : d.statusReason;
}

export type NextStep = { label: string; tone: "urgent" | "todo" | "ready" | "done" };

/** What the manager should do with this item, in a few words. Derived from the decision; it decides nothing. */
export function nextStep(d: {
  status: string;
  kind: string;
  responsibility: string;
  category: string;
  associationCode: string | null;
  vendorText: string;
  urgency: string;
  estimateCents: number | null;
  approval: { path: string; limitUnknownOnly?: boolean };
  flags: { code: string }[];
}): NextStep {
  const step = (label: string, tone: NextStep["tone"] = "todo"): NextStep => ({ label, tone });
  if (d.status === "closed") return step("Closed", "done");
  if (d.status === "approved") return step("Approved", "done");
  const emergency = d.urgency === "emergency";
  const has = (code: string) => d.flags.some((f) => f.code === code);
  if (has("escalated_to_emergency")) return step("Act now: became an emergency", "urgent");
  if (has("emergency_in_unit")) return step("Call the owner now", "urgent");
  if (has("hazard_unconfirmed")) return step("Check for a hazard now", "urgent");
  if (has("intermittent_leak")) return step("Check if water is coming in now", "urgent");
  if (d.kind === "routing_review") return step("Decide where this goes");
  const tone = emergency ? "urgent" : "todo";
  if (!d.associationCode) return step("Confirm the association", tone);
  if (d.responsibility === "unclear") return step("Decide who is responsible", tone);
  if (d.responsibility === "owner") return step("Check the reply to the owner");
  if (has("emergency_on_hold") && d.approval.path === "needs_human_review")
    return step("Confirm the emergency", "urgent");
  if (d.category === "unknown") return step("Choose the kind of work", tone);
  if (d.vendorText === "no eligible vendor") return step("Find a vendor: none eligible", tone);
  if (d.vendorText === "not determined") return step("Confirm the details", tone);
  // A flagged reading is not trusted yet, so the label never says to dispatch without looking.
  if (d.approval.path === "emergency_dispatch")
    return step(d.flags.length ? "Check now, then dispatch" : "Dispatch now", "urgent");
  if (d.approval.path === "needs_human_review") {
    if (d.approval.limitUnknownOnly) return step("Get board approval: limit unknown", tone);
    return step(d.estimateCents === null ? "Add an estimate" : "Resolve approval", tone);
  }
  if (d.approval.path === "board") return step("Get board approval", tone);
  return d.status === "open" ? step("Ready to approve", "ready") : step("Check flags, then approve", tone);
}
