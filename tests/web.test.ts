import { describe, expect, it } from "vitest";
import { filterQuery, itemHref, parseFilter } from "../src/web/filters";
import { nextStep } from "../src/web/format";

describe("queue links", () => {
  it("keeps valid filters and drops unknown values", () => {
    expect(parseFilter({ status: "closed", urgency: "high", q: "  gate " })).toMatchObject({
      status: "closed",
      urgency: "high",
      search: "gate",
    });
    expect(parseFilter({ status: "toString", urgency: "huge", q: ["a", "b"] })).toEqual({
      association: "",
      status: "active",
      urgency: "",
      search: "",
    });
  });
  it("carries the view into an item link and back", () => {
    const view = parseFilter({ status: "needs_review", q: "a&b=c" });
    const from = new URL(itemHref("WI-1", view), "http://x").searchParams.get("from")!;
    expect(parseFilter(Object.fromEntries(new URLSearchParams(from)))).toEqual(view);
    expect(filterQuery(parseFilter({}))).toBe("");
  });
});

describe("next step label", () => {
  const base = {
    status: "needs_review",
    kind: "maintenance",
    responsibility: "association",
    category: "gate",
    associationCode: "A",
    vendorText: "Gate Co",
    urgency: "normal",
    estimateCents: 100,
    approval: { path: "manager" },
    flags: [] as { code: string }[],
  };
  const label = (over: Partial<typeof base>) => nextStep({ ...base, ...over }).label;
  it("never says dispatch when something still blocks it", () => {
    const emergency = { urgency: "emergency", approval: { path: "emergency_dispatch" } };
    expect(label(emergency)).toBe("Dispatch now");
    expect(label({ ...emergency, flags: [{ code: "model_unavailable" }] })).toBe("Check now, then dispatch");
    expect(label({ ...emergency, vendorText: "no eligible vendor" })).toBe("Find a vendor: none eligible");
    expect(label({ ...emergency, responsibility: "unclear" })).toBe("Decide who is responsible");
  });
  it("says ready only for items with nothing flagged", () => {
    expect(label({ status: "open" })).toBe("Ready to approve");
    expect(label({})).toBe("Check flags, then approve");
    expect(label({ approval: { path: "board" } })).toBe("Get board approval");
    expect(label({ approval: { path: "needs_human_review" }, estimateCents: null as never })).toBe("Add an estimate");
  });
});
