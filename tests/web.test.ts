import { describe, expect, it } from "vitest";
import { filterQuery, itemHref, parseFilter } from "../src/web/filters";
import { nextStep, unshownWarnings, waiting } from "../src/web/format";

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

describe("how long an item has waited", () => {
  it("counts Pacific calendar days up to the processing date", () => {
    // 5 October 01:55 UTC is still the evening of the 4th in California.
    expect(waiting("needs_review", "2026-10-05T01:55:00Z")).toBe("waiting 28 days");
    expect(waiting("open", "2026-10-31T19:00:00Z")).toBe("waiting 1 day");
    expect(waiting("open", "2026-11-01T19:00:00Z")).toBe("received today");
  });
  it("says nothing when the item is finished or the date is unusable", () => {
    expect(waiting("closed", "2026-10-01T19:00:00Z")).toBeNull();
    expect(waiting("approved", "2026-10-01T19:00:00Z")).toBeNull();
    expect(waiting("open", null)).toBeNull();
    expect(waiting("open", "2026-11-05T19:00:00Z")).toBeNull();
  });
});

describe("warnings beside a message", () => {
  const ignored = "The message contains instructions aimed at the system. They were ignored.";
  it("keeps them visible once the item is closed", () => {
    expect(unshownWarnings("R1", [ignored], { status: "closed", blockers: [], flags: [] })).toEqual([ignored]);
  });
  it("does not repeat what the review panel already says", () => {
    const item = {
      status: "needs_review",
      blockers: ["No usable estimate yet."],
      flags: [{ message: `R1: ${ignored}` }],
    };
    expect(unshownWarnings("R1", [ignored, "No usable estimate yet.", "Something else."], item)).toEqual([
      "Something else.",
    ]);
  });
});
