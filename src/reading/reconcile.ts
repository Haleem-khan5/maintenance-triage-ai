/**
 * Combines the model's reading with the keyword reading. Disagreements are resolved toward the safer
 * outcome and always raise a flag; nothing here silently trusts either side.
 */
import type { Analysis, Extraction, Flag } from "../domain/extraction";
import { COMPONENT_TRADE, EMERGENCY_HAZARDS, MAX_MESSAGE_CHARS, type Hazard } from "../domain/taxonomy";
import { fold } from "../domain/text";
import { containsInstructions, mentionsDefect, readWithRules, withoutInstructions } from "./keywords";
import { addressesTheSystem, checkHazards, describeAsIntermittent, isUnitExteriorLight } from "./message-checks";
import type { LlmResult } from "./model-client";

const squash = (s: string) =>
  fold(s)
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
const isEmergency = (h: Hazard) => (EMERGENCY_HAZARDS as readonly string[]).includes(h);
const label = (value: string) => value.replace(/_/g, " ");

type AddFlag = (code: string, message: string) => void;

export function reconcile(message: string, llm: LlmResult | null): Analysis {
  const keywords = readWithRules(message.slice(0, MAX_MESSAGE_CHARS));
  const flags: Flag[] = [];
  const flag: AddFlag = (code, text) => flags.push({ code, message: text });
  let result: Analysis;

  if (!llm || !llm.ok) {
    result = { ...keywords, source: "rules_fallback", flags };
    flag(
      "model_unavailable",
      `Read by keyword rules only (${llm ? llm.error : "no API key configured"}). Check the reading.`,
    );
  } else {
    result = { ...crossCheck(message, llm.extraction, keywords, flag), flags };
    fillGaps(result, keywords, flag);
  }

  settleInstructions(message, result);
  settleHazards(message, result, keywords, flag);
  if (isUnitExteriorLight(message) && ["interior_fixture", "lighting"].includes(result.component)) {
    Object.assign(result, { component: "interior_fixture", location: "unclear" });
  }
  addMessageFlags(message, result, flag);
  return result;
}

/** Compares the model with the keyword reading and keeps whatever is safer. */
function crossCheck(message: string, m: Extraction, keywords: Extraction, flag: AddFlag): Analysis {
  const result: Analysis = { ...m, hazards: [...m.hazards], source: "llm", flags: [] };
  for (const h of m.hazards) {
    if (!squash(h.evidence) || !squash(message).includes(squash(h.evidence))) {
      flag("unverified_hazard", `Model reported "${h.type}" but its quote is not in the message.`);
    }
  }
  // Safety floor: a hazard the keywords see and the model missed is kept, and a person decides.
  if (m.resolution !== "resolved") {
    for (const h of keywords.hazards) {
      const covered = m.hazards.some((x) => x.type === h.type || isEmergency(x.type) >= isEmergency(h.type));
      if (!covered) {
        result.hazards.push(h);
        flag(
          "model_missed_hazard",
          `Keywords found "${h.evidence}" (${h.type}) that the model did not report. Kept as a hazard.`,
        );
      }
    }
  }
  if (keywords.resolution === "none" && m.resolution === "resolved" && /\bstill\b|\bnot fixed\b/.test(fold(message))) {
    flag("resolution_doubt", "Model says resolved but the message also says the problem persists.");
    result.resolution = "partially_resolved";
  }
  const routedByKeywords = keywords.request_type !== "other" && keywords.request_type !== "maintenance";
  if (routedByKeywords && m.request_type === "maintenance" && !m.hazards.length) {
    flag("type_disagreement", `Model reads this as maintenance; keywords suggest ${keywords.request_type}.`);
  }
  const bothNameATrade = keywords.category !== "unknown" && m.category !== "unknown";
  if (bothNameATrade && keywords.category !== m.category && m.confidence !== "high") {
    flag("category_disagreement", `Model says ${m.category}; keywords say ${keywords.category}.`);
  }
  if (m.confidence === "low" && !isPlainlyRouted(message, m, keywords)) {
    flag("low_confidence", "The model was not confident about this reading.");
  }
  // Both labels push a report to "low", so the wording has to say so too. A defect stays at least normal.
  result.informational_only = m.informational_only && keywords.informational_only;
  result.cosmetic_only = m.cosmetic_only && keywords.cosmetic_only;
  return result;
}

/**
 * A message for another department needs no person when model and keywords name the same destination and
 * nothing in it points to a repair. Models report low confidence on such messages as a matter of course.
 */
