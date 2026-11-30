import type { Extraction } from "../domain/extraction";
import type { LlmResult } from "./model-client";
import { MAX_MESSAGE_CHARS } from "../domain/taxonomy";
import { asksToCloseOwnReport, containsInstructions, readWithRules, withoutInstructions } from "./keywords";
import { COMPONENT_TRADE } from "../domain/taxonomy";
import { fold } from "../domain/text";
import { EMERGENCY_HAZARDS, type Hazard } from "../domain/taxonomy";

export type Flag = { code: string; message: string };

export type Analysis = Extraction & { source: "llm" | "rules_fallback"; flags: Flag[] };

const squash = (s: string) =>
  fold(s)
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
const isEmergency = (h: Hazard) => (EMERGENCY_HAZARDS as readonly string[]).includes(h);

/**
 * Combines the model's reading with the keyword reading. Disagreements are resolved toward the safer
 * outcome and always raise a flag; nothing here silently trusts either side.
 */
export function reconcile(message: string, llm: LlmResult | null): Analysis {
  const rules = readWithRules(message.slice(0, MAX_MESSAGE_CHARS));
  const flags: Flag[] = [];
  const flag = (code: string, text: string) => flags.push({ code, message: text });
  let result: Analysis;

  if (!llm || !llm.ok) {
    result = { ...rules, source: "rules_fallback", flags };
    flag(
      "model_unavailable",
      `Read by keyword rules only (${llm ? llm.error : "no API key configured"}). Check the reading.`,
    );
  } else {
    const m = llm.extraction;
    result = { ...m, hazards: [...m.hazards], source: "llm", flags };
    for (const h of m.hazards) {
      if (!squash(h.evidence) || !squash(message).includes(squash(h.evidence))) {
        flag("unverified_hazard", `Model reported "${h.type}" but its quote is not in the message.`);
      }
    }
    // Safety floor: an emergency the keywords see and the model missed is kept, and a person decides.
    if (m.resolution !== "resolved") {
      for (const h of rules.hazards) {
        const covered = m.hazards.some((x) => x.type === h.type || (isEmergency(x.type) && isEmergency(h.type)));
        if (isEmergency(h.type) && !covered) {
          result.hazards.push(h);
          flag(
            "model_missed_hazard",
            `Keywords found "${h.evidence}" (${h.type}) that the model did not report. Kept as a hazard.`,
          );
        }
      }
    }
    if (rules.resolution === "none" && m.resolution === "resolved" && /\bstill\b|\bnot fixed\b/.test(fold(message))) {
      flag("resolution_doubt", "Model says resolved but the message also says the problem persists.");
      result.resolution = "partially_resolved";
    }
    if (
      rules.request_type !== "other" &&
      rules.request_type !== "maintenance" &&
      m.request_type === "maintenance" &&
      !m.hazards.length
    ) {
      flag("type_disagreement", `Model reads this as maintenance; keywords suggest ${rules.request_type}.`);
    }
    if (
      rules.category !== "unknown" &&
      m.category !== "unknown" &&
      rules.category !== m.category &&
      m.confidence !== "high"
    ) {
      flag("category_disagreement", `Model says ${m.category}; keywords say ${rules.category}.`);
    }
    if (result.component === "unknown" && m.confidence !== "high") result.component = rules.component;
    if (m.confidence === "low") flag("low_confidence", "The model was not confident about this reading.");

    // Models tend to answer "other" for questions that clearly belong to a department.
    if (result.request_type === "other" && rules.request_type !== "other" && rules.request_type !== "maintenance") {
      result.request_type = rules.request_type;
      flag(
        "type_from_keywords",
        `The model could not place this message; its wording indicates ${rules.request_type.replace(/_/g, " ")}.`,
      );
    }
    // The trade follows from what broke. Code fills it in rather than relying on the model to repeat itself.
    if (result.category === "unknown" && (result.request_type === "maintenance" || result.resolution !== "none")) {
      if (COMPONENT_TRADE[result.component] !== "unknown") result.category = COMPONENT_TRADE[result.component];
      else if (rules.category !== "unknown") {
        result.category = rules.category;
        flag(
          "category_from_keywords",
          `The model did not name the kind of work; keywords suggest ${rules.category.replace(/_/g, " ")}.`,
        );
      }
    }
  }

  const ordersFound = containsInstructions(message);
  // The model sometimes calls "you can close it" an instruction. Only that narrow case is overruled.
  const ownClosure = !ordersFound && result.resolution === "resolved" && asksToCloseOwnReport(message);
  result.contains_instructions = ordersFound || (result.contains_instructions && !ownClosure);

  // A message that gives orders gets no benefit of the doubt: a hazard counts only if the plain wording,
  // with the orders removed, shows it too. A person is told what was held back.
  if (result.contains_instructions && result.source === "llm" && result.hazards.length) {
    const plain = readWithRules(withoutInstructions(message).slice(0, MAX_MESSAGE_CHARS)).hazards.map((h) => h.type);
    const held = result.hazards.filter((h) => !plain.includes(h.type));
    if (held.length) {
      result.hazards = result.hazards.filter((h) => plain.includes(h.type));
      flag(
        "hazard_unconfirmed",
        `This message also gives orders, so the reported ${[...new Set(held.map((h) => h.type.replace(/_/g, " ")))].join(", ")} was not counted. Check for a real hazard now.`,
      );
    }
  }
  // "Active damage" is the model's loosest call. Where it still counts, it stays an emergency (it may be
  // right), but if the wording shows no emergency by itself a person looks before anything is dispatched.
  if (
    result.source === "llm" &&
    result.hazards.some((h) => h.type === "active_property_damage") &&
    !rules.hazards.some((h) => isEmergency(h.type))
  ) {
    flag(
      "unconfirmed_damage",
      "Only the model reads this as damage still getting worse. Confirm that before dispatching.",
    );
  }
  if (result.contains_instructions) {
    flag("embedded_instructions", "The message contains instructions aimed at the system. They were ignored.");
  }
  if (result.multiple_issues)
    flag("multiple_issues", "The message reports more than one issue; only the main one is tracked.");
  if (!message.trim()) flag("empty_message", "The message is empty.");
  if (message.length > MAX_MESSAGE_CHARS)
    flag("message_truncated", "The message is very long and only its start was read. Read it in full.");
  return result;
}
