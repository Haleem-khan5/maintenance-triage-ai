import { describe, expect, it } from "vitest";
import { approvalFor, eligibleVendors, responsibilityFor, urgencyFor } from "../src/domain/policy";
import { COUNTYWIDE } from "../src/domain/values";
import { vendor } from "./helpers";

const base = {
  responsibility: "association" as const,
  urgency: "normal" as const,
  associationKnown: true,
  categoryKnown: true,
  estimateCents: 100_000,
  estimateConflict: false,
  limitCents: 250_000,
};

describe("vendor eligibility", () => {
  const eligible = (v: ReturnType<typeof vendor>) => eligibleVendors([v], "gate", "Irvine").eligible.length === 1;
  it("accepts insurance that expires on the as-of date and rejects the day before", () => {
    expect(eligible(vendor({ insuranceExpires: "2026-11-01" }))).toBe(true);
    expect(eligible(vendor({ insuranceExpires: "2026-10-31" }))).toBe(false);
  });
  it("treats missing or conflicting insurance as not eligible", () => {
    expect(eligible(vendor({ insuranceExpires: null, insuranceStatus: "missing" }))).toBe(false);
    expect(eligible(vendor({ insuranceExpires: null, insuranceStatus: "conflicting" }))).toBe(false);
  });
  it("requires the city and the exact trade", () => {
    expect(eligible(vendor({ cities: ["Tustin"] }))).toBe(false);
    expect(eligible(vendor({ cities: [COUNTYWIDE] }))).toBe(true);
    expect(eligible(vendor({ trades: ["fencing"] }))).toBe(false);
  });
  it("returns nobody when the city or kind of work is unknown", () => {
    expect(eligibleVendors([vendor()], "unknown", "Irvine").eligible).toEqual([]);
    expect(eligibleVendors([vendor()], "gate", null).eligible).toEqual([]);
  });
});

describe("spending approval", () => {
  it("is manager at or under the limit and board above it", () => {
    expect(approvalFor({ ...base, estimateCents: 250_000 }).path).toBe("manager");
    expect(approvalFor({ ...base, estimateCents: 250_001 }).path).toBe("board");
  });
  it("never treats a missing limit as zero or unlimited", () => {
    expect(approvalFor({ ...base, limitCents: null }).path).toBe("needs_human_review");
    expect(approvalFor({ ...base, limitCents: null, estimateCents: 1 }).path).toBe("needs_human_review");
  });
  it("sends unknown or conflicting estimates to a person", () => {
    expect(approvalFor({ ...base, estimateCents: null }).path).toBe("needs_human_review");
    expect(approvalFor({ ...base, estimateConflict: true }).path).toBe("needs_human_review");
  });
  it("treats a zero limit as a real limit", () => {
    expect(approvalFor({ ...base, limitCents: 0 }).path).toBe("board");
  });
  it("allows emergency dispatch without estimate or limit, capped at $5,000", () => {
    const open = approvalFor({ ...base, urgency: "emergency", estimateCents: null, limitCents: null });
    expect(open).toMatchObject({ path: "emergency_dispatch", boardRequiredAboveCap: false });
    expect(approvalFor({ ...base, urgency: "emergency", estimateCents: 500_000 }).boardRequiredAboveCap).toBe(false);
    expect(approvalFor({ ...base, urgency: "emergency", estimateCents: 500_001 }).boardRequiredAboveCap).toBe(true);
  });
  it("does not use the emergency exception when ownership or association is in doubt", () => {
    expect(approvalFor({ ...base, urgency: "emergency", responsibility: "unclear" }).path).toBe("needs_human_review");
    expect(approvalFor({ ...base, urgency: "emergency", associationKnown: false }).path).toBe("needs_human_review");
  });
  it("never dispatches for an owner item", () => {
    expect(approvalFor({ ...base, urgency: "emergency", responsibility: "owner" }).path).toBe("none");
  });
});

describe("urgency and responsibility", () => {
  it("ranks hazards, then cosmetic/informational, else normal", () => {
    expect(urgencyFor({ hazards: ["gas"], cosmetic: true, informational: false }).urgency).toBe("emergency");
    expect(urgencyFor({ hazards: ["security_risk"], cosmetic: false, informational: false }).urgency).toBe("high");
    expect(urgencyFor({ hazards: [], cosmetic: true, informational: false }).urgency).toBe("low");
    expect(urgencyFor({ hazards: [], cosmetic: false, informational: false }).urgency).toBe("normal");
  });
  it("splits common areas from in-unit items and admits doubt", () => {
    expect(responsibilityFor("roof", "inside_unit").value).toBe("association");
    expect(responsibilityFor("disposal", "inside_unit").value).toBe("owner");
    expect(responsibilityFor("appliance", "common_area").value).toBe("unclear");
    expect(responsibilityFor("unknown", "inside_unit").value).toBe("unclear");
  });
});
