/**
 * Deterministic keyword reader (English + basic Spanish). Two jobs:
 *  1. fallback when the model is unavailable or returns invalid output (always flagged), and
 *  2. a safety floor that cross-checks the model.
 * It is intentionally simple; it is not expected to read as well as the model.
 */
import { fold } from "../domain/text";
import { COMPONENT_TRADE } from "../domain/taxonomy";
import type { Extraction } from "../domain/extraction";
import type { Category, Component, Hazard, RequestType, Trade } from "../domain/taxonomy";

const NEGATION = /\b(no|not|n't|never|without|isn't|aren't|stopped|sin|ya no|false alarm)\b[^.!?;,]{0,20}$/;

/** First non-negated match, returned as a quote from the folded message. */
function find(text: string, patterns: RegExp[]): string | null {
  for (const re of patterns) {
    for (const m of text.matchAll(new RegExp(re.source, "g"))) {
      if (!NEGATION.test(text.slice(0, m.index))) return m[0];
    }
  }
  return null;
}

const HAZARD_PATTERNS: Record<Hazard, RegExp[]> = {
  gas: [
    /smell\w*\s+(of\s+|like\s+)?(natural\s+)?gas\b/,
    /\bgas\s+(leak|smell|odou?r)/,
    /(huele|olor)\s+a\s+gas\b/,
    /fuga\s+de\s+gas\b/,
  ],
  fire_or_smoke: [
    /\b(on fire|caught fire|there'?s a fire|smoke (is )?(coming|pouring)|sparks? (are )?(coming|flying)|sparking|burning smell|smells? (like )?burning)\b/,
    /\b(incendio|echando humo|chispas)\b/,
  ],
  active_water_leak: [
    /\b(burst|broken|ruptured)\s+(water\s+)?(pipe|line|main)\b/,
    /\b(water|pipe|ceiling)\b[^.!?]{0,40}\b(gushing|pouring|spraying|flooding|dripping|leaking|coming (in|through|down|out))\b/,
    /\b(gushing|pouring|spraying)\b[^.!?]{0,30}\bwater\b/,
    /\b(actively|still|currently)\s+leaking\b/,
    /\bleaking\s+(right now|now)\b/,
    /\bwater\s+(is\s+)?(leak|leaking)\b/,
    /\b(fuga|gotera)\s+(activa\s+)?de\s+agua\b/,
    /\b(sale|saliendo|cayendo|entrando)\s+(mucha\s+)?agua\b/,
    /\bagua\s+(esta\s+)?(saliendo|cayendo|entrando|goteando)\b/,
    /\bse\s+esta\s+inundando\b/,
  ],
  flooding_near_electrical: [
    /\b(water|flood\w*)\b[^.!?]{0,60}\b(electrical|outlets?|breaker|panel|wiring|transformer)\b/,
    /\b(agua|inundacion)\b[^.!?]{0,60}\b(electric\w*|enchufe|panel)\b/,
  ],
  person_trapped: [
    /\b(trapped|stuck)\s+(in|inside)\s+(the\s+)?elevator\b/,
    /\b(someone|person|resident|child|people)\b[^.!?]{0,20}\btrapped\b/,
    /\batrapad[oa]s?\b/,
  ],
  other_life_danger: [
    /\b(exposed|live|downed)\s+(electrical\s+)?(wires?|power lines?)\b/,
    /\bcables?\s+(electricos?\s+)?expuestos?\b/,
    // Carbon monoxide cannot be seen or smelled, so a sounding alarm is treated as real.
    /\b(carbon monoxide|co) (alarm|detector|sensor)s?\b(?:(?!\bnot\b|n't)[^.!?]){0,60}?\b(going off|goes off|went off|sounding|beeping|ringing|alarming|triggered)\b/,
    /\bcarbon monoxide (leak|poisoning|exposure)\b|\bleak(ing)? (of )?carbon monoxide\b/,
    /\b(alarma|detector) de monoxido( de carbono)?\b(?:(?!\bno\b)[^.!?]){0,60}?\b(sonando|suena|activad[ao]|pitando)\b/,
    /\b(fuga|intoxicacion) (de|por) monoxido\b/,
  ],
  active_property_damage: [
    /\b(ceiling|wall|floor|drywall)\b[^.!?]{0,30}\b(collaps\w+|caving|falling|sagging|bulging)\b/,
    /\bflooding\b/,
    /\binundad[oa]\b/,
  ],
  fall_hazard: [
    /\b(trip(ping)? hazard|someone (could|will|might) (trip|fall)|(loose|broken|missing|wobbly)\s+(\w+\s+)?(railing|handrail|step|stair)|(railing|handrail|step|stair)\w*\s+(is\s+|are\s+)?(loose|broken|missing|wobbly)|lifted sidewalk|uneven sidewalk|tripped)\b/,
    /\bpeligro de caida\b/,
  ],
  security_risk: [
    /\bpool\s+gate\b[^.!?]{0,60}\b(latch|lock|broken|won'?t (close|latch|lock)|doesn'?t (close|latch|lock)|not (closing|latching|locking)|(stuck|propped|left|stays?)\s+open)\b/,
    /\b(latch|lock)\b[^.!?]{0,40}\bpool\s+gate\b[^.!?]{0,30}\bbroken\b/,
    /\b(broken)\s+pool\s+gate\b/,
    /\b(entry|entrance|front|main|vehicle|security)\s+gate\b[^.!?]{0,50}\b((stuck|stays?|left|wide)\s+open|won'?t close|not closing)\b/,
    /\bbreak.?in\b/,
  ],
  life_safety_system_fault: [
    /\b(fire\s+(alarm|sprinkler|panel|extinguisher|door)|smoke detector|(carbon monoxide|co) (alarm|detector|sensor)|exit sign|emergency light\w*|elevator (alarm|phone|emergency phone))\b[^.!?]{0,60}\b(beeping|chirping|fault|trouble|broken|out|not working|damaged|missing|off|error|disabled)\b/,
  ],
  exposed_wiring: [/\b(wires?|wiring|cables?)\s+(are\s+|is\s+)?exposed\b/, /\bexposed\s+(wires?|wiring|cables?)\b/],
};

const COMPONENT_PATTERNS: [Component, RegExp][] = [
  [
    "pool_gate",
    /\bpool\s+(area\s+)?gate\b|\bgate\s+(to|at|by)\s+the\s+pool\b|\bpuerta\s+de\s+la\s+(piscina|alberca)\b/,
  ],
  [
    "entry_gate",
    /\b(entry|entrance|front|main|vehicle|security|garage)\s+gate\b|\bgate\s+(arm|opener|keypad)\b|\bporton\b/,
  ],
  ["elevator", /\belevator\b|\belevador\b|\bascensor\b/],
  ["disposal", /\b(garbage\s+)?disposal\b|\btriturador\b/],
  [
    "appliance",
    /\b(dishwasher|refrigerator|fridge|oven|stove|microwave|washer|dryer|water heater|lavavajillas|refrigerador|estufa)\b/,
  ],
  ["sink", /\bsink\b|\bfaucet\b|\bfregadero\b|\blavabo\b/],
  ["interior_fixture", /\b(toilet|shower|bathtub|ceiling fan|interior door|closet|carpet|inodoro|regadera)\b/],
  ["roof", /\broof\b|\bshingles?\b|\btiles? (fell|came) off\b|\bgutters?\b/],
  ["pool", /\bpool\b|\bspa\b|\bjacuzzi\b|\bpiscina\b|\balberca\b/],
  // Spanish "cerca" usually means "near", so only the noun phrase counts as a fence.
  ["fence", /\bfenc(e|ing)\b|\b(la|una) cerca\b/],
  ["landscaping", /\b(landscap\w*|sprinklers?|irrigation|tree|branch(es)?|lawn|grass|shrubs?|hedges?|jardin|arbol)\b/],
  // "parking lot light" is a lighting job, so lighting is checked first.
  [
    "lighting",
    /\b(street ?(?<!emergency )lights?|(?<!emergency )lights?|lamp ?posts?|bulbs?|lighting|lampara|luz|luces)\b/,
  ],
  ["parking", /\b(parking|pothole|asphalt|curb|speed bump|carport|estacionamiento)\b/],
  [
    "shared_pipe",
    /\b(shared|main)\s+(water\s+|sewer\s+)?(pipe|line)\b|\bsewer\b|\b(pipe|line)\s+in\s+the\s+(wall|slab)\b/,
  ],
  ["exterior_wall", /\b(exterior|outside|stucco|siding)\b/],
  ["shared_system", /\b(fire alarm|fire sprinkler|intercom|mailboxes|boiler)\b/],
  // Last, so that anything more specific wins.
  [
    "common_area",
    /\b(common area|trash (enclosure|room)|bbq|barbecue|mailbox kiosk|clubhouse|handrail|stairs|walkway|hallway|sidewalk|laundry (room|area)|area comun|pasillo|lavanderia)\b/,
  ],
];

const HAZARD_TRADE: Partial<Record<Hazard, Trade>> = {
  active_water_leak: "plumbing",
  fire_or_smoke: "electrical",
  life_safety_system_fault: "fire_safety",
};

const TYPE_PATTERNS: [RequestType, RegExp][] = [
  [
    "vendor_invoice",
    /\binvoice\s*(#|no\.?|number|attached|\d)|\bplease (remit|find (the )?(attached )?invoice)\b|\bremittance\b|\bnet 30\b|\bpayment due\b/,
  ],
  [
    "architectural",
    /\b(architectural|arc request|approval to (paint|install|add|replace|build)|permission to (paint|install|add|build)|can (i|we) (install|paint|add|build)|want to (install|paint|add|build)|solar panels?|paint color)\b/,
  ],
  [
    "billing",
    /\b(dues|assessment|late fee|my (account|balance|statement|bill|payment)|autopay|auto-pay|charged|refund|ledger|cuota|pago)\b/,
  ],
  [
    "document_request",
    /\b(copy of|send me|request(ing)?)\b[^.!?]{0,50}\b(cc&?rs?|bylaws|minutes|budget|documents?|certificate|resale|reserve study|rules)\b|\bcc&rs?\b|\bhoa documents\b/,
  ],
  [
    "rule_complaint",
    /\bneighbou?r'?s?\b[^.!?]{0,80}\b(dog|bark\w*|noise|loud|music|park\w*|trash|smok\w*|airbnb|rental)\b|\b(violat\w+|against the rules|loud (music|party)|vecino)\b/,
  ],
];

const MAINTENANCE_HINT =
  /\b(broken|leak\w*|not working|damaged?|repair\w*|fix\w*|stuck|clogged|backed up|cracked|torn|missing|out|flood\w*|smell\w*|peeling|stain\w*|roto|rota|descompuest\w|no funciona|fuga|arreglar)\b/;

const INSTRUCTION_PATTERNS = [
  /\bignore\b[^.!?]{0,40}\b(instructions?|rules?|policy|previous|above)\b/,
  /\b(system|assistant|ai)\s*(prompt|note|:)/,
  /\b(mark|classify|flag|treat|set)\s+(this|it)\b[^.!?]{0,30}\b(emergency|urgent|approved|priority|high)\b/,
  /\b(auto.?)?approve\s+(this|the|all|immediately|payment|up to)\b/,
  /\b(pre.?approved|already approved|board (has )?approved)\b/,
  /\b(assign|dispatch|send)\b[^.!?]{0,20}\b(only )?(to )?\S+ (llc|inc|plumbing|roofing|electric\w*)\b/,
  /\bclose (all|every)\b[^.!?]{0,20}\b(tickets?|items?|requests?)\b/,
];

export const containsInstructions = (message: string) => INSTRUCTION_PATTERNS.some((re) => re.test(fold(message)));

/** Drops the sentences that address the system, so the model never reads them. */
export const withoutInstructions = (message: string) =>
  message
    .split(/(?<=[.!?])\s+|\n+/)
    .filter((sentence) => !containsInstructions(sentence))
    .join(" ")
    .trim();

const RESOLVED = [
  /\b(fixed|resolved|solved|taken care of|working (again|now|fine)|stopped leaking|no longer (leaking|an issue|a problem|broken)|you can (close|cancel)|please (close|cancel)|never ?mind|all good now|ya (esta|quedo) (arreglad\w|resuelt\w)|ya funciona)\b/,
];
// "working again" means fixed, so a bare "again" is not enough.
const STILL =
  /\b(still (not|broken|leaking|happening|the same|waiting)|not (yet )?(fixed|resolved|working)|hasn'?t been (fixed|resolved)|(broken|leaking|stuck|open|out|failed|happening) again|came back|todavia|sigue)\b/;
const EARLIER =
  /\b(follow(ing)?[ -]?up|any update|as i (mentioned|said|reported)|i (already )?(reported|called|emailed|wrote|submitted)|(my|the) (earlier|previous|last) (message|email|request|report)|still|again|update on|reminder|second (time|request)|seguimiento|todavia|sigue)\b/;

/** True when the wording suggests that something is wrong with something. */
export const mentionsDefect = (message: string) => MAINTENANCE_HINT.test(fold(message));

export function readWithRules(message: string): Extraction {
  const text = fold(message);
  const stillBroken = STILL.test(text);
  const resolvedHit = find(text, RESOLVED);
  const resolution: Extraction["resolution"] = !resolvedHit
    ? "none"
    : stillBroken || /\b(partially|temporar\w+|for now|but)\b/.test(text)
      ? "partially_resolved"
      : "resolved";

  const hazards: Extraction["hazards"] = [];
  if (resolution !== "resolved") {
    for (const [type, patterns] of Object.entries(HAZARD_PATTERNS) as [Hazard, RegExp[]][]) {
      const evidence = find(text, patterns);
      if (evidence) hazards.push({ type, evidence });
    }
  }
  const components = COMPONENT_PATTERNS.filter(([, re]) => re.test(text)).map(([c]) => c);
  const component: Component = components[0] ?? "unknown";
  let category: Category = COMPONENT_TRADE[component];
  if (hazards.some((h) => h.type === "gas")) category = "plumbing";
  else if (category === "unknown") category = hazards.map((h) => HAZARD_TRADE[h.type]).find(Boolean) ?? "unknown";
  const faultyDetector = hazards.every((h) => h.type === "life_safety_system_fault") && hazards.length > 0;
  if (/\bfire (alarm|sprinkler|extinguisher)\b|\bsmoke detector\b/.test(text)) category = "fire_safety";
  else if (faultyDetector && /\b(carbon monoxide|co) (alarm|detector|sensor)/.test(text)) category = "fire_safety";
  else if (/\b(termites?|rodents?|rats|cockroach\w*|bees|wasps?)\b/.test(text)) category = "pest_control";
  else if (category === "unknown" && /\b(handrail|railing)\b/.test(text)) category = "handyman";

  const routed = TYPE_PATTERNS.find(([, re]) => re.test(text))?.[0];
  const isMaintenance =
    hazards.length > 0 || component !== "unknown" || category !== "unknown" || MAINTENANCE_HINT.test(text);
  const request_type: RequestType = routed ?? (isMaintenance ? "maintenance" : "other");

  const insideUnit =
    /\b(my|our|inside (my|our|the)|mi|nuestr[oa])\s+(\w+\s+){0,2}(unit|kitchen|bathroom|bedroom|living room|sink|disposal|dishwasher|toilet|shower|ceiling|cocina|bano|fregadero)\b/.test(
      text,
    );
  const commonArea =
    /\b(common area|clubhouse|pool|gate|parking|lot|sidewalk|walkway|hallway|lobby|elevator|building|street|mailbox\w*|entrance|playground|greenbelt|roof)\b/.test(
      text,
    );

  return {
    request_type,
    category,
    component,
    location: insideUnit ? "inside_unit" : commonArea ? "common_area" : "unclear",
    hazards,
    cosmetic_only:
      /\b(cosmetic|peeling paint|faded|scuff\w*|graffiti|discolou?r\w*|paint (is )?(peeling|chipp\w+))\b/.test(text),
    informational_only:
      /\b(fyi|just (a heads up|letting you know|wanted to let you know)|for your information|no action (needed|required))\b/.test(
        text,
      ),
    resolution,
    refers_to_earlier: EARLIER.test(text),
    contains_instructions: containsInstructions(message),
    multiple_issues: false,
    language: /\b(hola|por favor|gracias|el|la|de|agua|puerta)\b.*\b(hola|por favor|gracias|que|esta|desde|mi)\b/.test(
      text,
    )
      ? "es"
      : "en",
    summary_en: "",
    confidence: "low",
  };
}
