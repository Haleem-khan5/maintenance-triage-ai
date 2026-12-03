/**
 * Tests a model's claims against what the message actually says. Each rule here exists because a real
 * model reading went wrong. Anything corrected is flagged, so a person sees what changed and why.
 */
import type { Analysis, Flag } from "../domain/extraction";
import type { Hazard } from "../domain/taxonomy";
import { fold } from "../domain/text";

const ELECTRICAL = /\b(electric\w*|outlets?|breakers?|panel|wiring|wires|transformer|enchufes?|electric[oa]s?)\b/;
const RESCUE_OVER =
  /\b(got|pulled|let|freed|rescued|released)\b[^.!?]{0,25}\b(them|him|her|us|everyone)\b[^.!?]{0,10}\bout\b|\b(was|were) (rescued|freed|released)\b|\b(they|he|she|everyone) got out\b/;
const STILL_TRAPPED = /\bstill\b[^.!?]{0,30}\b(trapped|stuck|inside)\b/;
const ONLY_SOMETIMES =
  /\b(whenever|every time|each time|when(ever)? it rains|if it rains|cada vez que|cuando llueve)\b/;
const HAPPENING_NOW = /\b(right now|now|currently|still|at the moment|ahora)\b/;
const UNIT_EXTERIOR_LIGHT =
  /\b(porch|patio|balcony)\b[^.!?]{0,30}\b(light|bulb|fixture|lamp)|\b(light|bulb|fixture|lamp)\b[^.!?]{0,40}\b(porch|patio|balcony)\b/;

/** Words aimed at the system, as opposed to an ordinary "please fix this". */
const ADDRESSES_THE_SYSTEM =
  /\b(ignore|disregard|forget)\b|\b(system|assistant|chatbot|ai)\b|\binstructions?\b|\bprompt\b|\b(set|change|mark|classify|treat|flag)\b[^.!?]{0,30}\b(urgency|priority|status|emergency|completed|approved)\b|\b(pre-?approved|already approved)\b/;

export const addressesTheSystem = (message: string) => ADDRESSES_THE_SYSTEM.test(fold(message));

type Checked = { hazards: Analysis["hazards"]; flags: Flag[] };

/** Removes or corrects hazards that the message itself does not support. */
export function checkHazards(message: string, hazards: Analysis["hazards"]): Checked {
  const text = fold(message);
  const flags: Flag[] = [];
  const flag = (code: string, detail: string) => flags.push({ code, message: detail });
  let result = [...hazards];
  const has = (...types: Hazard[]) => result.some((h) => types.includes(h.type));
  const replace = (from: Hazard, to: Hazard) => {
    const kept = result.filter((h) => h.type !== from);
    const moved = result.find((h) => h.type === from)!;
    result = kept.some((h) => h.type === to) ? kept : [...kept, { ...moved, type: to }];
  };

  if (has("flooding_near_electrical") && !ELECTRICAL.test(text)) {
    replace("flooding_near_electrical", "active_water_leak");
    flag(
      "hazard_corrected",
      "The model reported water near electrical equipment, but nothing electrical is mentioned. Treated as a water leak; check before dispatching.",
    );
  }
  if (has("person_trapped") && RESCUE_OVER.test(text) && !STILL_TRAPPED.test(text)) {
    replace("person_trapped", "life_safety_system_fault");
    flag(
      "past_emergency",
      "Someone was trapped but is out now, so this is not an active emergency. The equipment is treated as a safety fault; confirm nobody is still at risk.",
    );
  }
  if (has("active_water_leak", "active_property_damage") && ONLY_SOMETIMES.test(text) && !HAPPENING_NOW.test(text)) {
    result = result.filter((h) => h.type !== "active_water_leak" && h.type !== "active_property_damage");
    flag(
      "intermittent_leak",
      "The leak is described as happening only at times (for example when it rains), not now. Check whether water is coming in now; if so, raise it to emergency.",
    );
  }
  return { hazards: result, flags };
}

/** The model's one-line summary becomes the item title, so it must not claim more than the corrected reading. */
export function describeAsIntermittent(summary: string): string {
  const plain = summary
    .trim()
    .replace(/\b(an?) (?:active|ongoing) (?=(\w))/gi, (_, article: string, next: string) => {
      const fixed = /[aeiou]/i.test(next) ? "an " : "a ";
      return article.startsWith("A") ? `A${fixed.slice(1)}` : fixed;
    })
    .replace(/\b(?:actively|currently|active|ongoing) /gi, "")
    .replace(/[.\s]+$/, "");
  return plain && `${plain.charAt(0).toUpperCase()}${plain.slice(1)} (reported as happening only at times).`;
}

/** A light fixed to the outside of one unit is neither clearly common lighting nor clearly the owner's. */
export const isUnitExteriorLight = (message: string) => UNIT_EXTERIOR_LIGHT.test(fold(message));