function isPlainlyRouted(message: string, m: Extraction, keywords: Extraction) {
  if (m.request_type === "maintenance" || m.request_type === "other") return false;
  const nothingElse = !m.hazards.length && !keywords.hazards.length && !m.multiple_issues && m.resolution === "none";
  return m.request_type === keywords.request_type && nothingElse && !mentionsDefect(message);
}

/** Fills what the model left open, from its own other answers first and keywords second. */
function fillGaps(result: Analysis, keywords: Extraction, flag: AddFlag) {
  if (result.component === "unknown" && result.confidence !== "high") result.component = keywords.component;

  // Models tend to answer "other" both for departmental questions and for real problems.
  const namesAProblem = result.component !== "unknown" || result.category !== "unknown" || result.hazards.length > 0;
  const departmental = keywords.request_type !== "other" && keywords.request_type !== "maintenance";
  if (result.request_type === "other" && (departmental || (keywords.request_type === "maintenance" && namesAProblem))) {
    result.request_type = keywords.request_type;
    flag(
      "type_from_keywords",
      `The model could not place this message; its wording indicates ${label(keywords.request_type)}.`,
    );
  }
  // The trade follows from what broke. Code fills it in rather than relying on the model to repeat itself.
  const needsTrade = result.request_type === "maintenance" || result.resolution !== "none";
  if (result.category !== "unknown" || !needsTrade) return;
  if (COMPONENT_TRADE[result.component] !== "unknown") result.category = COMPONENT_TRADE[result.component];
  else if (keywords.category !== "unknown") {
    result.category = keywords.category;
    flag(
      "category_from_keywords",
      `The model did not name the kind of work; keywords suggest ${label(keywords.category)}.`,
    );
  }
}

/**
 * Orders are detected by pattern. The model's own opinion counts only when the message actually speaks
 * to the system: otherwise it mistakes "please send someone" for an attack.
 */
function settleInstructions(message: string, result: Analysis) {
  const modelSaysSo = result.contains_instructions && addressesTheSystem(message);
  result.contains_instructions = containsInstructions(message) || modelSaysSo;
}

function settleHazards(message: string, result: Analysis, keywords: Extraction, flag: AddFlag) {
  const checked = checkHazards(message, result.hazards);
  result.hazards = checked.hazards;
  for (const f of checked.flags) flag(f.code, f.message);
  if (checked.flags.some((f) => f.code === "intermittent_leak")) {
    result.summary_en = describeAsIntermittent(result.summary_en);
  }

  // A message that gives orders gets no benefit of the doubt: a hazard counts only if the plain wording,
  // with the orders removed, shows it too. A person is told what was held back.
  if (result.contains_instructions && result.source === "llm" && result.hazards.length) {
    const plain = readWithRules(withoutInstructions(message).slice(0, MAX_MESSAGE_CHARS)).hazards.map((h) => h.type);
    const held = result.hazards.filter((h) => !plain.includes(h.type));
    if (held.length) {
      result.hazards = result.hazards.filter((h) => plain.includes(h.type));
      const names = [...new Set(held.map((h) => label(h.type)))].join(", ");
      flag(
        "hazard_unconfirmed",
        `This message also gives orders, so the reported ${names} was not counted. Check for a real hazard now.`,
      );
    }
  }
  if (result.source === "llm") doubtDamage(result, keywords, flag);
}

/**
 * "Active damage" is the model's loosest call. Where the wording shows no emergency by itself, the item stays
 * an emergency (it may be right). If nothing but that claim makes it one, dispatch waits for a person.
 */
function doubtDamage(result: Analysis, keywords: Extraction, flag: AddFlag) {
  const emergencies = result.hazards.filter((h) => isEmergency(h.type));
  const claimsDamage = emergencies.some((h) => h.type === "active_property_damage");
  if (!claimsDamage || keywords.hazards.some((h) => isEmergency(h.type))) return;
  if (emergencies.every((h) => h.type === "active_property_damage")) {
    flag(
      "emergency_on_hold",
      "Only the model reads this as damage still getting worse. Dispatch is on hold: if it is, override urgency to Emergency; if not, set the correct urgency.",
    );
  } else {
    flag("unconfirmed_damage", "Only the model reads this as damage still getting worse. Confirm that.");
  }
}

function addMessageFlags(message: string, result: Analysis, flag: AddFlag) {
  if (result.contains_instructions) {
    flag("embedded_instructions", "The message contains instructions aimed at the system. They were ignored.");
  }
  if (result.multiple_issues) {
    flag("multiple_issues", "The message reports more than one issue; only the main one is tracked.");
  }
  if (!message.trim()) flag("empty_message", "The message is empty.");
  if (message.length > MAX_MESSAGE_CHARS) {
    flag("message_truncated", "The message is very long and only its start was read. Read it in full.");
  }
}
