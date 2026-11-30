/** Whether a manager may approve. Checked on the server for every approval. */
import { money } from "../policy";
import { EMERGENCY_CAP_CENTS } from "../taxonomy";
import type { WorkItemDecision } from "./types";

/** Why an approval must be refused, or null when it is allowed. */
export function checkApproval(
  d: WorkItemDecision,
  input: { vendorId: string | null; boardReference: string | null; note: string | null },
): string | null {
  if (d.status === "closed") return "The item is closed.";
  if (d.status === "approved") return "The item is already approved.";
  if (d.kind === "routing_review")
    return "There is nothing to approve. Set a category to make it a maintenance item, or close it.";
  if (d.responsibility === "unclear") return "Set responsibility to association or owner first.";
  if (d.flags.length && !input.note?.trim()) return "Add a note saying how you checked the review flags.";

  if (d.responsibility === "owner") {
    return input.vendorId ? "No vendor can be dispatched for an owner item." : null;
  }
  const blocking = d.blockers.filter(
    (b) => !(d.approval.limitUnknownOnly && b === d.approval.reason && input.boardReference?.trim()),
  );
  if (blocking.length) return `Cannot approve yet: ${blocking.join(" ")}`;
  if (!input.vendorId) return "Choose a vendor.";
  if (!d.eligible.some((v) => v.id === input.vendorId)) return "That vendor is not eligible for this work.";
  if (d.approval.path === "board" && !input.boardReference?.trim()) {
    return "This needs board approval. Enter the board approval reference (meeting date or resolution).";
  }
  if (d.approval.boardRequiredAboveCap && !input.boardReference?.trim()) {
    return `Emergency work may start now up to ${money(EMERGENCY_CAP_CENTS)}. Approving the full estimate needs a board approval reference.`;
  }
  return null;
}
