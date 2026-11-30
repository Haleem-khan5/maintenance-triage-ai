import type { Association, Vendor } from "../src/domain/policy";
import { runTriage } from "../src/domain/triage/run-triage";
import { type RequestInput } from "../src/domain/triage/types";
import { reconcile } from "../src/reading/reconcile";
import type { Extraction } from "../src/domain/extraction";
import type { EstimateFact, Reference } from "../src/domain/work-item";

export const association = (over: Partial<Association> = {}): Association => ({
  code: "AAA",
  name: "A",
  city: "Irvine",
  managerLimitCents: 250_000,
  streets: ["willow lane"],
  ...over,
});
export const vendor = (over: Partial<Vendor> = {}): Vendor => ({
  id: "gk",
  name: "Gate Co",
  trades: ["gate"],
  cities: ["Irvine"],
  insuranceExpires: "2027-01-01",
  insuranceStatus: "known",
  ...over,
});
export const reference = (over: Partial<Reference> = {}): Reference => ({
  associations: [association(), association({ code: "BBB", city: "Tustin", streets: ["anchor way"] })],
  vendors: [vendor(), vendor({ id: "pl", name: "Pipe Co", trades: ["plumbing"] })],
  ...over,
});

export const extraction = (over: Partial<Extraction> = {}): Extraction => ({
  request_type: "maintenance",
  category: "gate",
  component: "pool_gate",
  location: "common_area",
  hazards: [],
  cosmetic_only: false,
  informational_only: false,
  resolution: "none",
  refers_to_earlier: false,
  contains_instructions: false,
  multiple_issues: false,
  language: "en",
  summary_en: "",
  confidence: "high",
  ...over,
});

let counter = 0;
export const request = (message: string, over: Partial<RequestInput> = {}): RequestInput => {
  counter++;
  return {
    id: `R-${counter}`,
    receivedAt: new Date(Date.UTC(2026, 9, 1) + counter * 3_600_000).toISOString(),
    channel: "email",
    senderName: `Person Number${counter}`,
    senderEmail: `p${counter}@x.example`,
    senderPhone: null,
    associationCode: "AAA",
    associationCodeRaw: "AAA",
    address: `${counter} Willow Lane`,
    message,
    ...over,
  };
};

/** Runs the engine with rules-only readings unless a model extraction is supplied per request id. */
export function run(
  requests: RequestInput[],
  options: {
    reference?: Reference;
    model?: Record<string, Extraction>;
    estimates?: (EstimateFact & { requestId: string })[];
  } = {},
) {
  const analyses = new Map(
    requests.map((r) => {
      const m = options.model?.[r.id];
      return [r.id, reconcile(r.message, m ? { ok: true, extraction: m } : null)];
    }),
  );
  const result = runTriage({
    requests,
    analyses,
    reference: options.reference ?? reference(),
    estimates: options.estimates ?? [],
  });
  const row = (r: RequestInput) => result.rows.find((x) => x.requestId === r.id)!;
  const item = (r: RequestInput) => result.workItems.find((w) => w.id === row(r).workItemId)!;
  return { ...result, row, item };
}
