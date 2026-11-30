import { describe, expect, it, vi } from "vitest";
import { extractWithModel, jsonSchema, openAiClient } from "../src/reading/model-client";
import { extraction } from "./helpers";

const options = { model: "m", delayMs: 0 };

describe("model failure handling", () => {
  it("accepts valid output", async () => {
    const out = await extractWithModel("x", { ...options, client: async () => JSON.stringify(extraction()) });
    expect(out.ok).toBe(true);
  });
  it.each([
    ["not json", "oops"],
    ["wrong enum", JSON.stringify({ ...extraction(), category: "wizardry" })],
    ["extra decision field", JSON.stringify({ ...extraction(), urgency: "emergency", vendor: "Shady Co" })],
  ])("rejects %s after retrying", async (_, reply) => {
    const client = vi.fn(async () => reply);
    expect((await extractWithModel("x", { ...options, client })).ok).toBe(false);
    expect(client).toHaveBeenCalledTimes(3);
  });
  it("does not retry a bad API key and never throws", async () => {
    const fetchImpl = vi.fn(async () => new Response("bad key", { status: 401 }));
    const out = await extractWithModel("x", { ...options, client: openAiClient("k", "m", fetchImpl as typeof fetch) });
    expect(out.ok).toBe(false);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
  it("gives the model no field for urgency, vendor or approval, in a strict schema", () => {
    const schema = jsonSchema() as { properties: object; required: string[]; additionalProperties: boolean };
    expect(Object.keys(schema.properties).filter((k) => /urgency|vendor$|approv|estimate/.test(k))).toEqual([]);
    expect(schema.additionalProperties).toBe(false);
    expect(schema.required).toHaveLength(Object.keys(schema.properties).length);
  });
});
