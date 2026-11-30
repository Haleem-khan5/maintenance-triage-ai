import { describe, expect, it } from "vitest";
import {
  checkApproval,
  decideWorkItem,
  validateOverride,
  type Action,
  type WorkItemFacts,
} from "../src/domain/work-item";
import { association, reference } from "./helpers";

const facts = (over: Partial<WorkItemFacts> = {}): WorkItemFacts => ({
  kind: "maintenance",
  title: "t",
  associationCode: "AAA",
  associationConflict: null,
  associationReason: "code",
  category: "gate",
  categoryReason: "gate",
  component: "pool_gate",
  urgency: "high",
  urgencyReason: "",
  responsibility: "association",
  responsibilityReason: "",
  estimates: [{ id: "E1", amountCents: 100_000, vendorId: "gk", vendorName: "Gate Co" }],
  flags: [],
  requestIds: ["R-1"],
  closedByRequestId: null,
  ...over,
});
const act = (over: Partial<Action>): Action => ({
  action: "override",
  actor: "Sam",
  note: "checked",
  field: null,
  newValue: null,
  vendorId: null,
  boardReference: null,
  decisionSignature: null,
  ...over,
});
const ok = { vendorId: "gk", boardReference: null, note: null };

describe("manager actions cannot break the rules", () => {
  it("approves a clean manager-path item with an eligible vendor only", () => {
    const d = decideWorkItem(facts(), reference());
    expect(checkApproval(d, ok)).toBeNull();
    expect(checkApproval(d, { ...ok, vendorId: "pl" })).toMatch(/not eligible/);
  });
  it("requires a board reference above the limit", () => {
    const d = decideWorkItem(
      facts({ estimates: [{ id: "E1", amountCents: 900_000, vendorId: "gk", vendorName: "Gate Co" }] }),
      reference(),
    );
    expect(checkApproval(d, ok)).toMatch(/board approval/);
    expect(checkApproval(d, { ...ok, boardReference: "Res. 12" })).toBeNull();
  });
  it("refuses approval with no estimate until the manager supplies one, then recomputes the path", () => {
    const f = facts({ estimates: [] });
    expect(checkApproval(decideWorkItem(f, reference()), ok)).toMatch(/estimate/i);
    const fixed = decideWorkItem(f, reference(), [act({ field: "estimate", newValue: "$9,000" })]);
    expect(fixed.approval.path).toBe("board");
  });
  it("with an unknown limit, only a board reference unblocks a known estimate", () => {
    const d = decideWorkItem(facts(), reference({ associations: [association({ managerLimitCents: null })] }));
    expect(checkApproval(d, ok)).not.toBeNull();
    expect(checkApproval(d, { ...ok, boardReference: "Res. 12" })).toBeNull();
  });
  it("needs a note to approve a flagged item", () => {
    const d = decideWorkItem(facts({ flags: [{ code: "possible_duplicate", message: "dup?" }] }), reference());
    expect(checkApproval(d, ok)).toMatch(/note/);
    expect(checkApproval(d, { ...ok, note: "not a duplicate" })).toBeNull();
  });
  it("marks an approval stale when the decision changes afterwards", () => {
    const first = decideWorkItem(facts(), reference());
    const approve = act({ action: "approve", vendorId: "gk", decisionSignature: first.signature });
    expect(decideWorkItem(facts(), reference(), [approve]).status).toBe("approved");
    const later = decideWorkItem(facts({ requestIds: ["R-1", "R-2"] }), reference(), [approve]);
    expect(later.status).toBe("needs_review");
    expect(later.flags.map((f) => f.code)).toContain("approval_stale");
  });
  it("replays close and reopen over an engine closure", () => {
    const f = facts({ closedByRequestId: "R-2" });
    expect(decideWorkItem(f, reference()).status).toBe("closed");
    expect(decideWorkItem(f, reference(), [act({ action: "reopen" })]).status).not.toBe("closed");
  });
  it("rejects invalid override values", () => {
    expect(validateOverride("approval_path", "manager", reference())).not.toBeNull();
    expect(validateOverride("estimate", "about 500", reference())).not.toBeNull();
    expect(validateOverride("association_code", "ZZZ", reference())).not.toBeNull();
  });
});
