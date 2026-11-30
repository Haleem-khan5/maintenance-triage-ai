import { describe, expect, it } from "vitest";
import { reconcile } from "../src/reading/reconcile";
import { runTriage } from "../src/domain/triage/run-triage";
import { type Correction, type RequestInput } from "../src/domain/triage/types";
import { decideWorkItem, type Action } from "../src/domain/work-item";
import { reference, request } from "./helpers";

const go = (requests: RequestInput[], corrections: Correction[] = []) => {
  const result = runTriage({
    requests,
    analyses: new Map(requests.map((r) => [r.id, reconcile(r.message, null)])),
    reference: reference(),
    estimates: [],
    corrections,
  });
  return { ...result, row: (r: RequestInput) => result.rows.find((x) => x.requestId === r.id)! };
};
const fix = (r: RequestInput, kind: Correction["kind"], value: string | null): Correction => ({
  requestId: r.id,
  kind,
  value,
  actor: "Sam",
  note: "checked",
});

describe("a person corrects grouping and type; the rules still decide the rest", () => {
  it("separates a wrongly linked message", () => {
    const a = request("The pool gate latch is broken"),
      b = request("pool gate won't latch");
    expect(go([a, b]).workItems).toHaveLength(1);
    const out = go([a, b], [fix(b, "split", null)]);
    expect(out.workItems).toHaveLength(2);
    expect(out.row(b)).toMatchObject({ workItemId: `WI-${b.id}`, linkType: "new" });
    expect(out.row(b).linkReason).toBe("Separated by Sam: checked");
  });
  it("reopens the original when a closing message is separated, and closes nothing else", () => {
    const a = request("The pool gate latch is broken"),
      b = request("The pool gate has been fixed and is working again");
    const out = go([a, b], [fix(b, "split", null)]);
    expect(out.workItems.find((w) => w.id === `WI-${a.id}`)!.decision.status).not.toBe("closed");
    expect(out.workItems.find((w) => w.id === out.row(b).workItemId)!.facts.kind).toBe("routing_review");
  });
  it("merges two items and carries the higher urgency across", () => {
    const a = request("The roof has cracked shingles"),
      b = request("Water is pouring through the ceiling from above");
    const out = go([a, b], [fix(b, "link", a.id)]);
    expect(out.workItems).toHaveLength(1);
    expect(out.workItems[0].decision.urgency).toBe("emergency");
  });
  it("re-routes a message whose type a person changes, and never gives a routed one a vendor", () => {
    const a = request("The pool gate latch is broken");
    const out = go([a], [fix(a, "set_type", "billing")]);
    expect(out.row(a)).toMatchObject({
      requestType: "billing",
      routeTo: "accounting",
      vendor: "not applicable",
      typeReason: "Set by Sam: checked",
    });
  });
  it("uses only the latest correction", () => {
    const a = request("Question about something");
    const out = go([a], [fix(a, "set_type", "billing"), fix(a, "set_type", "document_request")]);
    expect(out.row(a).routeTo).toBe("records");
  });
});

describe("reasons follow overrides", () => {
  it("does not keep the old explanation beside a new value", () => {
    const a = request("The pool gate latch is broken");
    const { facts } = go([a]).workItems[0];
    const change = (field: string, newValue: string): Action => ({
      action: "override",
      actor: "Sam",
      note: "wrong",
      field,
      newValue,
      vendorId: null,
      boardReference: null,
      decisionSignature: null,
    });
    const d = decideWorkItem(facts, reference(), [change("association_code", "BBB"), change("category", "fencing")]);
    expect(d.associationReason).toBe("Set by Sam: wrong");
    expect(d.categoryReason).toBe("Set by Sam: wrong");
  });
});
