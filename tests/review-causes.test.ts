import { describe, expect, it } from "vitest";
import { gapReport } from "../src/domain/review-causes";
import { association, extraction, reference, request, run, vendor } from "./helpers";

const gate = extraction({ category: "gate", component: "entry_gate" });
const estimate = (requestId: string) => ({
  requestId,
  id: `E-${requestId}`,
  amountCents: 10_000,
  vendorId: "gk",
  vendorName: "Gate Co",
});

function reportFor(
  over: Parameters<typeof reference>[0] = {},
  withEstimate = false,
  model = gate,
  text = "The entry gate keypad is broken.",
) {
  const r = request(text);
  const ref = reference(over);
  const out = run([r], { reference: ref, model: { [r.id]: model }, estimates: withEstimate ? [estimate(r.id)] : [] });
  return gapReport(out.workItems, ref);
}

describe("why a person is still needed", () => {
  it("counts an item with everything in place as only waiting for approval", () => {
    const report = reportFor({}, true);
    expect(report).toMatchObject({ total: 1, gaps: [] });
    expect(report.ready).toHaveLength(1);
  });
  it("names a missing estimate as the one thing to get", () => {
    const [gap] = reportFor().gaps;
    expect(gap).toMatchObject({ key: "estimate", kind: "information", clears: 1 });
  });
  it("lists a missing limit and a missing estimate separately, and neither clears the item alone", () => {
    const report = reportFor({ associations: [association({ managerLimitCents: null })] });
    expect(report.gaps.map((g) => g.key).sort()).toEqual(["estimate", "limit:AAA"]);
    expect(report.gaps.every((g) => g.clears === 0)).toBe(true);
  });
  it("says why no vendor is eligible", () => {
    const report = reportFor({ vendors: [vendor({ insuranceExpires: "2026-01-01" })] }, true);
    const gap = report.gaps.find((g) => g.key === "vendor:gate:Irvine")!;
    expect(gap.how).toMatch(/insurance expired 2026-01-01/);
  });
  it("does not promise that answering a classification question finishes the item", () => {
    const unnamed = extraction({ category: "unknown", component: "common_area" });
    const report = reportFor({}, true, unnamed, "Something in the clubhouse is broken.");
    expect(report.gaps.length).toBeGreaterThan(0);
    expect(report.gaps.every((g) => g.clears === 0)).toBe(true);
  });
});
