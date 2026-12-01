export const TRADES = [
  "plumbing",
  "roofing",
  "electrical",
  "landscaping",
  "pool",
  "gate",
  "fencing",
  "elevator",
  "painting",
  "paving",
  "fire_safety",
  "pest_control",
  "hvac",
  "handyman",
  "restoration",
] as const;
export type Trade = (typeof TRADES)[number];

/**
 * Trades a vendor may hold that no request is classified as. Water-damage restoration is clean-up
 * after a leak; it does not repair one, so it must never stand in for plumbing or roofing.
 */
const VENDOR_ONLY_TRADES: readonly Trade[] = ["restoration"];
export type Category = Trade | "unknown";
export const CATEGORIES: readonly Category[] = [
  ...TRADES.filter((trade) => !VENDOR_ONLY_TRADES.includes(trade)),
  "unknown",
];

// Order matters: the first pattern that matches wins.
const TRADE_SYNONYMS: [RegExp, Trade][] = [
  [/fire|alarm|sprinkler system|extinguisher|life safety/, "fire_safety"],
  [/pest|exterminat|termite|rodent/, "pest_control"],
  [/pool|spa/, "pool"],
  [/elevator|lift/, "elevator"],
  [/hvac|heating|air cond/, "hvac"],
  [/water damage|restoration/, "restoration"],
  [/plumb|pipe|drain/, "plumbing"],
  [/roof|gutter/, "roofing"],
  [/electric|lighting/, "electrical"],
  [/landscap|irrigation|tree|garden|lawn/, "landscaping"],
  [/gate|access control/, "gate"],
  [/fenc/, "fencing"],
  [/paint/, "painting"],
  [/paving|asphalt|concrete|parking|striping/, "paving"],
  [/handy|general maint|general repair/, "handyman"],
];

export function normalizeTrade(raw: string): Trade | null {
  const s = raw.toLowerCase();
  return TRADE_SYNONYMS.find(([re]) => re.test(s))?.[1] ?? null;
}

export const ASSOCIATION_COMPONENTS = [
  "roof",
  "exterior_wall",
  "shared_pipe",
  "landscaping",
  "pool",
  "pool_gate",
  "entry_gate",
  "fence",
  "elevator",
  "parking",
  "lighting",
  "shared_system",
  // Anything else that is plainly in a shared area: trash enclosure, clubhouse, stairs, mailbox kiosk.
  "common_area",
] as const;
export const OWNER_COMPONENTS = ["sink", "disposal", "appliance", "interior_fixture"] as const;
export const COMPONENTS = [...ASSOCIATION_COMPONENTS, ...OWNER_COMPONENTS, "unknown"] as const;
export type Component = (typeof COMPONENTS)[number];

/** Things a community typically has one of, so two reports are likely the same problem. */
export const SHARED_SINGLETONS: readonly Component[] = ["pool", "pool_gate", "entry_gate", "elevator"];

export const REQUEST_TYPES = [
  "maintenance",
  "billing",
  "architectural",
  "rule_complaint",
  "document_request",
  "vendor_invoice",
  "other",
] as const;
export type RequestType = (typeof REQUEST_TYPES)[number];

export const ROUTES: Record<RequestType, string> = {
  maintenance: "maintenance_queue",
  billing: "accounting",
  architectural: "architectural_review",
  rule_complaint: "compliance",
  document_request: "records",
  vendor_invoice: "accounts_payable",
  other: "manager_inbox",
};

export const EMERGENCY_HAZARDS = [
  "gas",
  "fire_or_smoke",
  "active_water_leak",
  "flooding_near_electrical",
  "person_trapped",
  "other_life_danger",
  "active_property_damage",
] as const;
export const HIGH_HAZARDS = ["fall_hazard", "security_risk", "life_safety_system_fault", "exposed_wiring"] as const;
export const HAZARDS = [...EMERGENCY_HAZARDS, ...HIGH_HAZARDS] as const;
export type Hazard = (typeof HAZARDS)[number];

export const URGENCIES = ["emergency", "high", "normal", "low"] as const;
export type Urgency = (typeof URGENCIES)[number];
export const urgencyRank = (u: Urgency) => URGENCIES.indexOf(u);

export type Responsibility = "association" | "owner" | "unclear" | "not_applicable";
export type ApprovalPath = "manager" | "board" | "emergency_dispatch" | "needs_human_review" | "none";

export const AS_OF = "2026-11-01";
export const MAX_MESSAGE_CHARS = 8000;
export const EMERGENCY_CAP_CENTS = 500_000;

/** The trade each broken thing needs. */
export const COMPONENT_TRADE: Record<Component, Category> = {
  roof: "roofing",
  exterior_wall: "painting",
  shared_pipe: "plumbing",
  landscaping: "landscaping",
  pool: "pool",
  pool_gate: "gate",
  entry_gate: "gate",
  fence: "fencing",
  elevator: "elevator",
  parking: "paving",
  lighting: "electrical",
  shared_system: "unknown",
  sink: "plumbing",
  disposal: "plumbing",
  appliance: "handyman",
  interior_fixture: "handyman",
  unknown: "unknown",
  common_area: "unknown",
};
