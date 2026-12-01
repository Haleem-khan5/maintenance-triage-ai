import { describe, expect, it } from "vitest";
import { normalizeCity, parseDateTime, parseEmail, parsePhone } from "../src/ingest/normalize";
import { parseAddress, parseMoney } from "../src/domain/values";
import { mergeVendors, type VendorRow } from "../src/ingest/merge-vendors";

describe("cleaning keeps missing as missing", () => {
  it("money", () => {
    expect(parseMoney("$2,500").value).toBe(250_000);
    expect(parseMoney("1.5k").value).toBe(150_000);
    expect(parseMoney("0").value).toBe(0);
    for (const bad of ["", "TBD", "N/A", "500-700", "about 400", "1,00"]) expect(parseMoney(bad).value).toBeNull();
  });
  it("dates", () => {
    for (const s of ["2026-11-01", "11/1/2026", "Nov 1, 2026", "1-Nov-26"])
      expect(parseDateTime(s).value?.date).toBe("2026-11-01");
    expect(parseDateTime("10/3/2026 2:15 PM").value).toMatchObject({ date: "2026-10-03", time: "14:15" });
    expect(parseDateTime("2026-02-30").value).toBeNull();
    expect(parseDateTime("soon").value).toBeNull();
  });
  it("phone, email, city, address", () => {
    expect(parsePhone("(949) 555-0101").value).toBe("+19495550101");
    expect(parsePhone("555-0101").value).toBeNull();
    expect(parseEmail(" Jo <JO@X.example> ").value).toBe("jo@x.example");
    expect(normalizeCity("NEWPORT BCH, CA 92660").value).toBe("Newport Beach");
    expect(normalizeCity("").value).toBeNull();
    expect(parseAddress("12 Willow Bend Ln., #4", ["willow bend lane"])).toEqual({
      number: "12",
      street: "willow bend lane",
      unit: "4",
    });
  });
});

const row = (over: Partial<VendorRow>): VendorRow => ({
  sourceRow: 2,
  name: "Blue Pipe Plumbing Inc.",
  phone: "+19495550101",
  email: null,
  trades: ["plumbing"],
  cities: ["Irvine"],
  insuranceExpires: "2027-01-01",
  ...over,
});

describe("duplicate vendors", () => {
  it("merges the same company written differently", () => {
    const { vendors } = mergeVendors([
      row({}),
      row({ sourceRow: 3, name: "BLUE PIPE PLUMBING", cities: ["Tustin"], insuranceExpires: null }),
    ]);
    expect(vendors).toHaveLength(1);
    expect(vendors[0]).toMatchObject({ cities: ["Irvine", "Tustin"], insuranceExpires: "2027-01-01" });
  });
  it("keeps different companies with similar names apart", () => {
    expect(
      mergeVendors([row({}), row({ sourceRow: 3, name: "Blue Pipe Electric", phone: "+19495550188" })]).vendors,
    ).toHaveLength(2);
  });
  it("reports look-alikes without treating a word everyone shares as a resemblance", () => {
    const names = ["Acme Blue Pipe", "Acme Blue Electric", "Acme Gates", "Acme Roofing", "Acme Paving", "Acme Pools"];
    const rows = names.map((name, i) => row({ sourceRow: i + 2, name, phone: `+1949555010${i}` }));
    const lookalikes = mergeVendors(rows).issues.filter((x) => x.problem === "similar vendor names");
    expect(lookalikes.map((x) => x.rawValue)).toEqual(["Acme Blue Pipe / Acme Blue Electric"]);
  });
  it("blocks a vendor whose records disagree about being insured", () => {
    const { vendors } = mergeVendors([row({}), row({ sourceRow: 3, insuranceExpires: "2026-01-01" })]);
    expect(vendors[0]).toMatchObject({ insuranceStatus: "conflicting", insuranceExpires: null });
  });
});

describe("variations seen in exports", () => {
  it("merges names that differ only in spacing or a common abbreviation", () => {
    const pair = (a: string, b: string) =>
      mergeVendors([row({ name: a }), row({ sourceRow: 3, name: b })]).vendors.length;
    expect(pair("Blue Pipe Plumbing", "BluePipe Plumbing Inc.")).toBe(1);
    expect(pair("Orange County Bug Pros", "OC Bug Pros")).toBe(1);
  });
  it("keeps look-alikes with different contacts apart, and reports them", () => {
    const merged = mergeVendors([
      row({ name: "Greenfield Gardening", phone: "+19495550101", email: "a@x.example" }),
      row({ sourceRow: 3, name: "Green Field Garden Co", phone: "+17145550199", email: "b@y.example" }),
    ]);
    expect(merged.vendors).toHaveLength(2);
    expect(merged.issues.some((i) => i.problem === "similar vendor names")).toBe(true);
  });
});
