/**
 * The triage engine. Pure and deterministic: the same requests, readings and reference data always
 * give the same decisions. It never calls a model or a database.
 */
import type { Analysis } from "../extraction";
import { decideWorkItem, type EstimateFact, type Reference } from "../work-item";
import { assessMessage, type Assessment } from "./assess";
import { WorkItemBoard, type Placement } from "./placement";
import { toRequestDecision } from "./request-decision";
import type { Correction, RequestInput } from "./types";

export type TriageInput = {
  requests: RequestInput[];
  analyses: Map<string, Analysis>;
  reference: Reference;
  estimates: (EstimateFact & { requestId: string | null })[];
  /** Oldest first; the latest of each kind wins. */
  corrections?: Correction[];
};

const oldestFirst = (a: RequestInput, b: RequestInput) =>
  (a.receivedAt ?? "9999").localeCompare(b.receivedAt ?? "9999") || a.id.localeCompare(b.id, "en", { numeric: true });

export function runTriage({ requests, analyses, reference, estimates, corrections = [] }: TriageInput) {
  const typeFixes = new Map<string, Correction>();
  const linkFixes = new Map<string, Correction>();
  for (const c of corrections) (c.kind === "set_type" ? typeFixes : linkFixes).set(c.requestId, c);

  const board = new WorkItemBoard();
  const placed: { assessment: Assessment; placement: Placement }[] = [];
  for (const request of [...requests].sort(oldestFirst)) {
    const reading = analyses.get(request.id)!;
    const assessment = assessMessage(request, reading, reference.associations, typeFixes.get(request.id));
    placed.push({ assessment, placement: board.place(assessment, linkFixes.get(request.id)) });
  }

  attachEstimates(board, estimates);

  const decisions = new Map(board.items.map((i) => [i.id, decideWorkItem(i.facts, reference)]));
  const receivedAt = new Map(requests.map((r) => [r.id, r.receivedAt]));
  return {
    rows: placed.map(({ assessment, placement }) =>
      toRequestDecision(assessment, placement, placement.item ? decisions.get(placement.item.id)! : null),
    ),
    workItems: board.items.map(({ id, facts }) => ({
      id,
      facts,
      decision: decisions.get(id)!,
      openedAt: receivedAt.get(facts.requestIds[0]) ?? null,
    })),
  };
}

/** An estimate belongs to whichever work item holds the message it quotes. */
function attachEstimates(board: WorkItemBoard, estimates: TriageInput["estimates"]) {
  for (const { requestId, id, amountCents, vendorId, vendorName } of estimates) {
    const item = board.items.find((i) => requestId && i.facts.requestIds.includes(requestId));
    item?.facts.estimates.push({ id, amountCents, vendorId, vendorName });
  }
}
